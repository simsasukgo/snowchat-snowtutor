// P4 자동 품질 검증·자가 복구 게이트. P4 단계표를 코드로 검사해 위반을 찾고,
// 위반이 있으면 P4 재시도 프롬프트(intent.quality_feedback)에 넣을 수정 지시를 만든다.
// 반환 형식은 lib/v6-types.ts 의 QualityCheckItem · QualityViolation · QualityReport 와 같다.
const { same, mainAnswer, labels, vertexOrder } = require('./values');

const LABELS = {
  final_answer: '이중 검산 일치',
  no_answer_leak: '답 노출 0건',
  no_uncomputed_accept: '미계산 식 차단',
  no_foundation_dup: '기초 질문 중복 차단',
  source_match: '슬라이드 근거',
};
const RULES = Object.keys(LABELS);

const str = (v) => String(v ?? '').trim();
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const q = (v) => `"${str(v)}"`;

// ---------- 답 노출 ----------

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 숫자가 들어 있고 2자 이상인 값만 노출 검사 대상으로 본다(한 글자 숫자는 문장에 흔해서 오탐). */
const leakable = (v) => /\d/.test(v) && v.length >= 2;

/** text에 value가 그대로 있는지. 숫자로 시작·끝나는 값은 앞뒤가 다른 숫자에 붙어 있으면 다른 값으로 본다("10"과 "100"). */
function containsValue(text, value) {
  const t = str(text);
  const v = str(value);
  if (!t || !v) return false;
  const head = /^\d/.test(v) ? '(?<![\\d.])' : '';
  const tail = /\d$/.test(v) ? '(?![\\d]|\\.\\d)' : '';
  return new RegExp(`${head}${escapeRe(v)}${tail}`).test(t);
}

// ---------- 미계산 식 ----------

