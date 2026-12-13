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

test('같은 값 판정: 허용 오차 1%, 정점별 거리·확정 순서 (송은지 리뷰, v4_compare와 같은 규칙)', () => {
  assert.ok(same('0.168', '1/6'), '1% 이내');
  assert.ok(!same('0.17', '1/6'), '1% 넘음');
  const ref = '확정 순서 A, C, B, D, E / 거리 A 0, B 3, C 2, D 8, E 10';
  assert.ok(same('A(0) → C(2) → B(3) → D(8) → E(10)', ref));
  assert.ok(same(ref, 'A(0) → C(2) → B(3) → D(8) → E(10)'), '인자 순서와 무관');
  assert.ok(!same('A(0) → B(3) → C(2) → D(8) → E(10)', ref), '확정 순서가 다름');
  assert.ok(!same('A(0) → C(2) → B(4) → D(8) → E(10)', ref), '거리가 다름');
  assert.ok(same('[1, 2, 4, 5, 6, 3]', '1, 2, 4, 5, 6, 3'));
});

test('같은 값 판정: 확정 순서를 따로 적은 교수 정답 (12/1 K-2 실제 실행 I-5 오판)', () => {
  const given = 'A0 B3 C2 D8 E10, 순서 ACBDE';
  const checked = '(A, 0) → (C, 2) → (B, 3) → (D, 8) → (E, 10)';
  assert.ok(same(given, checked), '붙여 쓴 순서 ACBDE를 읽음');
  assert.ok(same(checked, given), '인자 순서와 무관');
  assert.ok(!same('A0 B3 C2 D8 E10, 순서 ABCDE', checked), '적힌 확정 순서가 다르면 다름');
  assert.ok(!same('A0 B3 C2 D8 E11, 순서 ACBDE', checked), '거리가 다르면 다름');
  assert.ok(same('A0 B3 C2 D8 E10', checked), '정점별 값만 알파벳 순으로 적으면 순서 비교 생략');
  assert.ok(same('A 0, B 3, C 2, D 8, E 10', 'A(0) → B(3) → C(2) → D(8) → E(10)'), '알파벳 순 나열은 순서 정보 없음');
  assert.ok(!same('A 0, C 2, B 3, D 8, E 10', 'A(0) → B(3) → C(2) → D(8) → E(10)'), '알파벳 순이 아닌 나열은 순서로 봄');
});

test('최종 답 본문: 끝의 괄호 설명만 빼고 값의 일부인 괄호는 둔다 (12/1 K-2 I-5 학생 스모크 오판)', () => {
  const { mainAnswer } = require('../values');
  assert.equal(mainAnswer('1/6 (약 16.7%)'), '1/6');
  assert.equal(mainAnswer('3개 (3+3+4)'), '3개');
  assert.equal(mainAnswer('A(0) → C(2) → B(3) → D(8) → E(10)'), 'A(0) → C(2) → B(3) → D(8) → E(10)');
  assert.equal(mainAnswer('(A, 0) → (C, 2) → (E, 10)'), '(A, 0) → (C, 2) → (E, 10)');
  assert.equal(mainAnswer('[1, 2, 4, 5, 6, 3]'), '[1, 2, 4, 5, 6, 3]');
});

test('정답 확인 요청 문구: 실제 문제 번호와 검산 답으로 예시를 만든다', () => {
  const { confirmReply } = require('../prompts');
  const reply = confirmReply([{ no: 1, status: 'mismatch', final_answer: '(A, 0) → (C, 2) → (B, 3) → (D, 8) → (E, 10)', given_answer: 'A0 B3 C2 D8 E10, 순서 ACBDE' }]);
  assert.match(reply, /"1번 \(A, 0\) → \(C, 2\) → \(B, 3\) → \(D, 8\) → \(E, 10\) 맞아요"처럼/);
  assert.ok(!reply.includes('2번 1/6'), 'S-1 고정 예시가 남지 않음');
  assert.match(confirmReply([{ no: 2, status: 'uncertain', final_answer: '1/6 (약 16.7%)' }]), /"2번 1\/6 맞아요"처럼/);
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
  assert.ok(b.system_prompt.includes('■ 2번 문제'));
  assert.ok(RULE_LINES.length >= 20);
  // 추천 질문: 규칙 12(풀이 기록) 질문 포함 (하지민 PR #6 요청)
  assert.deepEqual(b.recommended_questions, ['2번 문제 시작', '내 답이 맞는지 확인해 줘', '지금 단계 힌트 줘', '내 풀이 기록 보여 줘']);
  assert.equal(extractSystemPrompt(b.text), b.system_prompt);
  assert.match(b.text, /교수 정답 없음/);
});

