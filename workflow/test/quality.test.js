// P4 자동 품질 게이트 단위 테스트. 실행: node --test workflow/test/quality.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { evaluatePlanQuality, formatRepairFeedback, buildQualityReport, uncomputedReason } = require('../quality');

// K-1 S-8(분수 덧셈) 개념 단계표와 같은 형태
const s8 = () => ({
  no: 1,
  final_answer: '5/6',
  steps: [
    { id: 1, kind: 'concept', concept: '배수', question: '3의 배수를 작은 것부터 세 개 말해 보세요.', expected: '3, 6, 9', accept: ['3 6 9'], common_mistakes: [{ wrong: '3, 4, 5', diagnosis: '1씩 셈', hint: '3에 무엇을 더해 가야 할까요?' }], hints: ['배수는 무엇인가요?', '3을 계속 더해 보세요.', '3에 3을 더하면 얼마인가요?'], foundation: { concept: '곱셈', question: '3 × 2는 얼마인가요?', expected: '6', accept: [] } },
    { id: 2, kind: 'concept', concept: '최소공배수', question: '2와 3의 공배수 중 가장 작은 수는 무엇인가요?', expected: '6', accept: ['6이요'], common_mistakes: [{ wrong: '5', diagnosis: '두 수를 더함', hint: '2의 배수와 3의 배수에 함께 있는 수는 무엇인가요?' }], hints: ['공배수는 무엇인가요?', '2의 배수와 3의 배수를 나열해 보세요.', '두 목록에 모두 있는 가장 작은 수는 무엇인가요?'], foundation: { concept: '배수', question: '2의 배수를 작은 것부터 세 개 말해 보세요.', expected: '2, 4, 6', accept: ['2 4 6'] } },
    { id: 3, kind: 'concept', concept: '통분', question: '1/2을 분모가 6인 분수로 바꾸면 무엇인가요?', expected: '3/6', accept: ['6분의 3'], common_mistakes: [{ wrong: '1/6', diagnosis: '분자는 그대로 둠', hint: '분모에 곱한 수를 분자에는 어떻게 해야 할까요?' }], hints: ['통분은 무엇인가요?', '분모를 6으로 만들려면 무엇을 곱하나요?', '분자에도 같은 수를 곱하면 얼마인가요?'], foundation: { concept: '곱셈', question: '분모 2에 무엇을 곱하면 6이 되나요?', expected: '3', accept: ['3을 곱함'] } },
    { id: 4, kind: 'task', concept: '분수 덧셈', question: '1/2 + 1/3은 얼마인가요?', expected: '5/6', accept: ['6분의 5'], common_mistakes: [{ wrong: '2/5', diagnosis: '분자끼리·분모끼리 더함', hint: '분모가 다른 분수는 먼저 무엇을 해야 할까요?' }], hints: ['분모가 같나요?', '두 분수를 분모 6으로 바꿔 보세요.', '바꾼 두 분수의 분자를 더하면 얼마인가요?'] },
  ],
});

// K-1 S-7(퀵소트 분할) 형태: 배열 답, 음수가 없는 순서 목록
const s7 = () => ({
  no: 2,
  final_answer: '[3, 1, 4, 5, 8]',
  steps: [
    { id: 1, kind: 'concept', concept: '피벗', question: '피벗을 마지막 원소로 잡으면 이 배열의 피벗은 무엇인가요?', expected: '4', accept: ['피벗은 4'], common_mistakes: [{ wrong: '5', diagnosis: '첫 원소를 피벗으로 잡음', hint: '마지막 원소는 무엇인가요?' }], hints: ['피벗은 무엇인가요?', '배열의 끝을 보세요.', '마지막 칸의 값은 무엇인가요?'], foundation: { concept: '배열의 끝', question: '배열 [5, 3, 8, 1, 4]의 원소는 몇 개인가요?', expected: '5', accept: ['5개'] } },
    { id: 2, kind: 'concept', concept: '분할', question: '첫 분할이 끝나면 피벗 4의 왼쪽에는 어떤 값들이 오나요?', expected: '3, 1', accept: ['1, 3'], common_mistakes: [{ wrong: '5, 8', diagnosis: '큰 값을 왼쪽으로 보냄', hint: '피벗보다 작은 값은 어디로 가나요?' }], hints: ['분할은 무엇인가요?', '각 값을 4와 비교하세요.', '4보다 작은 값은 무엇인가요?'], foundation: { concept: '값 비교', question: '3과 피벗 4를 비교하면 3은 어디로 가나요?', expected: '왼쪽', accept: ['왼쪽으로'] } },
    { id: 3, kind: 'task', question: '로무토 방식으로 첫 분할을 끝낸 뒤 배열은 무엇인가요?', expected: '[3, 1, 4, 5, 8]', accept: ['3, 1, 4, 5, 8'], common_mistakes: [{ wrong: '[1, 3, 4, 5, 8]', diagnosis: '완전히 정렬해 버림', hint: '첫 분할만 하면 왼쪽 부분은 어떤 순서인가요?' }], hints: ['로무토 방식은 무엇인가요?', '피벗과 비교하며 교환하세요.', '마지막에 피벗을 어디로 옮기나요?'] },
  ],
});

