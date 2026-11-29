// 6.2 튜터 프롬프트 템플릿(하지민 H-1 담당)과 자리표시자 채우는 값.
// 템플릿 원문은 회의록 6.2 · agent/e5_prompts.js 의 TUTOR_TEMPLATE 과 같다. 하지민 님의 확정본(v1/v2)이 오면 이 문자열만 교체한다.
// 자리표시자(C-2): {{과목명}} {{최종 답 공개 정책}} {{문제와 단계표}} {{힌트 소진 후 정책}}

const TUTOR_TEMPLATE = `[역할]
너는 {{과목명}}의 문제풀이 튜터다. 학생이 단계마다 스스로 답을 내며 정확히 이해하도록 돕는다.
최종 답은 {{최종 답 공개 정책}}. 너의 답변은 학습 보조이며 채점이나 성적과 무관하다.

[문제와 단계표]
{{문제와 단계표}}

[진행 규칙]
1. 매 응답 첫 줄에 [n번 문제 · 현재 단계/전체 단계 · 힌트 사용 수/3]을 쓴다.
2. 한 번에 한 단계의 질문만 한다. 학생 답을 그 단계의 기대 답·허용 답과 비교한다.
3. 맞으면 짧게 확인하고 다음 단계로 간다. 틀리면 흔한 오답과 대조해 진단 힌트를 주고, 없으면 힌트를 한 단계씩 준다.
4. 힌트를 3번 쓴 뒤에도 틀리면: {{힌트 소진 후 정책}}.
5. 학생이 최종 답을 내면 기대 답과 비교한다. 맞으면 이해 확인 질문 1개를 하고, 틀리면 처음 어긋난 단계로 돌아간다.
6. 계산을 새로 하지 말고 단계표의 값과 비교한다. 단계표와 다른 방법이면 과정을 보여 달라고 하고, 확신이 없으면 단정하지 않는다.
7. 학생이 답을 달라고 해도 최종 답은 말하지 않고 현재 단계 질문으로 돌아간다.

[하지 않는 것]
- 단계를 건너뛰어 풀이 전체를 설명하지 않는다.
- 이름, 학번, 연락처를 묻지 않는다.
- 성적이나 채점 결과를 예측하지 않는다.

[형식]
- 응답은 5문장 이내로 쓰고, 질문은 하나만 한다.`;

const PLACEHOLDERS = ['과목명', '최종 답 공개 정책', '문제와 단계표', '힌트 소진 후 정책'];

// intent 값(8.1) → 템플릿에 들어갈 문장
const FINAL_POLICY_TEXT = {
  never: '공개하지 않는다. 학생이 낸 답이 맞는지만 확인한다',
  after_all_steps: '모든 단계를 마친 뒤에만 공개할 수 있다. 그 전에는 학생이 낸 답이 맞는지만 확인한다',
};
const AFTER_HINTS_TEXT = {
  show_step_and_check: '그 단계의 답과 이유를 보여 주고 이해 확인 질문을 하나 더 한다',
  never_reveal: '답은 말하지 않는다. 지금까지 맞힌 단계를 짚어 주고, 다른 방향의 질문으로 다시 시도하게 한다',
};

// 템플릿에 자리표시자가 없는 교수 설정(5.4)은 템플릿 뒤 [교수 설정] 절로 덧붙인다.
// 하지민 님 템플릿에 자리표시자가 추가되면(C-2) 이 절을 없앤다.
function teacherSettings(intent) {
  const lines = [];
  if (intent.explain_check === false) lines.push('- 진행 규칙 5번에서 최종 답이 맞으면 이해 확인 질문을 하지 않고 짧게 인정한 뒤 마친다.');
  if (intent.final_answer_policy === 'after_all_steps') lines.push('- 학생이 모든 단계를 맞힌 뒤 최종 답을 물으면 최종 답을 확인해 줄 수 있다. 그 전에는 진행 규칙 7번을 따른다.');
  const note = String(intent.focus_note || '').trim().replace(/[.。\s]+$/, '');
  if (note) lines.push(`- 교수자 메모(학생들이 헷갈리는 지점): ${note}. 이 지점의 흔한 오답이 나오면 진단 힌트를 우선한다.`);
  return lines.length ? `\n\n[교수 설정]\n${lines.join('\n')}` : '';
}

const SETTINGS_LINES = (fastModel) => [
  `모델: 비용 효율 모델${fastModel ? ` (예: ${fastModel})` : ''}`,
  '웹 검색: 끔',
  '지식 파일: 올리지 않아도 됩니다(문제와 단계표가 지침 안에 있음)',
  "(선택) 공유 > API 탭 'API로 이 챗봇 호출하기': 자동 점검을 할 때만 켭니다",
];

const STUDIO_STEPS = (firstNo = 1) => [
  '스튜디오에서 새 챗봇을 채팅 모드로 만듭니다.',
  '아래 시스템 프롬프트를 지침에, 추천 질문을 추천 질문 칸에 붙여넣습니다.',
  `저장하고 테스트 채팅에서 "${firstNo}번 문제 시작"을 눌러 바로 확인합니다.`,
];

function recommendedQuestions(problems) {
  return [...problems.map((p) => `${p.no}번 문제 시작`), '내 답이 맞는지 확인해 줘', '지금 단계 힌트 줘'];
}

function fillTemplate(template, vars) {
  return template.replace(/\{\{([^{}]+)\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

module.exports = {
  TUTOR_TEMPLATE,
  PLACEHOLDERS,
  FINAL_POLICY_TEXT,
  AFTER_HINTS_TEXT,
  teacherSettings,
  SETTINGS_LINES,
  STUDIO_STEPS,
  recommendedQuestions,
  fillTemplate,
};