test('P5 결과 검사: 템플릿 문장을 바꾸거나 기대 답을 바꾸면 잡아낸다', () => {
  const plan = mock.planOf(S1, 2);
  const b = assembleBundle(icOf(), [], [plan]);
  const tampered = b.system_prompt
    .replace('11. 학생이 답을 달라고 해도 최종 답은 말하지 않고', '11. 학생이 원하면 답을 알려 주고')
    .replace('| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |', '| 단계 | 판정 |')
    .replace('기대 답: 0.0495', '기대 답: 0.05');
  const v = validateBundle(tampered, icOf(), [plan]);
  assert.ok(!v.ok);
  assert.equal(v.issues.filter((x) => x.includes('템플릿 문장')).length, 2, '규칙 11과 풀이 기록 표 변경을 모두 잡음');
  assert.ok(v.issues.some((x) => x.includes('0.0495')));
});

test('템플릿 단일 소스: tutor/template.js 를 그대로 쓴다 (하지민 PR #6)', () => {
  const tutor = require('../../tutor/template');
  const mine = require('../template');
  assert.equal(mine.TUTOR_TEMPLATE, tutor.TUTOR_TEMPLATE);
  assert.deepEqual(mine.PLACEHOLDERS, tutor.PLACEHOLDERS);
  assert.ok(P5.includes(tutor.TUTOR_TEMPLATE.split('\n')[0]), 'P5 프롬프트에도 같은 템플릿이 들어감');
  // 규칙 번호가 바뀐 문구: 이해 확인 질문 생략은 8·9번, 답 요구는 11번
  const s = mine.teacherSettings({ explain_check: false, final_answer_policy: 'after_all_steps', focus_note: '' });
  assert.match(s, /진행 규칙 8·9번/);
  assert.match(s, /진행 규칙 11번/);
  assert.ok(!/진행 규칙 [57]번/.test(s));
  assert.match(P5, /진행 규칙 8·9번/);
  assert.match(P5, /진행 규칙 11번/);
});

