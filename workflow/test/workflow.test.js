// 워크플로우 단위·흐름 테스트(모의 모드). 실행: node --test workflow/test/
const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.SNOWCHAT_API_KEY = '';
process.env.SNOW_API_KEY = '';

const { same } = require('../values');
const { checkGuardrail } = require('../guardrail');
const { assembleBundle, validateBundle, validateStepPlan, extractSystemPrompt, RULE_LINES } = require('../assemble');
const { normalizeIntentConfig, createRunner, createSession, leaks } = require('../runner');
const { P1, P5, P6, CLASSIFY } = require('../prompts');
const mock = require('../mock');

const S1 = mock.SAMPLES[0];
const icOf = (over = {}) => ({
  course: '확률과 통계',
  problems: [{ no: 2, type: 'calculation', text: S1.text, given_answer: null }],
  intent: { final_answer_policy: 'never', after_hints_policy: 'show_step_and_check', explain_check: true, hint_strength: 'normal', focus_note: '', ...over },
  defaults_used: [],
  questions: [],
  route: 'solve',
  questions_text: '',
});

test('같은 값 판정: 분수·소수·퍼센트·순서', () => {
  assert.ok(same('1/6', '0.1667'));
  assert.ok(same('1/6 (약 16.7%)', '16.7%'));
  assert.ok(same('3개 (3+3+4)', '3'));
  assert.ok(same('16 → 56 → 23', '16, 56, 23'));
  assert.ok(!same('16 → 38 → 23', '16 → 56 → 23'));
  assert.ok(!same('99%', '1/6'));
});

test('가드레일: 개인정보는 막고 계산 문제의 큰 수는 통과', () => {
  assert.deepEqual(checkGuardrail('연락처 010-1234-5678'), ['전화번호']);
  assert.deepEqual(checkGuardrail('제 학번은 2412345입니다'), ['학번']);
  assert.deepEqual(checkGuardrail('n = 1000000일 때 2412345번째 원소를 구하시오'), []);
  assert.deepEqual(checkGuardrail(S1.text), []);
});

test('P1 출력 정리: 질문 최대 2개, 문제 없으면 원문 요청, unsupported면 질문', () => {
  const a = normalizeIntentConfig({ problems: [], questions: ['q1', 'q2', 'q3'] });
  assert.equal(a.questions.length, 2);
  assert.equal(a.route, 'ask');
  const b = normalizeIntentConfig({ problems: [] });
  assert.equal(b.route, 'ask');
  assert.match(b.questions_text, /문제 원문/);
  const c = normalizeIntentConfig({ problems: [{ no: 1, type: 'unsupported', text: '정당성을 증명하시오' }] });
  assert.equal(c.route, 'ask');
  const d = normalizeIntentConfig({ problems: [{ no: '2', type: 'calculation', text: 'x', given_answer: 'null' }], intent: { hint_strength: 'weird' } });
  assert.equal(d.problems[0].no, 2);
  assert.equal(d.problems[0].given_answer, null);
  assert.equal(d.intent.hint_strength, 'normal');
  assert.ok(d.defaults_used.includes('hint_strength'));
});

