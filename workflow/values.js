// 같은 값 판정 — 송은지 agent/v4_compare.js 의 same() 과 같은 규칙(12/1 동기화).
// - 숫자: 분수·소수·퍼센트를 값으로 보고 허용 오차 1% (0.168 = 1/6)
// - 순서·목록: 숫자를 나온 순서대로 비교
// - 정점별 값(예: "A 0, B 3" / "A(0) → C(2)"): 나열 순서와 상관없이 정점별로 비교하고, 양쪽에 확정 순서가 있으면 같은지 확인
//   12/1 K-2 실제 실행에서 보완: "A0 B3 C2 D8 E10, 순서 ACBDE"의 확정 순서를 정점 나열 순서(ABCDE)로 읽어
//   맞는 답을 다르다고 판정하던 문제. v4_compare.js 의 same() 에도 같은 수정 필요(송은지).
// 통합 테스트에서 "틀린 답이 확인 없이 튜터에 들어갔는지", P6가 기대 답을 바꿨는지 확인할 때 쓴다.

const TOLERANCE = 0.01;

function nums(s) {
  const out = [];
  const re = /(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)|(-?\d+(?:\.\d+)?)\s*(%)?/g;
  const t = String(s ?? '')
    .replace(/\\frac\s*\{\s*(\d+)\s*\}\s*\{\s*(\d+)\s*\}/g, '$1/$2')
    .replace(/\\[()[\]]/g, ' ')
    .replace(/(\d),(\d{3})/g, '$1$2');
  let m;
  while ((m = re.exec(t))) out.push(m[1] !== undefined ? +m[1] / +m[2] : m[4] ? +m[3] / 100 : +m[3]);
  return out;
}

/** "B 3", "B(3)", "B: 3" 꼴의 (정점, 값) 쌍 */
function labels(s) {
  const m = {};
  for (const x of String(s ?? '').matchAll(/(?<![A-Za-z])([A-Z])[\s():=,]{0,3}(\d+(?:\.\d+)?)/g)) m[x[1]] = +x[2];
  return m;
}
const letters = (s) => (String(s ?? '').match(/(?<![A-Za-z])[A-Z](?![A-Za-z])/g) || []).join('');

/** 순서·목록 답인지(→, ->, >, 쉼표로 이어진 값 여러 개) */
function isSequence(s) {
  return /→|->|>|,/.test(String(s ?? '')) && nums(s).length > 1;
}

/**
 * 정점 확정 순서. 적힌 경우만 읽고, 없으면 null.
 * 1) "순서" 뒤: "순서 ACBDE" / "확정 순서 A, C, B, D, E"
 * 2) 붙여 쓴 대문자: "ACBDE"
 * 3) 화살표로 이은 정점: "A(0) → C(2) → B(3)"
 * 4) 정점을 알파벳 순서가 아니게 나열: "A 0, C 2, B 3" (알파벳 순 나열 "A0 B3 C2"는 표로 보고 순서 정보 없음)
 * keys를 주면 그 정점 글자만 본다.
 */
function vertexOrder(s, keys) {
  const t = String(s ?? '');
  const ok = (c) => !keys?.length || keys.includes(c);
  const glued = (u) => (u.match(/(?<![A-Za-z])[A-Z]{2,}(?![A-Za-z])/g) || []).find((w) => new Set(w).size === w.length && [...w].every(ok)) || null;
  const listed = (u) => [...new Set(letters(u))].filter(ok).join('');
  const i = t.lastIndexOf('순서');
  if (i >= 0) {
    const after = t.slice(i + 2);
    const o = glued(after) || listed(after);
    if (o.length >= 2) return o;
  }
  const g = glued(t);
  if (g) return g;
  const l = listed(t);
  if (l.length < 2) return null;
  if (/→|->|⇒/.test(t)) return l;
  return l === [...l].sort().join('') ? null : l;
}

/** 기준 답 ref에 정점별 값이 2개 이상 있으면 정점별 비교 + (양쪽에 있으면) 확정 순서 비교. 해당 없으면 null */
function sameByLabels(a, ref) {
  const lb = labels(ref);
  const keys = Object.keys(lb);
  if (keys.length < 2) return null;
  const la = labels(a);
  if (Object.keys(la).length !== keys.length || !keys.every((k) => la[k] === lb[k])) return false;
  const oa = vertexOrder(a, keys);
  const ob = vertexOrder(ref, keys);
  return !oa || !ob || oa === ob;
}

/**
 * a와 b가 같은 값인지. kind: 'value' | 'sequence' | undefined(자동)
 * "1/6 (약 16.7%)" 처럼 괄호 속 근사값은 첫 값만 본다.
 */
function same(a, b, kind) {
  const byLabels = sameByLabels(a, b) ?? sameByLabels(b, a);
  if (byLabels !== null) return byLabels;
  const strip = (x) => String(x ?? '').replace(/\([^)]*\)/g, ' ');
  const x = nums(strip(a));
  const y = nums(strip(b));
  if (!x.length || !y.length) return String(a ?? '').trim() !== '' && String(a).trim() === String(b ?? '').trim();
  const k = kind || (isSequence(strip(a)) || isSequence(strip(b)) ? 'sequence' : 'value');
  if (k === 'sequence') return x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) < 1e-9);
  return Math.abs(x[0] - y[0]) <= Math.max(Math.abs(y[0]) * TOLERANCE, 1e-9);
}

/**
 * 최종 답에서 끝의 덧붙인 괄호 설명만 뺀다: "1/6 (약 16.7%)" → "1/6", "3개 (3+3+4)" → "3개".
 * 값의 일부인 괄호는 그대로 둔다: "A(0) → … → E(10)", "(A, 0) → … → (E, 10)".
 */
function mainAnswer(s) {
  const t = String(s ?? '').trim();
  const m = t.match(/^(.*\S)\s+\([^()]*\)$/);
  return !m || /(→|->|⇒|,)\s*$/.test(m[1]) ? t : m[1];
}

module.exports = { nums, labels, letters, vertexOrder, mainAnswer, same, isSequence, TOLERANCE };