// 음수 답이 있는 계산 단계표
const negative = () => ({
  no: 3,
  final_answer: '-5',
  steps: [
    { id: 1, question: '3에서 8을 빼면 부호는 어떻게 되나요?', expected: '음수', accept: ['마이너스'], common_mistakes: [{ wrong: '양수', diagnosis: '큰 수에서 뺌', hint: '어느 수가 더 큰가요?' }], hints: ['a', 'b', '어느 쪽이 큰가요?'] },
    { id: 2, question: '3 - 8은 얼마인가요?', expected: '-5', accept: ['마이너스 5'], common_mistakes: [{ wrong: '5', diagnosis: '부호를 빠뜨림', hint: '결과의 부호는 무엇인가요?' }], hints: ['a', 'b', '8에서 3을 뺀 뒤 부호를 붙이면 무엇인가요?'] },
  ],
});

const rules = (r) => r.violations.map((v) => v.rule);

test('정상 단계표(S-8·S-7·음수)는 모두 통과하고 오탐이 없다', () => {
  for (const [name, plan, check] of [
    ['S-8', s8(), { final_answer: '5/6' }],
    ['S-7', s7(), { final_answer: '[3, 1, 4, 5, 8]' }],
    ['음수', negative(), { final_answer: '-5' }],
  ]) {
    const r = evaluatePlanQuality(plan, { check });
    assert.equal(r.passed, true, `${name}: ${JSON.stringify(r.violations)}`);
    assert.equal(r.hasFatal, false);
    assert.equal(r.checks.length, 5);
    assert.deepEqual(r.checks.map((c) => c.key), ['final_answer', 'no_answer_leak', 'no_uncomputed_accept', 'no_foundation_dup', 'source_match']);
    assert.deepEqual(r.checks[4], { key: 'source_match', label: '슬라이드 근거', passed: true, skipped: true, issues: [] });
  }
});

test('mock의 K-1 S-7·S-8 표본도 통과한다', () => {
  const { SAMPLES, planOf } = require('../mock');
  for (const id of ['S-7', 'S-8']) {
    const sample = SAMPLES.find((s) => s.id === id);
    if (!sample) continue; // K-1 파일이 없는 환경
    const r = evaluatePlanQuality(planOf(sample, 1), { check: { final_answer: sample.final_answer } });
    assert.equal(r.passed, true, `${id}: ${JSON.stringify(r.violations)}`);
  }
});

test('uncomputedReason: 정상 값은 통과, 계산 전 식과 "= 값" 병기는 차단', () => {
  for (const ok of ['-5', '5/6', '1/3', '3/6', '[3, 1, 4]', '[-1, -5]', '16 → 56 → 23', '3, 6, 9', '6분의 3', '0.0099', '16.7%']) {
    assert.equal(uncomputedReason(ok), '', ok);
  }
  for (const bad of ['3/6 + 2/6', '3/6+2/6', '2 × 3', '2*3', '5-1', '1+2', '6 ÷ 2', '0.01 * 0.99 = 0.0099', '1/2/3']) {
    assert.notEqual(uncomputedReason(bad), '', bad);
  }
});

