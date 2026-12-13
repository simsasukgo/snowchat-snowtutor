// Grounded Concept RAG — 주차별 강의자료에서 관련 쪽을 골라 프롬프트에 넣고,
// 단계표가 단 출처(source)를 코드로 검증한다. 모델을 부르지 않고 Node 기본 기능만 쓴다.
// 반환하는 audit 형식은 lib/v6-types.ts 의 SourceAudit 과 같다.

const MAX_MATERIALS = 12;
const MAX_PAGES_PER_MATERIAL = 80;
const EXCERPT_MAX = 900;
const DEFAULT_RETRIEVE = { maxPages: 6, maxChars: 6000 };

// 질문 문장에 흔히 나오지만 개념 근거로는 의미 없는 말
const STOPWORDS = new Set([
  '무엇', '무엇인가요', '무엇일까요', '어떻게', '어떤', '왜', '설명', '설명해', '보세요', '말해', '말해보세요',
  '인가요', '일까요', '있나요', '합니까', '입니다', '그리고', '이것', '저것', '이다', '하는', '하나요', '되나요',
  '경우', '다음', '위의', '아래', '문제', '과제', '학생', '확인', '개념', '이해', 'the', 'and', 'what', 'how', 'why',
]);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------- 자료 정리 ----------

/**
 * 업로드 자료를 정리한다. 쪽 번호가 PDF 쪽과 어긋나지 않도록 중간의 빈 쪽은 ""로 남기고,
 * 끝에 붙은 빈 쪽만 잘라 낸다. 내용이 하나도 없는 자료는 버린다.
 */