/** 변수·첨자·함수가 들어간 대수식/점화식/함수식(예: "2n + 1", "dp[i-1] + 1", "f(x)"). 이런 답은 식이 곧 답이다. */
function isSymbolic(v) {
  const t = str(v);
  if (/\d\s*[x×]\s*\d/.test(t)) return false; // "2 x 3"은 곱셈
  return /(?<![A-Za-z가-힣])[a-z](?![A-Za-z가-힣])|dp\s*\[|[A-Za-z]\s*\(\s*[a-z0-9]|[a-z]\s*\^|√|\blog\b|\bsin\b|\bcos\b|[∑Σ]/.test(t);
}

/**
 * 계산하지 않은 식이면 그 이유를 돌려준다. 정상 값이면 "".
 * 통과: "-5", "5/6", "3/6", "[3, 1, 4]", "16 → 56 → 23", "3, 6, 9", "2~3"
 * 차단: "3/6 + 2/6", "2 × 3", "2*3", "5-1", "1+2", "6 ÷ 2", "2^3", "0.01 * 0.99 = 0.0099", "1/2/3"
 */
function uncomputedReason(value) {
  const t = str(value).replace(/\\times/g, '×').replace(/\\div/g, '÷').replace(/\\cdot/g, '·');
  if (!/\d/.test(t)) return '';
  const eq = t.indexOf('=');
  if (eq > 0 && /\d/.test(t.slice(0, eq)) && /\d/.test(t.slice(eq + 1))) return '식과 값을 "="로 함께 적음';
  if (/\d\s*[+×*÷^·]\s*[-−(]?\s*\d/.test(t) || /\d\s*x\s*\d/.test(t)) return '두 항을 연산자로 이은 계산 전 식';
  if (/\d\s*[-−]\s*\(?\d/.test(t) && !/^\s*[-−]?\s*\d+(?:\.\d+)?\s*$/.test(t)) return '두 항을 빼기로 이은 계산 전 식';
  if (/\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?\s*\/\s*\d/.test(t)) return '나눗셈을 이어 쓴 계산 전 식';
  if (/\d\.\d+\s*\/\s*\d|\d\s*\/\s*\d+\.\d/.test(t)) return '소수 나눗셈을 계산하지 않음';
  return '';
}

// ---------- 출처 ----------

const SOURCE_RE =
  /^(.*?)[\s,·:(\[]*(?:(?:pages?|pp?\.?)\s*(\d+)(?:\s*[-~–]\s*(?:pp?\.?\s*)?(\d+))?|(\d+)(?:\s*[-~–]\s*(\d+))?\s*(?:쪽|페이지|pages?))\s*[)\]]?\s*$/i;

function parseSource(raw) {
  const m = str(raw).match(SOURCE_RE);
  if (!m) return null;
  const start = Number(m[2] ?? m[4]);
  return { name: m[1].trim(), start, end: Number(m[3] ?? m[5] ?? start) };
}

const normName = (s) =>
  str(s)
    .toLowerCase()
    .replace(/\.(pdf|txt|md)\s*$/i, '')
    .replace(/[^가-힣a-z0-9]/g, '');

function findMaterial(materials, name) {
  const key = normName(name);
  if (!key) return materials.length === 1 ? materials[0] : null;
  return (
    materials.find((m) => normName(m.name) === key) ||
    materials.find((m) => {
      const k = normName(m.name);
      return k && (k.includes(key) || key.includes(k));
    }) ||
    null
  );
}

const validMaterials = (raw) =>
  (Array.isArray(raw) ? raw : []).filter((m) => isObj(m) && Array.isArray(m.pages) && m.pages.length > 0).map((m) => ({ name: str(m.name), pages: m.pages }));

// ---------- 평가 ----------

/**
 * 흔한 오답과 정답 비교용 same(). "마이너스 5"는 -5로 읽고,
 * 변수·첨자가 든 식("dp[n] = dp[n-1]")은 same()이 첫 숫자만 보므로 공백을 뺀 문자열로 비교한다.
 */
function sameAnswer(a, b) {
  const minus = (v) => str(v).replace(/마이너스\s*/g, '-');
  if (isSymbolic(a) || isSymbolic(b)) return minus(a).replace(/\s+/g, '') === minus(b).replace(/\s+/g, '');
  // 정점별 값 답: same()은 한쪽에 확정 순서가 없으면 같다고 보지만, "순서를 빠뜨린 오답"은 다른 답이다.
  const keys = [...new Set([...Object.keys(labels(a)), ...Object.keys(labels(b))])];
  if (keys.length >= 2 && vertexOrder(a, keys) !== vertexOrder(b, keys)) return false;
  return same(minus(a), minus(b));
}

const normQuestion = (s) => str(s).toLowerCase().replace(/[\s.,!?？。·:;'"“”‘’()[\]{}~-]/g, '');

function evaluatePlanQuality(plan, opts = {}) {
  const { check, materials = [] } = isObj(opts) ? opts : {};
  const steps = Array.isArray(plan?.steps) ? plan.steps : [];
  const finalAnswer = str(plan?.final_answer);
  const finalMain = str(mainAnswer(finalAnswer));
  const last = steps[steps.length - 1];
  const violations = [];
  const add = (rule, detail, stepId, fatal) => violations.push({ rule, ...(stepId != null ? { stepId } : {}), detail, ...(fatal ? { fatal: true } : {}) });
  const sid = (s, i) => (Number.isFinite(Number(s?.id)) ? Number(s.id) : i + 1);

  // (1) 이중 검산 일치
  const checked = str(check?.final_answer);
  if (!steps.length) add('final_answer', '단계표가 비어 있음', undefined, true);
  else if (checked) {
    if (!same(finalAnswer, checked)) add('final_answer', `단계표 최종 답 ${q(finalAnswer)}이(가) 검산 답 ${q(checked)}과(와) 다름`, undefined, true);
    if (!same(last.expected, checked)) add('final_answer', `마지막 단계 기대 답 ${q(last.expected)}이(가) 검산 답 ${q(checked)}과(와) 다름`, sid(last, steps.length - 1), true);
  } else if (!same(last.expected, finalAnswer)) {
    add('final_answer', `마지막 단계 기대 답 ${q(last.expected)}이(가) 최종 답 ${q(finalAnswer)}과(와) 다름`, sid(last, steps.length - 1));
  }

  steps.forEach((s, i) => {
    const id = sid(s, i);
    const isLast = i === steps.length - 1;
    const expected = str(s.expected);
    const accept = (Array.isArray(s.accept) ? s.accept : []).map(str).filter(Boolean);
    const cms = Array.isArray(s.common_mistakes) ? s.common_mistakes.filter(isObj) : [];
    const f = isObj(s.foundation) ? s.foundation : null;

    // (2) 답 노출
    const places = [
      ['질문', s.question],
      ['힌트3', Array.isArray(s.hints) ? s.hints[2] : ''],
      ...cms.map((m, k) => [`흔한 오답 ${k + 1}의 진단 힌트`, m.hint]),
      ['기초 질문', f?.question],
    ];
    if (leakable(expected)) {
      for (const [where, text] of places) if (containsValue(text, expected)) add('no_answer_leak', `${where}에 이 단계 기대 답 ${q(expected)}이(가) 그대로 나옴`, id);
    }
    if (!isLast && leakable(finalMain)) {
      for (const [where, text] of [places[0], places[1], places[places.length - 1]]) {
        if (containsValue(text, finalMain)) add('no_answer_leak', `${where}에 최종 답 ${q(finalMain)}이(가) 그대로 나옴`, id);
      }
    }
    cms.forEach((m) => {
      const wrong = str(m.wrong);
      if (!wrong) return;
      // 계산 전 식("0.0099+0.0495")은 첫 숫자만 비교돼 오탐이 나므로 빼고 비교한다(식 자체는 규칙 3이 잡는다).
      const answers = [expected, ...accept].filter((v) => v && !uncomputedReason(v));
      if (answers.some((v) => sameAnswer(wrong, v))) add('no_answer_leak', `흔한 오답 ${q(wrong)}이(가) 기대 답·허용 답과 같음`, id);
      else if (finalAnswer && sameAnswer(wrong, finalAnswer)) add('no_answer_leak', `흔한 오답 ${q(wrong)}이(가) 최종 답과 같음`, id);
    });

    // (3) 미계산 식 — 최종 답이나 이 단계 기대 답이 식이면 식 자체가 답이므로 건너뛴다.
    if (!isSymbolic(finalAnswer) && !isSymbolic(expected)) {
      const fields = [
        ['기대 답', expected],
        ...accept.map((v) => ['허용 답', v]),
        ...(f ? [['기초 질문 기대 답', f.expected], ...(Array.isArray(f.accept) ? f.accept : []).map((v) => ['기초 질문 허용 답', v])] : []),
      ];
      for (const [where, v] of fields) {
        if (!str(v) || isSymbolic(v)) continue;
        const why = uncomputedReason(v);
        if (why) add('no_uncomputed_accept', `${where} ${q(v)}: ${why}`, id);
      }
    }

    // (4) 기초 질문 중복
    if (f) {
      const fe = str(f.expected);
      if (!fe) add('no_foundation_dup', '기초 질문의 기대 답이 비어 있음', id);
      else if (same(fe, expected)) add('no_foundation_dup', `기초 질문 기대 답 ${q(fe)}이(가) 원래 단계 기대 답과 같음`, id);
      else if (finalAnswer && same(fe, finalAnswer)) add('no_foundation_dup', `기초 질문 기대 답 ${q(fe)}이(가) 최종 답과 같음`, id);
      if (str(f.question) && normQuestion(f.question) === normQuestion(s.question)) add('no_foundation_dup', '기초 질문이 원래 질문과 같음', id);
    }
  });

  // (5) 슬라이드 근거
  const mats = validMaterials(materials);
  if (mats.length) {
    steps.forEach((s, i) => {
      const raw = str(s.source);
      if (!raw) return;
      const id = sid(s, i);
      const p = parseSource(raw);
      if (!p) return add('source_match', `출처 ${q(raw)}의 형식을 읽을 수 없음 (예: "자료명 p.12")`, id);
      const mat = findMaterial(mats, p.name);
      if (!mat) return add('source_match', `출처 ${q(raw)}의 자료가 첨부 자료에 없음`, id);
      if (!(p.start >= 1 && p.end >= p.start && p.end <= mat.pages.length)) {
        add('source_match', `출처 ${q(raw)}의 쪽이 ${mat.name}의 범위(1~${mat.pages.length}쪽)를 벗어남`, id);
      }
    });
  }

  const checks = RULES.map((key) => {
    if (key === 'source_match' && !mats.length) return { key, label: LABELS[key], passed: true, skipped: true, issues: [] };
    const mine = violations.filter((v) => v.rule === key);
    return { key, label: LABELS[key], passed: mine.length === 0, issues: mine.map((v) => (v.stepId != null ? `${v.stepId}단계: ${v.detail}` : v.detail)) };
  });

  return { passed: violations.length === 0, hasFatal: violations.some((v) => v.fatal), checks, violations };
}

// ---------- 재시도 지시 ----------

const FIX = {
  final_answer: '최종 답과 마지막 단계 기대 답을 검산 답과 같게 고치세요.',
  no_answer_leak: '질문·힌트3·진단 힌트·기초 질문에서 답을 빼고 학생이 스스로 구하게 하세요.',
  no_uncomputed_accept: '기대 답·허용 답에는 계산을 끝낸 값 하나만 적으세요.',
  no_foundation_dup: '기초 질문은 원래 질문보다 쉬운 다른 개념을 묻고, 기대 답도 원래 답과 다르게 하세요.',
  source_match: '출처는 첨부 자료에 있는 "자료명 p.쪽"만 쓰고, 맞는 쪽이 없으면 비워 두세요.',
};

function formatRepairFeedback(violations) {
  const list = (Array.isArray(violations) ? violations : []).filter((v) => isObj(v) && LABELS[v.rule]);
  if (!list.length) return '';
  const lines = list.map((v) => `- [${v.stepId != null ? `${v.stepId}단계 · ` : ''}${LABELS[v.rule]}]${v.fatal ? ' (필수)' : ''} ${v.detail}`);
  const rules = [...new Set(list.map((v) => v.rule))];
  return [
    '이전 단계표가 품질 검사를 통과하지 못했습니다. 아래 항목만 고치고 나머지 단계는 그대로 두세요.',
    ...lines,
    '수정 방법:',
    ...rules.map((r) => `- ${FIX[r]}`),
  ].join('\n');
}

// ---------- 보고서 ----------

function buildQualityReport(evalResult, { attempts = 1, needsConfirm = false } = {}) {
  const checks = Array.isArray(evalResult?.checks) ? evalResult.checks : [];
  const violations = Array.isArray(evalResult?.violations) ? evalResult.violations : [];
  const passed = !!evalResult?.passed;
  const count = (rule) => violations.filter((v) => v.rule === rule).length;
  const byKey = (key) => checks.find((c) => c.key === key);

  const parts = [
    byKey('final_answer')?.passed === false ? '최종 답 불일치' : '이중 검산 일치',
    `답 노출 ${count('no_answer_leak')}건`,
    `미계산 식 ${count('no_uncomputed_accept')}건`,
    `기초 중복 ${count('no_foundation_dup')}건`,
  ];
  const src = byKey('source_match');
  if (src && !src.skipped) parts.push(src.passed ? '슬라이드 근거 일치' : `슬라이드 근거 불일치 ${count('source_match')}건`);
  const failed = checks.filter((c) => !c.passed && !c.skipped).length;
  if (failed) parts.push(`실패 ${failed}개 항목`);
  const repaired = passed && attempts > 1;
  if (repaired) parts.push(`자동 복구 (${attempts}회 시도)`);
  if (needsConfirm) parts.push('교수 확인 필요');

  return { passed, attempts, repaired, needsConfirm, checks, violations, summary: parts.join(' · ') };
}

module.exports = { evaluatePlanQuality, formatRepairFeedback, buildQualityReport, uncomputedReason, isSymbolic, QUALITY_LABELS: LABELS };