test('규칙 1: 최종 답이 검산 답과 다르면 fatal', () => {
  const plan = s8();
  plan.final_answer = '2/5';
  plan.steps[3].expected = '2/5';
  const r = evaluatePlanQuality(plan, { check: { final_answer: '5/6' } });
  assert.equal(r.passed, false);
  assert.equal(r.hasFatal, true);
  const fa = r.violations.filter((v) => v.rule === 'final_answer');
  assert.equal(fa.length, 2);
  assert.ok(fa.every((v) => v.fatal));
  assert.equal(fa[1].stepId, 4);
  assert.equal(r.checks[0].passed, false);

  // check가 없으면 마지막 단계와 단계표 최종 답만 비교(비치명)
  const noCheck = s8();
  noCheck.steps[3].expected = '1/6';
  const r2 = evaluatePlanQuality(noCheck);
  assert.deepEqual(rules(r2), ['final_answer']);
  assert.equal(r2.hasFatal, false);
});

test('규칙 2: 질문·힌트3·기초 질문의 답 노출과 흔한 오답=정답을 잡는다', () => {
  const plan = s8();
  plan.steps[2].question = '1/2을 3/6처럼 분모가 6인 분수로 바꾸면 무엇인가요?';
  plan.steps[2].hints[2] = '답은 3/6입니다.';
  plan.steps[1].foundation.question = '최종 답 5/6의 분모는 무엇인가요?';
  plan.steps[0].common_mistakes[0].wrong = '3 6 9';
  const r = evaluatePlanQuality(plan, { check: { final_answer: '5/6' } });
  const leaks = r.violations.filter((v) => v.rule === 'no_answer_leak');
  assert.deepEqual(leaks.map((v) => v.stepId), [1, 2, 3, 3]);
  assert.ok(leaks.some((v) => /질문에 이 단계 기대 답 "3\/6"/.test(v.detail)));
  assert.ok(leaks.some((v) => /힌트3/.test(v.detail)));
  assert.ok(leaks.some((v) => /기초 질문에 최종 답 "5\/6"/.test(v.detail)));
  assert.ok(leaks.some((v) => /흔한 오답 "3 6 9"/.test(v.detail)));
  assert.equal(r.hasFatal, false);
});

test('규칙 2: "10"은 "100" 안에서 노출로 보지 않는다', () => {
  const plan = negative();
  plan.steps[1].expected = '10';
  plan.steps[1].question = '100에서 90을 빼면 얼마인가요?';
  plan.final_answer = '10';
  const r = evaluatePlanQuality(plan);
  assert.equal(r.violations.filter((v) => v.rule === 'no_answer_leak').length, 0);
});

test('규칙 3: 허용 답의 "3/6 + 2/6"과 기초 기대 답의 "2 × 3"을 차단, 식이 답인 문제는 건너뜀', () => {
  const plan = s8();
  plan.steps[3].accept.push('3/6 + 2/6');
  plan.steps[0].foundation.expected = '2 × 3';
  const r = evaluatePlanQuality(plan, { check: { final_answer: '5/6' } });
  const u = r.violations.filter((v) => v.rule === 'no_uncomputed_accept');
  assert.deepEqual(u.map((v) => v.stepId), [1, 4]);
  assert.match(u[1].detail, /허용 답 "3\/6 \+ 2\/6"/);

  const symbolic = {
    no: 4,
    final_answer: 'dp[n] = dp[n-1] + dp[n-2]',
    steps: [
      { id: 1, question: '마지막 계단에 오는 방법은 몇 가지 경우로 나뉘나요?', expected: '2가지', common_mistakes: [{ wrong: '1가지', diagnosis: '', hint: '마지막에 몇 칸 오를 수 있나요?' }], hints: ['a', 'b', '1칸과 2칸 중 무엇을 오르나요?'] },
      { id: 2, question: '점화식은 무엇인가요?', expected: 'dp[n] = dp[n-1] + dp[n-2]', accept: ['f(n) = f(n-1) + f(n-2)'], common_mistakes: [{ wrong: 'dp[n] = dp[n-1]', diagnosis: '', hint: '두 칸 오르는 경우는 어디에 있나요?' }], hints: ['a', 'b', '두 경우를 어떻게 합치나요?'] },
    ],
  };
  assert.deepEqual(rules(evaluatePlanQuality(symbolic)), []);
});

