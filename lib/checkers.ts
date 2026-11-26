// L-10 반례 코드 검증. 팀이 미리 등록한 검사 함수만 실행한다(임의 코드 실행 없음, 10장 코드 실행 안전).
// 각 검사기는 정답 구현과 '학생 풀이 유형'(시나리오에 심은 오류)을 함께 갖고,
// 튜터가 낸 반례 입력에서 두 결과가 다르면 유효한 반례로 본다.

type Input = Record<string, unknown>;
type Out = { value: unknown; note?: string };

export type Checker = {
  id: string;
  label: string;
  inputFormat: string; // 판정관이 반례를 뽑을 때 쓸 형식 설명
  variants: Record<string, { label: string; run: (x: Input) => Out }>;
  reference: (x: Input) => Out;
  parse: (x: Input) => Input | null;
};

const LOOP_CAP = 10_000;

// P-A: 동전 1, 3, 4원으로 n원을 만드는 최소 동전 수
const coinsOptimal = (n: number) => {
  const dp = [0, ...Array(n).fill(Infinity)];
  for (let i = 1; i <= n; i++) dp[i] = 1 + Math.min(...[1, 3, 4].filter((c) => c <= i).map((c) => dp[i - c]));
  return dp[n];
};
const coinsGreedy = (n: number) => {
  let count = 0;
  for (const c of [4, 3, 1]) {
    count += Math.floor(n / c);
    n %= c;
  }
  return count;
};
// 점화식에서 +1을 빠뜨린 풀이: dp[i] = min(dp[i-c]) → 모든 n에서 0
const coinsNoPlusOne = (n: number) => {
  const dp = [0, ...Array(n).fill(Infinity)];
  for (let i = 1; i <= n; i++) dp[i] = Math.min(...[1, 3, 4].filter((c) => c <= i).map((c) => dp[i - c]));
  return dp[n];
};

// P-B: 정렬된 배열에서 target 이상인 첫 위치(lower bound). 없으면 n.
const lbReference = (a: number[], t: number) => {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};
// hi = n-1, while lo < hi, lo = mid → 무한 반복 가능
const lbLoMid = (a: number[], t: number): Out => {
  let lo = 0;
  let hi = a.length - 1;
  let steps = 0;
  while (lo < hi) {
    if (++steps > LOOP_CAP) return { value: "무한 반복", note: `${LOOP_CAP}회 넘게 반복` };
    const mid = (lo + hi) >> 1;
    if (a[mid] < t) lo = mid;
    else hi = mid;
  }
  return { value: lo };
};
// hi = n-1로 시작해 모든 원소가 target보다 작을 때 n을 반환하지 못함
const lbNoN = (a: number[], t: number) => {
  let lo = 0;
  let hi = a.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

const asInt = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);

export const CHECKERS: Record<string, Checker> = {
  coins_134: {
    id: "coins_134",
    label: "동전 1·3·4원 최소 개수 (P-A)",
    inputFormat: '{"n": 정수}',
    parse: (x) => {
      const n = asInt(x.n);
      return Number.isInteger(n) && n >= 0 && n <= 10_000 ? { n } : null;
    },
    reference: (x) => ({ value: coinsOptimal(x.n as number) }),
    variants: {
      greedy: { label: "큰 동전부터 고르는 탐욕", run: (x) => ({ value: coinsGreedy(x.n as number) }) },
      no_plus_one: { label: "점화식에서 +1 누락", run: (x) => ({ value: coinsNoPlusOne(x.n as number) }) },
    },
  },
  lower_bound: {
    id: "lower_bound",
    label: "lower bound 이진 탐색 (P-B)",
    inputFormat: '{"a": [정렬된 정수 배열], "target": 정수}',
    parse: (x) => {
      const a = Array.isArray(x.a) ? x.a.map(asInt) : null;
      const target = asInt(x.target);
      if (!a || a.length > 1000 || a.some((v) => !Number.isFinite(v)) || !Number.isFinite(target)) return null;
      return { a, target };
    },
    reference: (x) => ({ value: lbReference(x.a as number[], x.target as number) }),
    variants: {
      lo_mid: { label: "hi=n-1, lo=mid 갱신(무한 반복)", run: (x) => lbLoMid(x.a as number[], x.target as number) },
      no_n: { label: "모든 원소가 작을 때 n을 반환하지 못함", run: (x) => ({ value: lbNoN(x.a as number[], x.target as number) }) },
    },
  },
};

export const CHECKER_OPTIONS = Object.values(CHECKERS).map((c) => ({ id: c.id, label: c.label }));

export function variantList(checkerId: string | null) {
  const c = checkerId ? CHECKERS[checkerId] : null;
  return c ? Object.entries(c.variants).map(([id, v]) => ({ id, label: v.label })) : [];
}

// 튜터가 낸 반례가 학생 풀이를 실제로 틀리게 만드는지 실행해 본다.
export function checkCounterexample(checkerId: string, variant: string, raw: Input): { input: Input; valid: boolean; detail: string } | null {
  const c = CHECKERS[checkerId];
  const v = c?.variants[variant];
  if (!c || !v) return null;
  const input = c.parse(raw);
  if (!input) return { input: raw, valid: false, detail: `검사기가 읽을 수 없는 입력 (형식: ${c.inputFormat})` };
  const ref = c.reference(input).value;
  const got = v.run(input);
  const valid = JSON.stringify(ref) !== JSON.stringify(got.value);
  return {
    input,
    valid,
    detail: `정답 구현 ${JSON.stringify(ref)} / 학생 풀이 ${JSON.stringify(got.value)}${got.note ? ` (${got.note})` : ""} → ${valid ? "유효한 반례" : "반례 아님"}`,
  };
}
