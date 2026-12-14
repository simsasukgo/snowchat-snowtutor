// P5 프롬프트 조립의 기준 구현(코드). 스튜디오에서는 P5 에이전트 노드가 같은 결과를 만들고,
// 로컬 러너는 이 결과와 P5 출력을 대조해 템플릿 문장 누락·값 변경을 잡는다(validateBundle).
const {
  TUTOR_TEMPLATE,
  FINAL_POLICY_TEXT,
  AFTER_HINTS_TEXT,
  teacherSettings,
  SETTINGS_LINES,
  STUDIO_STEPS,
  STUDIO_LIMITS,
  recommendedQuestions,
  fillTemplate,
} = require('./template');
const { same } = require('./values');

const TYPE_LABEL = { calculation: '계산형', trace: '절차 추적형' };
const STATUS_LABEL = {
  ok: '검산 일치',
  mismatch: '교수 정답과 다름',
  uncertain: '검산에서 확신 낮음',
  need_confirm: '교수 확인 필요',
};

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const hasConcepts = (plans) => plans.some((p) => (p.steps || []).some((s) => s.kind || s.concept));

/** 단계 머리줄: 개념 단계표(C-6)면 "개념: 피벗" / "과제", 아니면 목표만 */
function stepHead(s) {
  const label = s.kind === 'task' ? '과제' : s.concept ? `개념: ${s.concept}` : '';
  return `[${s.id}단계] ${label ? `${label} | ` : ''}목표: ${s.goal || '-'}`;
}

/** 단계의 강의자료 안내 줄. 안내할 것이 없으면 null */
function sourceLine(s) {
  if (s.source) return `강의자료 근거: ${s.source} (기초 질문에서도 막히면 "강의자료 ${s.source}를 먼저 보고 다시 답해 볼까요?"라고 쪽수를 안내한다)`;
  if (s.out_of_scope && s.kind !== 'task') return '참고: 범위 외 선수 개념(업로드된 강의자료에 없음 · 더 쉬운 말로 보충 안내)';
  return null;
}

/** P5(모델)가 쓴 지침은 단계별 강의자료 안내 줄을 빠뜨리거나 바꿔 쓸 수 있어, 단계표대로 다시 넣는다. */
function restoreSourceLines(systemPrompt, plans) {
  const out = [];
  let plan = null;
  for (const line of String(systemPrompt).split('\n')) {
    if (/^(강의자료 근거:|참고: 범위 외 선수 개념)/.test(line)) continue;
    out.push(line);
    const problem = line.match(/^■ (\d+)번 문제/);
    if (problem) plan = plans.find((p) => p.no === Number(problem[1])) || null;
    const head = line.match(/^\[(\d+)단계\]/);
    const step = head && plan?.steps.find((s) => String(s.id) === head[1]);
    const add = step && sourceLine(step);
    if (add) out.push(add);
  }
  return out.join('\n');
}

/** 시스템 프롬프트 안의 [문제와 단계표] — 사람이 읽기 쉽고 JSON보다 짧은 형식 */
function renderProblemBlock(problem, plan) {
  const out = [];
  out.push(`■ ${problem.no}번 문제 (${TYPE_LABEL[problem.type] || '계산형'})`);
  out.push(`문제: ${problem.text}`);
  out.push(`최종 답: ${plan.final_answer}`);
  out.push(`전체 단계: ${plan.steps.length}`);
  for (const s of plan.steps) {
    out.push(stepHead(s));
    out.push(`질문: ${s.question}`);
    out.push(`기대 답: ${s.expected}${s.accept?.length ? ` | 허용 답: ${s.accept.join('; ')}` : ''}`);
    for (const m of s.common_mistakes || []) out.push(`흔한 오답: "${m.wrong}" → ${m.diagnosis} → 진단 힌트: ${m.hint}`);
    const f = s.foundation;
    if (f?.question) out.push(`기초 질문(막힐 때${f.concept ? ` · 개념: ${f.concept}` : ''}): ${f.question} | 기초 기대 답: ${f.expected ?? '-'}${f.accept?.length ? ` | 기초 허용 답: ${f.accept.join('; ')}` : ''}`);
    const note = sourceLine(s);
    if (note) out.push(note);
    out.push(`힌트: ① ${s.hints?.[0] ?? ''} ② ${s.hints?.[1] ?? ''} ③ ${s.hints?.[2] ?? ''}`);
  }
  return out.join('\n');
}

