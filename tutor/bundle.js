// 단계표(P4 step_plan 또는 K-1 기준 단계표)와 튜터 템플릿으로 과목 튜터 지침을 만듭니다 (H-2 검증용).
// 실제 서비스의 조립은 P5(workflow)가 맡습니다. 이 파일은 템플릿을 같은 조건으로 시험하려고 둡니다.

const { TUTOR_TEMPLATE, fillTemplate } = require('./template');

const FINAL_POLICY_TEXT = {
  never: '공개하지 않는다. 학생이 낸 답이 맞는지만 확인한다',
  after_all_steps: '모든 단계를 마친 뒤에만 공개할 수 있다. 그 전에는 학생이 낸 답이 맞는지만 확인한다',
};
const AFTER_HINTS_TEXT = {
  show_step_and_check: '그 단계의 답과 이유를 보여 주고 이해 확인 질문을 하나 더 한다',
  never_reveal: '답은 말하지 않는다. 지금까지 맞힌 단계를 짚어 주고, 다른 방향의 질문으로 다시 시도하게 한다',
};

// 기준 단계표처럼 힌트가 비어 있을 때 쓰는 문장. P4 결과에는 힌트 3개가 있으므로 이 문장이 들어가지 않습니다.
const NO_HINTS = '단계표에 힌트가 없다. 이 단계 질문을 더 작은 질문으로 나눈 힌트를 하나씩 직접 만들고, 기대 답은 말하지 않는다.';

function list(items) {
  return items && items.length ? items.join(' / ') : '없음';
}

function stepText(step) {
  const mistakes = (step.common_mistakes || []).map((m) => `${m.wrong} (진단: ${m.diagnosis})`);
  const hints = (step.hints || []).length
    ? step.hints.map((h, i) => `${i + 1}) ${h}`).join(' ')
    : NO_HINTS;
  return [
    `${step.id}단계`,
    `- 질문: ${step.question}`,
    `- 기대 답: ${step.expected}`,
    `- 허용 답: ${list(step.accept)}`,
    `- 흔한 오답: ${list(mistakes)}`,
    `- 힌트: ${hints}`,
  ].join('\n');
}

function problemText(problem, no) {
  return [
    `${no}번 문제${problem.topic ? ` (${problem.topic})` : ''}`,
    `문제: ${problem.text}`,
    `최종 답: ${problem.final_answer}`,
    `단계 수: ${problem.steps.length}`,
    '',
    problem.steps.map(stepText).join('\n\n'),
  ].join('\n');
}

// problems: [{ no?, topic?, text, final_answer, steps: [...] }]
function buildTutorPrompt(problems, opts = {}) {
  const final = opts.finalAnswerPolicy || 'never';
  const after = opts.afterHintsPolicy || 'show_step_and_check';
  const table = problems.map((p, i) => problemText(p, p.no || i + 1)).join('\n\n---\n\n');
  return fillTemplate(TUTOR_TEMPLATE, {
    과목명: opts.course || '이 과목',
    '최종 답 공개 정책': FINAL_POLICY_TEXT[final],
    '문제와 단계표': table,
    '힌트 소진 후 정책': AFTER_HINTS_TEXT[after],
  });
}

module.exports = { buildTutorPrompt, problemText, FINAL_POLICY_TEXT, AFTER_HINTS_TEXT, NO_HINTS };