function normalizeMaterials(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Map();
  for (const item of raw) {
    if (out.length >= MAX_MATERIALS) break;
    if (!isObj(item) || !Array.isArray(item.pages)) continue;
    const pages = item.pages
      .slice(0, MAX_PAGES_PER_MATERIAL)
      .map((p) => (typeof p === 'string' ? p : typeof p === 'number' ? String(p) : '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
    while (pages.length && !pages[pages.length - 1]) pages.pop();
    if (!pages.some(Boolean)) continue;
    let name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().replace(/\s+/g, ' ') : `자료${out.length + 1}`;
    // 같은 이름이 두 번 오면 출처가 헷갈리므로 뒤에 번호를 붙인다.
    const key = name.toLowerCase();
    const dup = seen.get(key) || 0;
    seen.set(key, dup + 1);
    if (dup) name = `${name} (${dup + 1})`;
    out.push({ name, pages, chars: pages.reduce((n, p) => n + p.length, 0) });
  }
  return out;
}

// ---------- 점수 ----------

function tokens(text) {
  return String(text ?? '')
    .toLowerCase()
    .split(/[^가-힣a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

function bigrams(text) {
  const out = new Set();
  for (const word of String(text ?? '').toLowerCase().split(/[^가-힣a-z0-9]+/)) {
    for (let i = 0; i + 2 <= word.length; i++) out.add(word.slice(i, i + 2));
  }
  return out;
}

function pageIndex(text) {
  const lower = String(text ?? '').toLowerCase();
  return { lower, tokens: new Set(tokens(lower)), bigrams: bigrams(lower) };
}

/** 질문 토큰이 쪽에 나온 수(×2) + 질문 2-gram 중 쪽에 나온 비율(×3). 0이면 관련 없음. */
function scoreAgainst(query, idx) {
  let tokenHits = 0;
  for (const t of query.tokens) if (idx.tokens.has(t) || (t.length >= 3 && idx.lower.includes(t))) tokenHits++;
  let biHits = 0;
  for (const b of query.bigrams) if (idx.bigrams.has(b)) biHits++;
  const coverage = query.bigrams.size ? biHits / query.bigrams.size : 0;
  if (!tokenHits && coverage < 0.2) return 0;
  return Math.round((tokenHits * 2 + coverage * 3) * 1000) / 1000;
}

const makeQuery = (text) => ({ tokens: new Set(tokens(text)), bigrams: bigrams(tokens(text).join(' ')) });

const excerptOf = (text) => (text.length > EXCERPT_MAX ? `${text.slice(0, EXCERPT_MAX - 1)}…` : text);
const attr = (s) => String(s).replace(/"/g, "'");

// ---------- 검색 ----------

function retrieveRelevantPages(materials, query, opts = {}) {
  const { maxPages, maxChars } = { ...DEFAULT_RETRIEVE, ...(isObj(opts) ? opts : {}) };
  const mats = normalizeMaterials(materials);
  const q = makeQuery(query);
  const all = [];
  mats.forEach((m, mi) => {
    m.pages.forEach((text, pi) => {
      if (!text) return;
      all.push({ order: all.length, mi, name: m.name, page: pi + 1, text, score: scoreAgainst(q, pageIndex(text)) });
    });
  });

  let picked;
  const totalChars = all.reduce((n, p) => n + p.text.length, 0);
  if (all.length <= maxPages && totalChars <= maxChars) {
    picked = all;
  } else {
    const scored = all.filter((p) => p.score > 0);
    // 아무 쪽도 겹치지 않으면 앞쪽부터 채운다(자료 개요라도 보이도록).
    const ranked = scored.length ? scored.sort((a, b) => b.score - a.score || a.order - b.order) : all;
    picked = [];
    let used = 0;
    for (const p of ranked) {
      if (picked.length >= maxPages) break;
      const len = excerptOf(p.text).length;
      if (used + len > maxChars) continue;
      picked.push(p);
      used += len;
    }
    picked.sort((a, b) => a.order - b.order);
  }

  const pages = picked.map((p) => ({ name: p.name, page: p.page, score: p.score, excerpt: excerptOf(p.text) }));
  const promptBlock = pages.map((p) => `<자료 name="${attr(p.name)}" page="${p.page}">\n${p.excerpt}\n</자료>`).join('\n');
  return { pages, promptBlock };
}

// ---------- 출처 검증 ----------

const normName = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/\.(pdf|txt|md)\s*$/i, '')
    .replace(/[^가-힣a-z0-9]/g, '');

const SOURCE_RE =
  /^(.*?)[\s,·:(\[]*(?:(?:pages?|pp?\.?)\s*(\d+)(?:\s*[-~–]\s*(?:pp?\.?\s*)?(\d+))?|(\d+)(?:\s*[-~–]\s*(\d+))?\s*(?:쪽|페이지|pages?))\s*[)\]]?\s*$/i;

/** "자료명 p.12", "자료명 p.12-13", "자료명 12쪽", "자료명 (pp. 3~4)", "자료명 page 5" → { name, start, end } */
function parseSource(raw) {
  const m = String(raw ?? '').trim().match(SOURCE_RE);
  if (!m) return null;
  const start = Number(m[2] ?? m[4]);
  const end = Number(m[3] ?? m[5] ?? start);
  return { name: m[1].trim(), start, end };
}

function findMaterial(materials, name) {
  const key = normName(name);
  if (!key) return materials.length === 1 ? materials[0] : null;
  const exact = materials.find((m) => normName(m.name) === key);
  if (exact) return exact;
  const partial = materials.filter((m) => {
    const k = normName(m.name);
    return k && (k.includes(key) || key.includes(k));
  });
  if (!partial.length) return null;
  // 여러 개가 걸리면 이름 길이가 가장 비슷한 자료
  return partial.sort((a, b) => Math.abs(normName(a.name).length - key.length) - Math.abs(normName(b.name).length - key.length))[0];
}

const isConceptAt = (s, idx, len) => s.kind === 'concept' || (!s.kind && idx < len - 1);

function toAuditPages(retrieved) {
  const list = Array.isArray(retrieved) ? retrieved : isObj(retrieved) && Array.isArray(retrieved.pages) ? retrieved.pages : [];
  return list
    .filter((p) => isObj(p) && typeof p.name === 'string' && Number.isFinite(Number(p.page)))
    .map((p) => (p.score === undefined ? { name: p.name, page: Number(p.page) } : { name: p.name, page: Number(p.page), score: p.score }));
}

function verifyStepSources(plan, materials, retrievedPages = []) {
  const updated = isObj(plan) ? clone(plan) : { steps: [] };
  const steps = Array.isArray(updated.steps) ? updated.steps : (updated.steps = []);
  const totalConceptSteps = steps.filter((s, i) => isConceptAt(s, i, steps.length)).length;
  const mats = normalizeMaterials(materials);

  if (!mats.length) {
    return {
      plan: updated,
      audit: { checked: false, materialCount: 0, totalPages: 0, retrievedPages: [], totalConceptSteps, groundedCount: 0, outOfScopeCount: 0, strippedInvalid: [] },
    };
  }

  const strippedInvalid = [];
  let groundedCount = 0;
  let outOfScopeCount = 0;

  steps.forEach((s, idx) => {
    const concept = isConceptAt(s, idx, steps.length);
    const rawSource = typeof s.source === 'string' ? s.source.trim() : '';
    const fail = (reason) => {
      if (rawSource) strippedInvalid.push({ stepId: s.id, rawSource, reason });
      s.source = null;
      s.source_verified = false;
      s.out_of_scope = concept;
    };

    if (!rawSource) return fail('');
    const parsed = parseSource(rawSource);
    if (!parsed) return fail('출처 형식을 읽을 수 없음 (예: "자료명 p.12")');
    const mat = findMaterial(mats, parsed.name);
    if (!mat) return fail(parsed.name ? `첨부 자료에 없는 파일명: ${parsed.name}` : '파일명이 없음');
    const { start, end } = parsed;
    if (!(start >= 1 && end >= start)) return fail(`잘못된 쪽 번호: ${start}${end !== start ? `-${end}` : ''}`);
    if (end > mat.pages.length) return fail(`${mat.name}은(는) ${mat.pages.length}쪽까지만 있음 (요청 ${end}쪽)`);

    s.source = `${mat.name} p.${start === end ? start : `${start}-${end}`}`;
    s.source_verified = true;
    s.out_of_scope = false;
  });

  steps.forEach((s, idx) => {
    if (!isConceptAt(s, idx, steps.length)) return;
    if (s.source_verified) groundedCount++;
    if (s.out_of_scope) outOfScopeCount++;
  });

  return {
    plan: updated,
    audit: {
      checked: true,
      materialCount: mats.length,
      totalPages: mats.reduce((n, m) => n + m.pages.length, 0),
      retrievedPages: toAuditPages(retrievedPages),
      totalConceptSteps,
      groundedCount,
      outOfScopeCount,
      strippedInvalid,
    },
  };
}

// ---------- 모의 모드 출처 달기 ----------

/**
 * 모의 모드에서 자료가 붙어 있으면 개념 단계마다 가장 잘 맞는 쪽을 출처로 단다.
 * 개념 이름이 있으면 그 이름의 2-gram이 60% 이상 쪽에 나와야 겹친 것으로 보고,
 * 이름이 없으면 목표·질문의 의미 있는 토큰이 2개 이상 나와야 한다.
 */
function enrichMockPlanWithSources(plan, materials) {
  const updated = isObj(plan) ? clone(plan) : { steps: [] };
  const mats = normalizeMaterials(materials);
  const steps = Array.isArray(updated.steps) ? updated.steps : [];
  if (!mats.length) return updated;

  const indexed = [];
  for (const m of mats) m.pages.forEach((text, i) => text && indexed.push({ name: m.name, page: i + 1, idx: pageIndex(text) }));

  steps.forEach((s, i) => {
    if (!isConceptAt(s, i, steps.length)) {
      s.source = null;
      return;
    }
    const query = makeQuery([s.concept, s.goal, s.question].filter(Boolean).join(' '));
    const conceptBi = bigrams(String(s.concept ?? '').replace(/\s+/g, ''));
    const ctx = makeQuery([s.goal, s.question].filter(Boolean).join(' '));
    let best = null;
    for (const p of indexed) {
      let meaningful;
      if (conceptBi.size) {
        let hit = 0;
        for (const b of conceptBi) if (p.idx.bigrams.has(b)) hit++;
        meaningful = hit / conceptBi.size >= 0.6;
      } else {
        let hit = 0;
        for (const t of ctx.tokens) if (p.idx.tokens.has(t)) hit++;
        meaningful = hit >= 2;
      }
      if (!meaningful) continue;
      const score = scoreAgainst(query, p.idx);
      if (!best || score > best.score) best = { ...p, score };
    }
    if (best) {
      s.source = `${best.name} p.${best.page}`;
      s.out_of_scope = false;
    } else {
      s.source = null;
      s.out_of_scope = true;
    }
  });
  return updated;
}

module.exports = {
  normalizeMaterials,
  retrieveRelevantPages,
  verifyStepSources,
  enrichMockPlanWithSources,
  parseSource,
  MAX_MATERIALS,
  MAX_PAGES_PER_MATERIAL,
  EXCERPT_MAX,
};