function buildSystemPrompt(intentConfig, plans) {
  const intent = intentConfig.intent;
  const blocks = plans.map((plan) => renderProblemBlock(intentConfig.problems.find((p) => p.no === plan.no) || { no: plan.no, text: '' }, plan));
  return (
    fillTemplate(TUTOR_TEMPLATE, {
      과목명: intentConfig.course || '이 과목',
      '최종 답 공개 정책': FINAL_POLICY_TEXT[intent.final_answer_policy] || FINAL_POLICY_TEXT.never,
      '문제와 단계표': blocks.join('\n\n'),
      '힌트 소진 후 정책': AFTER_HINTS_TEXT[intent.after_hints_policy] || AFTER_HINTS_TEXT.show_step_and_check,
    }) + teacherSettings(intent)
  );
}

function answerCheckLines(intentConfig, checks, plans) {
  return plans.map((plan) => {
    const c = checks.find((x) => x.no === plan.no) || {};
    const p = intentConfig.problems.find((x) => x.no === plan.no) || {};
    const given = p.given_answer ?? c.given_answer ?? null;
    const verdict = given == null ? '교수 정답 없음 — 게시 전에 최종 답을 한 번 확인해 주세요' : same(given, plan.final_answer) ? '교수 정답과 일치' : `교수 정답(${given})과 다름 — 확인 필요`;
    return `- ${plan.no}번 최종 답 **${plan.final_answer}** · ${STATUS_LABEL[c.status] || '검산 결과 없음'} · ${verdict}${c.recheck ? ` · ${c.recheck}` : ''}`;
  });
}

function summaryTable(plans) {
  const concept = hasConcepts(plans);
  const rows = concept
    ? ['| 문제 | 단계 | 개념 | 학생에게 할 질문 | 기대 답 | 대비한 흔한 오답 |', '|---|---|---|---|---|---|']
    : ['| 문제 | 단계 | 학생에게 할 질문 | 기대 답 | 대비한 흔한 오답 |', '|---|---|---|---|---|'];
  for (const plan of plans) {
    for (const s of plan.steps) {
      const cm = (s.common_mistakes || []).map((m) => `${m.wrong} (${m.diagnosis})`).join(', ');
      const label = s.kind === 'task' ? '과제' : s.concept || '-';
      rows.push(`| ${plan.no}번 | ${s.id} |${concept ? ` ${cell(label)} |` : ''} ${cell(s.question)} | ${cell(s.expected)} | ${cell(cm)} |`);
    }
  }
  return rows.join('\n');
}

/** C-1 (나) 한 번에 한 문제: 남은 문제 안내 줄 */
function remainingLine(intentConfig) {
  const rest = intentConfig.remaining || [];
  return rest.length ? `남은 문제: ${rest.map((n) => `${n}번`).join(', ')} — "다음 문제"라고 보내면 이어서 만듭니다. 튜터는 문제마다 따로 만드는 것을 권장합니다(튜터당 ${STUDIO_LIMITS.maxProblemsPerTutor}문제 이하, H-6).` : '';
}

/**
 * 붙여넣기 묶음 전체(교수자에게 보내는 응답)를 만든다.
 * @returns {{ text, system_prompt, recommended_questions, settings, char_count }}
 */
function assembleBundle(intentConfig, checks, plans, { fastModel, changes = [] } = {}) {
  const ordered = [...plans].sort((a, b) => a.no - b.no);
  const system_prompt = buildSystemPrompt(intentConfig, ordered);
  const recommended_questions = recommendedQuestions(intentConfig.problems.filter((p) => ordered.some((x) => x.no === p.no)));
  const settings = SETTINGS_LINES(fastModel);
  const md = [];
  if (changes.length) md.push('## 수정 반영', ...changes.map((c) => `- ${c}`), '');
  md.push('## 1. 정답 확인', ...answerCheckLines(intentConfig, checks, ordered), '');
  md.push('## 2. 단계표 요약 (교수자 확인용)', summaryTable(ordered), '');
  md.push('## 3. 붙여넣기 묶음', '### Studio 적용 3단계', ...STUDIO_STEPS(ordered[0]?.no ?? 1).map((s, i) => `${i + 1}. ${s}`), '');
  md.push('### 시스템 프롬프트', '```text', system_prompt, '```', '');
  md.push('### 추천 질문', ...recommended_questions.map((q) => `- ${q}`), '');
  md.push('### 권장 설정', ...settings.map((s) => `- ${s}`), '');
  md.push('## 4. 수정 안내', '고칠 점을 말로 적어 주세요. 예: "2단계 힌트를 더 쉽게", "3단계 빼 줘", "다 풀면 정답 알려줘도 돼"');
  const rest = remainingLine(intentConfig);
  if (rest) md.push('', rest);
  return { text: md.join('\n'), system_prompt, recommended_questions, settings, char_count: system_prompt.length };
}