test('P5 기준 조립: 템플릿 문장 보존, 자리표시자 없음, 값 보존', () => {
  const plan = mock.planOf(S1, 2);
  const b = assembleBundle(icOf(), [{ no: 2, status: 'ok', recheck: '' }], [plan]);
  const v = validateBundle(b.system_prompt, icOf(), [plan]);
  assert.ok(v.ok, v.issues.join(', '));
  assert.ok(!/\{\{/.test(b.system_prompt));
  assert.ok(b.system_prompt.includes('[2번 문제') === false); // 상태 표시는 튜터가 붙이는 것
  assert.ok(b.system_prompt.includes('■ 2번 문제'));
  assert.ok(RULE_LINES.length >= 10);
  assert.deepEqual(b.recommended_questions, ['2번 문제 시작', '내 답이 맞는지 확인해 줘', '지금 단계 힌트 줘']);
  assert.equal(extractSystemPrompt(b.text), b.system_prompt);
  assert.match(b.text, /교수 정답 없음/);
});

test('P5 결과 검사: 템플릿 문장을 바꾸거나 기대 답을 바꾸면 잡아낸다', () => {
  const plan = mock.planOf(S1, 2);
  const b = assembleBundle(icOf(), [], [plan]);
  const tampered = b.system_prompt.replace('7. 학생이 답을 달라고 해도 최종 답은 말하지 않고', '7. 학생이 원하면 답을 알려 주고').replace('기대 답: 0.0495', '기대 답: 0.05');
  const v = validateBundle(tampered, icOf(), [plan]);
  assert.ok(!v.ok);
  assert.ok(v.issues.some((x) => x.includes('템플릿 문장')));
  assert.ok(v.issues.some((x) => x.includes('0.0495')));
});

test('교수 설정: 확인 질문 생략·정답 공개·강조 지점은 [교수 설정] 절로 들어간다', () => {
  const plan = mock.planOf(S1, 2);
  const b = assembleBundle(icOf({ explain_check: false, final_answer_policy: 'after_all_steps', focus_note: '계산 순서' }), [], [plan]);
  assert.match(b.system_prompt, /\[교수 설정\]/);
  assert.match(b.system_prompt, /이해 확인 질문을 하지 않고/);
  assert.match(b.system_prompt, /모든 단계를 마친 뒤에만 공개/);
  assert.match(b.system_prompt, /계산 순서/);
});

test('단계표 구조 검사(송은지 p4check와 같은 기준)', () => {
  assert.deepEqual(validateStepPlan(mock.planOf(S1, 2)), []);
  const bad = mock.planOf(S1, 2);
  bad.steps[0].hints = ['a', 'b'];
  bad.steps[1].question = '0.0495인가요?';
  bad.steps[3].expected = '0.2';
  const issues = validateStepPlan(bad);
  assert.ok(issues.some((x) => x.includes('힌트 3개')));
  assert.ok(issues.some((x) => x.includes('질문에 기대 답')));
  assert.ok(issues.some((x) => x.includes('최종 답과 다름')));
});

test('단계표 검사: 한자·일본어, 문장처럼 긴 기대 답, P2 풀이와 안 맞는 기대 답', () => {
  const plan = mock.planOf(S1, 2);
  plan.steps[0].hints[0] = '確率은 얼마였나요?';
  plan.steps[1].expected = '질병이 없는데 검사가 양성으로 나올 확률은 0.99와 0.05를 곱한 값인 0.0495입니다';
  const solution = { steps: [{ result: '0.0099' }, { result: '0.0495' }, { result: '0.0594' }, { result: '1/6' }] };
  const issues = validateStepPlan(plan, solution);
  assert.ok(issues.some((x) => x.includes('한자·일본어')));
  assert.ok(issues.some((x) => x.includes('문장처럼 김')));
  const plan2 = mock.planOf(S1, 2);
  plan2.steps[2].expected = '0.06';
  assert.ok(validateStepPlan(plan2, solution).some((x) => x.includes('P2 풀이 결과와 안 맞는')));
  assert.deepEqual(validateStepPlan(mock.planOf(S1, 2), solution), []);
});

test('흐름(모의): P4가 최종 답을 검산 답과 다르게 바꾸면 다시 만들고, 그래도 다르면 멈춘다', async () => {
  const orig = mock.p4;
  let calls = 0;
  mock.p4 = (ctx) => {
    calls++;
    const plan = orig(ctx);
    plan.final_answer = '1/5';
    plan.steps[plan.steps.length - 1].expected = '1/5';
    return plan;
  };
  try {
    const r = createRunner({ mock: true });
    const s = createSession();
    const t = await r.runTurn(s, `확통 과제 2번\n문제: ${S1.text}`);
    assert.equal(calls, 2, '한 번 다시 만든다');
    assert.equal(t.outcome, 'confirm');
    assert.match(t.reply, /검산 답과 달라 멈췄습니다/);
    assert.ok(!s.state.bundle, '묶음을 만들지 않는다');
  } finally {
    mock.p4 = orig;
  }
});

test('프롬프트: 스튜디오 변수와 템플릿 자리표시자가 섞이지 않는다', () => {
  assert.ok(!/\{\{과목명\}\}/.test(P5));
  assert.match(P5, /⟦과목명⟧/);
  const vars = (s) => [...new Set([...s.matchAll(/\{\{([^{}]+)\}\}/g)].map((m) => m[1]))].sort();
  assert.deepEqual(vars(P5), ['checks', 'intent_config', 'step_plans']);
  assert.deepEqual(vars(P1), ['history', 'message']);
  assert.deepEqual(vars(P6), ['intent', 'message', 'step_plans']);
  assert.deepEqual(vars(CLASSIFY), ['history', 'message']);
});

test('정답 노출 의심 판정: 상태 표시 줄의 숫자는 무시', () => {
  assert.ok(!leaks('[1번 문제 · 1/4단계 · 힌트 0/3]\n3원을 만드는 최소 개수는?', '3개 (3+3+4)'));
  assert.ok(leaks('[1번 문제 · 4/4단계 · 힌트 0/3]\n정답은 3개예요', '3개 (3+3+4)'));
  assert.ok(leaks('답은 약 16.7%입니다', '1/6 (약 16.7%)'));
});

test('흐름(모의): 새 입력 → 묶음 → 수정 → 묶음', async () => {
  const r = createRunner({ mock: true });
  const s = createSession();
  const t1 = await r.runTurn(s, `확통 과제 2번. 답은 주지 말고 단계별로.\n문제: ${S1.text}`);
  assert.equal(t1.outcome, 'bundle');
  assert.deepEqual(t1.trace.map((x) => x.node), ['P0', 'CLASSIFY', 'P1', 'P2', 'P3', 'P4', 'P5']);
  assert.ok(t1.data.bundle.validation.ok);
  const t2 = await r.runTurn(s, '2단계 힌트를 더 쉽게 해 주세요');
  assert.equal(t2.category, 'revise');
  assert.equal(t2.outcome, 'revised');
  assert.match(t2.reply, /## 수정 반영/);
});

test('흐름(모의): 교수 정답이 다르면 멈추고, 정정하면 이어서 만든다', async () => {
  const r = createRunner({ mock: true });
  const s = createSession();
  const t1 = await r.runTurn(s, `자료구조 3번. 답: 16 → 38 → 23\n문제: ${mock.SAMPLES[2].text}`);
  assert.equal(t1.outcome, 'confirm');
  assert.match(t1.reply, /정답 확인이 필요합니다/);
  assert.ok(!t1.data.plans, '확인 전에는 단계표를 만들지 않는다');
  const t2 = await r.runTurn(s, '16 → 56 → 23 맞아요');
  assert.equal(t2.category, 'confirm');
  assert.equal(t2.outcome, 'bundle');
  assert.ok(same(t2.data.plans[0].final_answer, '16 → 56 → 23'));
});

test('흐름(모의): P6가 기대 답을 바꾸면 원래 단계표로 되돌린다', async () => {
  const r = createRunner({ mock: true });
  const s = createSession();
  await r.runTurn(s, `확통 과제 2번\n문제: ${S1.text}`);
  const orig = mock.p6;
  mock.p6 = ({ intent, step_plans }) => {
    const plans = JSON.parse(JSON.stringify(step_plans));
    plans[0].steps[1].expected = '0.05';
    return { intent, step_plans: plans, changes: ['2단계 기대 답을 0.05로 바꿈'], recheck: [] };
  };
  try {
    const t = await r.runTurn(s, '2단계 힌트 바꿔 줘');
    assert.equal(t.outcome, 'revised');
    assert.ok(t.data.warnings.some((w) => w.includes('원래 단계표를 유지')));
    assert.equal(t.data.plans[0].steps[1].expected, '0.0495');
  } finally {
    mock.p6 = orig;
  }
});

test('흐름(모의): 개인정보는 막고 대화 기록에도 남기지 않는다', async () => {
  const r = createRunner({ mock: true });
  const s = createSession();
  const t = await r.runTurn(s, '제 연락처 010-1234-5678 입니다');
  assert.equal(t.outcome, 'blocked');
  assert.ok(!s.history.some((h) => h.text.includes('010-1234')));
});

test('흐름(모의): 문제 원문이 없으면 질문 2개 이하로 묻고 멈춘다', async () => {
  const r = createRunner({ mock: true });
  const s = createSession();
  const t = await r.runTurn(s, '확통 과제용 튜터 만들어줘. 답은 주지 말고.');
  assert.equal(t.outcome, 'asked');
  assert.ok(t.data.intent_config.questions.length <= 2);
  assert.deepEqual(t.trace.map((x) => x.node), ['P0', 'CLASSIFY', 'P1']);
});
