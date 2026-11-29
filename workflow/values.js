// 같은 값 판정 — 송은지 agent/v4_compare.js 의 규칙과 같게 맞춘다(분수·소수·퍼센트, 순서 목록).
// 통합 테스트에서 "틀린 답이 확인 없이 튜터에 들어갔는지", P6가 기대 답을 바꿨는지 확인할 때 쓴다.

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

/** 순서·목록 답인지(→, ->, 쉼표로 이어진 값 여러 개) */
function isSequence(s) {
  return /→|->|>|,/.test(String(s ?? '')) && nums(s).length > 1;
}

/**
 * a와 b가 같은 값인지. kind: 'value' | 'sequence' | undefined(자동)
 * "1/6 (약 16.7%)" 처럼 괄호 속 근사값은 첫 값만 본다.
 */
function same(a, b, kind) {
  const strip = (x) => String(x ?? '').replace(/\([^)]*\)/g, ' ');
  const x = nums(strip(a));
  const y = nums(strip(b));
  if (!x.length || !y.length) return String(a ?? '').trim() !== '' && String(a).trim() === String(b ?? '').trim();
  const k = kind || (isSequence(strip(a)) || isSequence(strip(b)) ? 'sequence' : 'value');
  if (k === 'sequence') return x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) < 1e-9);
  return Math.abs(x[0] - y[0]) <= Math.max(Math.abs(y[0]) * 0.005, 1e-9);
}

module.exports = { nums, same, isSequence };
