// 튜터 템플릿과 자리표시자 값 (J-3).
// 템플릿 원문은 하지민 님 단일 소스 tutor/template.js 를 불러 쓴다(사본을 두지 않음, PR #6 요청).
// 자리표시자(C-2): {{과목명}} {{최종 답 공개 정책}} {{문제와 단계표}} {{힌트 소진 후 정책}}
const { TUTOR_TEMPLATE, PLACEHOLDERS, TEMPLATE_VERSION, fillTemplate } = require('../tutor/template');

// intent 값(8.1) → 템플릿에 들어갈 문장
const FINAL_POLICY_TEXT = {
  never: '공개하지 않는다. 학생이 낸 답이 맞는지만 확인한다',
  after_all_steps: '모든 단계를 마친 뒤에만 공개할 수 있다. 그 전에는 학생이 낸 답이 맞는지만 확인한다',
};
const AFTER_HINTS_TEXT = {
  show_step_and_check: '그 단계의 답과 이유를 보여 주고 이해 확인 질문을 하나 더 한다',
  never_reveal: '답은 말하지 않는다. 지금까지 맞힌 단계를 짚어 주고, 다른 방향의 질문으로 다시 시도하게 한다',
};

// 템플릿에 자리표시자가 없는 교수 설정(5.4)은 템플릿 뒤 [교수 설정] 절로 덧붙인다(C-2 결정 전까지).
// 규칙 번호는 템플릿 v1.2 기준: 8(최종 답 먼저), 9(모든 단계 통과 후 최종 답), 11(답 요구).
function teacherSettings(intent) {
  const lines = [];
  if (intent.explain_check === false) lines.push('- 진행 규칙 8·9번에서 최종 답이 맞아도 이해 확인 질문을 하지 않고 짧게 인정한 뒤 마친다.');
  if (intent.final_answer_policy === 'after_all_steps') lines.push('- 학생이 모든 단계를 통과한 뒤 최종 답을 물으면 최종 답을 확인해 줄 수 있다. 그 전에는 진행 규칙 11번을 따른다.');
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

// 추천 질문: 문제마다 "N번 문제 시작" + 공통 3개(규칙 12 풀이 기록 포함, PR #6 요청)
function recommendedQuestions(problems) {
  return [...problems.map((p) => `${p.no}번 문제 시작`), '내 답이 맞는지 확인해 줘', '지금 단계 힌트 줘', '내 풀이 기록 보여 줘'];
}

// 스튜디오 제약(H-6): 추천 질문 최대 10개, 질문당 100자 / 튜터당 2문제 이하 권장 / 지침 8,000자 기준
const STUDIO_LIMITS = {
  promptChars: Number(process.env.STUDIO_PROMPT_LIMIT) || 8000,
  maxQuestions: 10,
  questionChars: 100,
  maxProblemsPerTutor: 2,
};

module.exports = {
  TUTOR_TEMPLATE,
  TEMPLATE_VERSION,
  PLACEHOLDERS,
  FINAL_POLICY_TEXT,
  AFTER_HINTS_TEXT,
  teacherSettings,
  SETTINGS_LINES,
  STUDIO_STEPS,
  STUDIO_LIMITS,
  recommendedQuestions,
  fillTemplate,
};