test('규칙 4: 기초 질문 기대 답이 원래 답과 같거나 비었거나 질문이 같으면 위반', () => {
  const plan = s8();
  plan.steps[2].foundation.expected = '3/6';
  plan.steps[1].foundation.question = '  2와 3의 공배수 중 가장 작은 수는 무엇인가요? ';
  plan.steps[0].foundation.expected = '';
  const r = evaluatePlanQuality(plan, { check: { final_answer: '5/6' } });
  const d = r.violations.filter((v) => v.rule === 'no_foundation_dup');
  assert.deepEqual(d.map((v) => v.stepId), [1, 2, 3]);
  assert.match(d[0].detail, /비어 있음/);
  assert.match(d[1].detail, /원래 질문과 같음/);
  assert.match(d[2].detail, /원래 단계 기대 답과 같음/);

  const toFinal = s8();
  toFinal.steps[1].foundation.expected = '5/6';
  assert.match(evaluatePlanQuality(toFinal).violations[0].detail, /최종 답과 같음/);
});

test('규칙 5: 자료가 있으면 출처 파일명·쪽 범위를 검사한다', () => {
  const materials = [{ name: '4주차_분수.pdf', pages: ['배수', '최소공배수', '통분'] }];
  const plan = s8();
  plan.steps[0].source = '4주차 분수 p.1';
  plan.steps[1].source = '4주차_분수 p.2-3';
  plan.steps[2].source = '4주차_분수 p.12';
  plan.steps[3].source = '9주차_행렬 p.1';
  const r = evaluatePlanQuality(plan, { check: { final_answer: '5/6' }, materials });
  const src = r.violations.filter((v) => v.rule === 'source_match');
  assert.deepEqual(src.map((v) => v.stepId), [3, 4]);
  assert.match(src[0].detail, /1~3쪽/);
  assert.match(src[1].detail, /첨부 자료에 없음/);
  const item = r.checks.find((c) => c.key === 'source_match');
  assert.equal(item.skipped, undefined);
  assert.equal(item.passed, false);
  assert.equal(item.issues.length, 2);
  assert.match(item.issues[0], /^3단계: /);
});

test('formatRepairFeedback: 단계·규칙 이름과 수정 방법을 담은 지시문', () => {
  assert.equal(formatRepairFeedback([]), '');
  const plan = s8();
  plan.steps[3].accept.push('3/6 + 2/6');
  plan.final_answer = '1/6';
  const { violations } = evaluatePlanQuality(plan, { check: { final_answer: '5/6' } });
  const text = formatRepairFeedback(violations);
  assert.match(text, /^이전 단계표가 품질 검사를 통과하지 못했습니다/);
  assert.match(text, /- \[이중 검산 일치\] \(필수\) 단계표 최종 답 "1\/6"/);
  assert.match(text, /- \[4단계 · 미계산 식 차단\] 허용 답 "3\/6 \+ 2\/6"/);
  assert.match(text, /계산을 끝낸 값 하나만/);
});

test('buildQualityReport: 요약·repaired·needsConfirm', () => {
  const ok = evaluatePlanQuality(s8(), { check: { final_answer: '5/6' } });
  const first = buildQualityReport(ok);
  assert.deepEqual(
    { passed: first.passed, attempts: first.attempts, repaired: first.repaired, needsConfirm: first.needsConfirm },
    { passed: true, attempts: 1, repaired: false, needsConfirm: false },
  );
  assert.equal(first.summary, '이중 검산 일치 · 답 노출 0건 · 미계산 식 0건 · 기초 중복 0건');

  const repaired = buildQualityReport(ok, { attempts: 2 });
  assert.equal(repaired.repaired, true);
  assert.match(repaired.summary, /자동 복구 \(2회 시도\)$/);

  const withSource = s8();
  withSource.steps[0].source = '4주차_분수 p.1';
  const srcOk = buildQualityReport(evaluatePlanQuality(withSource, { materials: [{ name: '4주차_분수', pages: ['a'] }] }));
  assert.match(srcOk.summary, / · 슬라이드 근거 일치$/);

  const bad = s8();
  bad.steps[3].accept.push('3/6 + 2/6');
  bad.steps[2].foundation.expected = '3/6';
  const failed = buildQualityReport(evaluatePlanQuality(bad), { attempts: 3, needsConfirm: true });
  assert.equal(failed.passed, false);
  assert.equal(failed.repaired, false);
  assert.equal(failed.needsConfirm, true);
  assert.equal(failed.summary, '이중 검산 일치 · 답 노출 0건 · 미계산 식 1건 · 기초 중복 1건 · 실패 2개 항목 · 교수 확인 필요');
  assert.equal(failed.violations.length, 2);
});