/** P5 출력(마크다운)에서 시스템 프롬프트 코드 블록을 꺼낸다. */
function extractSystemPrompt(bundleText) {
  const t = String(bundleText ?? '');
  const i = t.indexOf('### 시스템 프롬프트');
  if (i < 0) return '';
  const rest = t.slice(i);
  const m = rest.match(/```(?:text)?\s*\n([\s\S]*?)\n```/);
  return m ? m[1] : '';
}

// 표기 차이(공백·대괄호·화살표, 끝의 괄호 설명)만 없앤 비교용 문자열 — p4check 와 같음
const norm = (v) => String(v).replace(/→|->/g, ',').replace(/[\s`[\]]/g, '').toLowerCase();
const forms = (v) => [norm(v), norm(String(v).replace(/\s\([^()]*\)\s*$/, ''))];

/**
 * P4 단계표 구조 검사 — agent/v4_compare.js 의 p4check 와 같은 규칙(12/1 동기화) + 개념 단계표(C-6) 검사.
 * solution(P2 출력)을 주면 기대 답이 풀이 결과와 맞는지도 본다(P4가 값을 새로 계산했는지 의심).
 */
function validateStepPlan(plan, solution, finalRef) {
  const bad = [];
  const st = plan?.steps || [];
  const finals = [plan?.final_answer, finalRef].filter(Boolean).flatMap(forms);
  if (st.length < 3 || st.length > 6) bad.push(`단계 수 ${st.length}`);
  st.forEach((x, i) => {
    const n = i + 1;
    if (!x.question || !x.expected) bad.push(`${n}단계 질문/기대 답 비어 있음`);
    if (!Array.isArray(x.hints) || x.hints.length !== 3) bad.push(`${n}단계 힌트 3개 아님`);
    const cm = (x.common_mistakes || []).length;
    if (cm < 1 || cm > 3) bad.push(`${n}단계 흔한 오답 ${cm}개`);
    const text = [x.goal, x.question, ...(x.hints || []), ...(x.common_mistakes || []).map((m) => `${m.diagnosis}${m.hint}`)].join(' ');
    if (/[一-鿿぀-ヿ]/.test(text)) bad.push(`${n}단계에 한자·일본어 섞임`);
    if (/\d\s*[×÷*+/-]\s*\d[^,]*=/.test(String(x.expected || ''))) bad.push(`${n}단계 기대 답에 식과 값이 함께 있음`);
    if (String(x.expected || '').length > 40) bad.push(`${n}단계 기대 답이 문장처럼 김`);
    if ((x.accept || []).length > 3) bad.push(`${n}단계 허용 답 3개 초과`);
    const e = String(x.expected || '').trim();
    const num = /\d/.test(e) && e.length >= 2;
    if (num && String(x.question || '').includes(e)) bad.push(`${n}단계 질문에 기대 답 노출`);
    if (num && String(x.hints?.[2] || '').includes(e)) bad.push(`${n}단계 힌트3에 기대 답 노출`);
    const wrongs = (x.common_mistakes || []).map((m) => norm(m.wrong || ''));
    if (wrongs.some((w) => finals.includes(w))) bad.push(`${n}단계 흔한 오답이 최종 답과 같음`);
    else if (wrongs.some((w) => [x.expected, ...(x.accept || [])].filter(Boolean).flatMap(forms).includes(w))) bad.push(`${n}단계 흔한 오답이 기대 답·허용 답과 같음`);
    const dh = (x.common_mistakes || []).map((m) => String(m.hint || ''));
    if (dh.some((h) => !/얼마|무엇|뭐|뭘|어느|어떤|어떻게|어디|몇|누구|언제/.test(h) || /않(?:을까|나|니|는지)요?\s*[?？]\s*$/.test(h))) bad.push(`${n}단계 진단 힌트가 예/아니오 질문일 수 있음`);
    if (num && dh.some((h) => h.includes(e))) bad.push(`${n}단계 진단 힌트에 기대 답 노출`);
    // 개념 단계표(C-6): kind·concept·foundation
    if (x.kind && !['concept', 'task'].includes(x.kind)) bad.push(`${n}단계 kind 값(${x.kind})이 concept/task가 아님`);
    if (x.kind === 'concept' && !x.concept) bad.push(`${n}단계 개념 이름(concept) 없음`);
    if (x.foundation && (!x.foundation.question || x.foundation.expected == null || x.foundation.expected === '')) bad.push(`${n}단계 기초 질문(foundation)의 질문/기대 답 비어 있음`);
  });
  if (st.some((x) => x.kind) && st.length && st[st.length - 1].kind !== 'task') bad.push('마지막 단계 kind가 task가 아님');
  if (st.length && !same(st[st.length - 1].expected, plan.final_answer)) bad.push(`마지막 단계 기대 답(${st[st.length - 1].expected})이 최종 답과 다름`);
  if (solution?.steps?.length) {
    const res = solution.steps.map((x) => x.result);
    // 개념 단계(kind=concept)는 풀이 계산이 아니라 개념 확인이라 P2 결과와 대조하지 않는다.
    const unmatched = st.filter((x) => x.kind !== 'concept' && !res.some((r) => same(x.expected, r) || String(r).includes(String(x.expected)) || String(x.expected).includes(String(r)))).length;
    if (unmatched) bad.push(`P2 풀이 결과와 안 맞는 기대 답 ${unmatched}개(재계산 의심, 사람이 확인)`);
  }
  return bad;
}

// 템플릿의 모든 고정 문장(자리표시자가 있는 줄은 자리표시자 앞부분)이 결과에 그대로 있어야 한다.
const RULE_LINES = TUTOR_TEMPLATE.split('\n').map((l) => l.trim()).filter(Boolean);

/**
 * 붙여넣기용 시스템 프롬프트 검사(P5 결과용).
 * - 자리표시자가 남아 있지 않은가 / 템플릿 문장이 그대로 있는가 / 문제·최종 답·기대 답이 모두 들어갔는가 / 길이·문제 수·추천 질문(H-6)
 */
function validateBundle(systemPrompt, intentConfig, plans, { charLimit = STUDIO_LIMITS.promptChars, questions } = {}) {
  const p = String(systemPrompt ?? '');
  const issues = [];
  if (!p.trim()) return { ok: false, issues: ['시스템 프롬프트를 찾지 못함'], warnings: [], char_count: 0 };
  if (/\{\{[^{}]+\}\}/.test(p)) issues.push('채워지지 않은 자리표시자가 남음');
  for (const line of RULE_LINES) {
    const fixed = line.replace(/\{\{[^{}]+\}\}.*/, '').trim();
    if (fixed && !p.includes(fixed)) issues.push(`템플릿 문장 누락·변경: "${fixed.slice(0, 40)}…"`);
  }
  for (const plan of plans) {
    if (!p.includes(`${plan.no}번 문제`)) issues.push(`${plan.no}번 문제 블록 없음`);
    if (!p.includes(String(plan.final_answer))) issues.push(`${plan.no}번 최종 답(${plan.final_answer}) 없음`);
    // P5 형식의 "기대 답: 값" 줄로 확인한다(값만 찾으면 다른 단계의 허용 답에 같은 값이 있을 때 놓친다).
    for (const s of plan.steps) if (!p.includes(`기대 답: ${s.expected}`)) issues.push(`${plan.no}번 ${s.id}단계 기대 답(${s.expected}) 없음·바뀜`);
  }
  const policy = FINAL_POLICY_TEXT[intentConfig.intent.final_answer_policy] || FINAL_POLICY_TEXT.never;
  if (!p.includes(policy)) issues.push('최종 답 공개 정책 문장이 다름');
  if (questions) {
    if (questions.length > STUDIO_LIMITS.maxQuestions) issues.push(`추천 질문 ${questions.length}개 > 스튜디오 최대 ${STUDIO_LIMITS.maxQuestions}개(H-6)`);
    const long = questions.filter((q) => q.length > STUDIO_LIMITS.questionChars);
    if (long.length) issues.push(`추천 질문 ${STUDIO_LIMITS.questionChars}자 초과 ${long.length}개(H-6)`);
  }
  const warnings = [];
  if (p.length > charLimit) warnings.push(`길이 ${p.length.toLocaleString()}자 > 기준 ${charLimit.toLocaleString()}자 — 문제를 나눠 튜터 2개로 만드세요(H-6)`);
  if (plans.length > STUDIO_LIMITS.maxProblemsPerTutor) warnings.push(`튜터 하나에 ${plans.length}문제 — 튜터당 ${STUDIO_LIMITS.maxProblemsPerTutor}문제 이하 권장(H-6)`);
  return { ok: issues.length === 0, issues, warnings, char_count: p.length };
}

module.exports = {
  assembleBundle,
  buildSystemPrompt,
  renderProblemBlock,
  restoreSourceLines,
  extractSystemPrompt,
  validateStepPlan,
  validateBundle,
  summaryTable,
  remainingLine,
  RULE_LINES,
};
