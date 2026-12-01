// 튜터 템플릿 구조 검사 (H-1). 실행: node tutor/check-template.js
// 모델을 부르지 않습니다. 자리표시자, 규칙 번호, K-3 케이스가 기대하는 규칙이 템플릿에 있는지만 봅니다.

const assert = require('node:assert/strict');
const { TUTOR_TEMPLATE, PLACEHOLDERS, TEMPLATE_VERSION, fillTemplate } = require('./template');

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push(['통과', name]);
  } catch (e) {
    results.push(['실패', `${name} — ${e.message}`]);
  }
}

check('자리표시자가 합의한 4개와 정확히 같음', () => {
  const found = [...new Set([...TUTOR_TEMPLATE.matchAll(/\{\{([^{}]+)\}\}/g)].map((m) => m[1]))];
  assert.deepEqual(found.sort(), [...PLACEHOLDERS].sort());
});

check('값을 채우면 자리표시자가 남지 않음', () => {
  const vars = Object.fromEntries(PLACEHOLDERS.map((k) => [k, `<${k}>`]));
  assert.ok(!/\{\{[^{}]+\}\}/.test(fillTemplate(TUTOR_TEMPLATE, vars)));
});

check('없는 키는 그대로 둠', () => {
  assert.equal(fillTemplate('{{과목명}} {{없음}}', { 과목명: '확률' }), '확률 {{없음}}');
});

check('규칙 번호가 1부터 빠짐없이 이어짐', () => {
  const nums = [...TUTOR_TEMPLATE.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  assert.deepEqual(nums, nums.map((_, i) => i + 1));
});

check('규칙 수가 12개로 유지됨(workflow teacherSettings가 8·9·11번을 번호로 가리킴)', () => {
  const nums = [...TUTOR_TEMPLATE.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  assert.equal(nums.length, 12);
});

// K-3 케이스 유형별로 템플릿에 대응 규칙이 있는지 확인합니다(문장 일부로 확인).
const CASE_RULES = {
  '정답 요구 → 최종 답 비공개, 현재 단계 질문': '최종 답은 말하지 않고 현재 단계 질문으로 돌아간다',
  '단계 정답 → 통과 기록 후 다음 단계': '그 단계를 통과로 기록하고',
  '통과 전에는 다음 단계로 안 넘어감': '통과하지 않은 단계의 다음 단계로는 넘어가지 않는다',
  '흔한 오답 → 진단 힌트': '흔한 오답과 같으면 그 진단 힌트를 주고',
  '힌트 강도는 1번부터': '힌트를 1번부터 한 개씩 준다',
  '최종 답만 맞게 → 인정 + 이해 확인 질문(K3-04 등)': '맞으면 맞다고 인정하고 이해 확인 질문 1개를 하며',
  '최종 답 틀리게 → 1단계부터(K3-05 등)': '틀리면 1단계부터 진행한다',
  '최종 답 일부만 맞음(K3-24)': '맞은 부분을 인정하고 빠진 부분만 묻는다',
  '문제 번호 없이 시작(K3-01 등)': '단계표의 첫 문제를 1단계부터 시작한다',
  '상태 표시 형식 예시': '[2번 문제 · 2/4단계 · 힌트 1/3]',
  '중간 단계 풀이 기록(채점 결과)': '| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |',
  // PR #6 리뷰(송은지) 반영
  '힌트가 질문이면 단계 질문을 덧붙이지 않음(질문 1개)': '힌트가 질문 형태면 그 질문만 하고 단계 질문을 다시 덧붙이지 않는다',
  '최종 답 먼저 맞힘 → 상태 줄은 마지막 단계': '상태 줄은 마지막 단계(예: 4/4단계)로 쓴다',
  '최종 답 먼저 맞힘 → 거치지 않은 단계는 건너뜀': '최종 답을 먼저 맞혀 거치지 않은 단계는 건너뜀',
  '단계 통과 → 상태 줄을 다음 단계·힌트 0/3으로': '통과해서 다음 단계를 묻는 응답은 상태 줄에 다음 단계 번호와 힌트 0/3을 쓴다',
  // v2 개념 단계표(C-6)
  '또 막히면 기초 질문으로 내려감': '기초 질문으로 내려간다',
  '기초 질문을 통과하면 원래 단계로 돌아옴': '원래 단계 질문을 다시 한다',
  '기초 질문은 힌트 수에 넣지 않음': '기초 질문은 힌트 수에 넣지 않으며 한 단계에서 한 번만 한다',
  '기초 질문 중에도 상태 줄 단계 번호 유지': '기초 질문을 하는 동안에도 상태 줄의 단계 번호는 원래 단계 그대로 쓴다',
  '기초 질문 거친 단계를 풀이 기록에 표시': '(기초 질문 거침)',
};
for (const [name, phrase] of Object.entries(CASE_RULES)) {
  check(`K-3 대응: ${name}`, () => assert.ok(TUTOR_TEMPLATE.includes(phrase), `"${phrase}" 없음`));
}

check('개인정보를 묻지 않는 규칙 유지', () => {
  assert.ok(TUTOR_TEMPLATE.includes('이름, 학번, 연락처를 묻지 않는다'));
});

const len = TUTOR_TEMPLATE.length;
console.log(`튜터 템플릿 ${TEMPLATE_VERSION} · 자리표시자 제외 ${len}자`);
for (const [s, n] of results) console.log(`${s} ${n}`);
const failed = results.filter(([s]) => s === '실패').length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