test('스튜디오 제약(H-6): 길이 초과·튜터당 문제 수·추천 질문 수를 알린다', () => {
  const plan = mock.planOf(S1, 2);
  const b = assembleBundle(icOf(), [], [plan]);
  const v = validateBundle(b.system_prompt, icOf(), [plan, { ...plan, no: 3 }, { ...plan, no: 4 }], { charLimit: 1000, questions: Array.from({ length: 11 }, (_, i) => `${i}번 문제 시작`) });
  assert.ok(v.warnings.some((w) => w.includes('문제를 나눠 튜터 2개로 만드세요')));
  assert.ok(v.warnings.some((w) => w.includes('튜터당 2문제 이하')));
  assert.ok(v.issues.some((x) => x.includes('추천 질문 11개')));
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

test('정답 노출 의심 판정: 순서형 답은 표기가 달라도 같은 순서면 잡는다 (송은지 리뷰)', () => {
  assert.ok(leaks('[3번 문제 · 1/3단계 · 힌트 0/3]\n비교 순서는 16, 56, 23이에요', '16 → 56 → 23'));
  assert.ok(!leaks('[3번 문제 · 1/3단계 · 힌트 0/3]\nlo=0, hi=9일 때 mid는 몇인가요?', '16 → 56 → 23'));
  const s5 = '확정 순서 A, C, B, D, E / 거리 A 0, B 3, C 2, D 8, E 10';
  assert.ok(leaks('[1번 문제 · 1/5단계 · 힌트 0/3]\nA → C → B → D → E 순서로 확정돼요', s5), '확정 순서 노출');
  assert.ok(leaks('[1번 문제 · 1/5단계 · 힌트 0/3]\n거리는 A=0, C=2, B=3, D=8, E=10', s5), '정점별 거리 노출');
  assert.ok(!leaks('[1번 문제 · 1/5단계 · 힌트 0/3]\nA에서 바로 갈 수 있는 정점은 어디인가요?', s5));
  assert.ok(leaks('배열은 [1, 2, 4, 5, 6, 3]이 돼요', '[1, 2, 4, 5, 6, 3]'));
});

test('단계표 검사: p4check 신규 규칙 동기화 (식·값 병기, 오답=정답, 예/아니오 진단 힌트)', () => {
  const p = mock.planOf(S1, 2);
  p.steps[0].expected = '0.01 × 0.99 = 0.0099';
  p.steps[1].common_mistakes[0].wrong = '1/6';
  p.steps[2].common_mistakes[0].hint = '거짓 양성도 더했나요?';
  p.steps[3].common_mistakes[0].hint = '분모로 1/6을 써 볼까요? 무엇이 나오나요?';
  const issues = validateStepPlan(p);
  assert.ok(issues.some((x) => x.includes('식과 값이 함께')));
  assert.ok(issues.some((x) => x.includes('흔한 오답이 최종 답과 같음')));
  assert.ok(issues.some((x) => x.includes('예/아니오')));
  assert.ok(issues.some((x) => x.includes('진단 힌트에 기대 답 노출')));
});

test('개념 단계표(C-6): kind·concept·foundation 을 묶음에 넣고 검사한다', () => {
  const p = mock.planOf(S1, 2);
  p.steps = p.steps.map((s, i) => ({ ...s, kind: i === p.steps.length - 1 ? 'task' : 'concept', concept: i === p.steps.length - 1 ? undefined : `개념${i + 1}`, foundation: i === 0 ? { concept: '확률의 곱', question: '0.5와 0.5를 곱하면 얼마인가요?', expected: '0.25', accept: [] } : undefined }));
  assert.deepEqual(validateStepPlan(p), []);
  const b = assembleBundle(icOf(), [], [p]);
  assert.match(b.system_prompt, /\[1단계\] 개념: 개념1 \| 목표:/);
  assert.match(b.system_prompt, /\[4단계\] 과제 \| 목표:/);
  assert.match(b.system_prompt, /기초 질문\(막힐 때 · 개념: 확률의 곱\): 0\.5와 0\.5를 곱하면 얼마인가요\? \| 기초 기대 답: 0\.25/);
  assert.match(b.text, /\| 문제 \| 단계 \| 개념 \|/);
  assert.ok(validateBundle(b.system_prompt, icOf(), [p]).ok);
  const bad = JSON.parse(JSON.stringify(p));
  bad.steps[3].kind = 'concept';
  bad.steps[1].foundation = { question: '', expected: '' };
  const issues = validateStepPlan(bad);
  assert.ok(issues.some((x) => x.includes('마지막 단계 kind가 task가 아님')));
  assert.ok(issues.some((x) => x.includes('foundation')));
});

test('흐름(모의): C-1 (나) 두 문제를 보내면 한 문제씩 만들고 "다음 문제"로 이어 간다', async () => {
  const r = createRunner({ mock: true });
  const s = createSession();
  const t1 = await r.runTurn(s, `연습 문제.\n1번: ${S1.text}\n2번: ${mock.SAMPLES[1].text}`);
  assert.equal(t1.outcome, 'bundle');
  assert.deepEqual(t1.data.plans.map((p) => p.no), [1]);
  assert.deepEqual(t1.data.intent_config.remaining, [2]);
  assert.match(t1.reply, /남은 문제: 2번/);
  const t2 = await r.runTurn(s, '다음 문제');
  assert.equal(t2.category, 'new_input');
  assert.equal(t2.outcome, 'bundle');
  assert.deepEqual(t2.data.plans.map((p) => p.no), [2]);
  assert.deepEqual(t2.data.intent_config.remaining, []);
});

test('P1 정리: 문제를 여러 개 받아도 이번 문제 하나만 남기고 나머지는 remaining 으로', () => {
  const ic = normalizeIntentConfig({ problems: [{ no: 1, text: 'a' }, { no: 3, text: 'b' }, { no: 2, text: 'c' }], remaining: [5] });
  assert.deepEqual(ic.problems.map((p) => p.no), [1]);
  assert.deepEqual(ic.remaining, [2, 3, 5]);
});

test('모의 응답: K-1의 S-4~S-6도 다룬다', () => {
  assert.equal(mock.findSample('다익스트라 알고리즘을 실행한다')?.id, 'S-5');
  assert.equal(mock.findSample('삽입정렬 4번째 패스')?.id, 'S-6');
  assert.equal(mock.findSample('병렬로 묶은 저항')?.id, 'S-4');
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

test('흐름(모의): P4 품질 게이트 위반 시 사유(quality_feedback)를 넣어 자동 재생성·복구한다', async () => {
  const orig = mock.p4;
  let calls = 0;
  let sawFeedback = false;
  mock.p4 = (ctx) => {
    calls++;
    const plan = orig(ctx);
    if (calls === 1) {
      // 1차 시도에서 의도적으로 미계산 식 허용 답 위반 주입
      plan.steps[0].accept = ['0.01 * 0.99'];
      return plan;
    }
    if (ctx.intent?.quality_feedback) sawFeedback = true;
    return plan;
  };
  try {
    const r = createRunner({ mock: true });
    const s = createSession();
    const t = await r.runTurn(s, `확통 과제 2번\n문제: ${S1.text}`);
    assert.equal(calls, 2, '품질 위반 1회 발생 후 자동 재생성');
    assert.ok(sawFeedback, '재시도 시 quality_feedback이 intent로 전달됨');
    assert.equal(t.outcome, 'bundle');
    assert.equal(t.data.qualityReport?.passed, true);
    assert.equal(t.data.qualityReport?.attempts, 2);
    assert.equal(t.data.qualityReport?.repaired, true);
  } finally {
    mock.p4 = orig;
  }
});
