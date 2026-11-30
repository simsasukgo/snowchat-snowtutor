// 같은 값 판정 — 송은지 agent/v4_compare.js 의 same() 과 같은 규칙(12/1 동기화).
// - 숫자: 분수·소수·퍼센트를 값으로 보고 허용 오차 1% (0.168 = 1/6)
// - 순서·목록: 숫자를 나온 순서대로 비교
// - 정점별 값(예: "A 0, B 3" / "A(0) → C(2)"): 나열 순서와 상관없이 정점별로 비교하고, 확정 순서(글자 순서)도 확인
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

/** 기준 답 ref에 정점별 값이 2개 이상 있으면 정점별 비교 + 확정 순서 확인. 해당 없으면 null */
function sameByLabels(a, ref) {
  const lb = labels(ref);
  const keys = Object.keys(lb);
  if (keys.length < 2) return null;
  const la = labels(a);
  return Object.keys(la).length === keys.length && keys.every((k) => la[k] === lb[k]) && letters(a).includes([...new Set(letters(ref))].join(''));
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

module.exports = { nums, labels, letters, same, isSequence, TOLERANCE };
