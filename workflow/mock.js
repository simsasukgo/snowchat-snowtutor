// 모의 응답 — API 키 없이 워크플로우 흐름(분기·조립·수정)을 확인하기 위한 것이다. 모델 품질 측정이 아니다.
// 샘플 S-1~S-3(회의록 9장, 검산 완료)의 기준 단계표를 쓴다. 결과에는 항상 "모의" 표시가 붙는다.
const { same } = require('./values');
const { assembleBundle } = require('./assemble');

const SAMPLES = [
  {
    id: 'S-1',
    match: /유병률/,
    course: '확률과 통계',
    type: 'calculation',
    text: '어떤 질병의 유병률은 1%이다. 검사는 질병이 있으면 99% 확률로 양성, 없으면 95% 확률로 음성이다. 검사가 양성일 때 실제로 질병이 있을 확률은?',
    final_answer: '1/6 (약 16.7%)',
    steps: [
      { goal: '질병이 있으면서 양성일 확률', question: '질병이 있으면서 검사가 양성일 확률은 얼마일까요?', expected: '0.0099', accept: ['0.99%'], common_mistakes: [{ wrong: '0.99', diagnosis: '조건부 확률과 결합 확률 혼동', hint: '질병이 있을 확률은 얼마이고, 그 값을 어디에 곱해야 하나요?' }], hints: ['질병이 있을 확률은 얼마였나요?', '두 사건이 함께 일어날 확률은 어떻게 구할까요?', '유병률과 양성 확률을 어떻게 결합하면 될까요?'] },
      { goal: '질병이 없는데 양성일 확률', question: '질병이 없는데 검사가 양성일 확률은 얼마일까요?', expected: '0.0495', accept: ['4.95%'], common_mistakes: [{ wrong: '0.05', diagnosis: '질병이 없을 확률을 곱하지 않음', hint: '질병이 없을 확률은 얼마이고, 그 값을 어디에 곱해야 하나요?' }], hints: ['질병이 없을 확률은 얼마인가요?', '질병이 없을 때 양성이 나올 확률은 얼마인가요?', '두 확률을 함께 일어나는 경우로 결합해 보세요.'] },
      { goal: '양성이 나올 전체 확률', question: '검사가 양성으로 나올 전체 확률은 얼마일까요?', expected: '0.0594', accept: ['5.94%'], common_mistakes: [{ wrong: '0.0099', diagnosis: '거짓 양성 누락', hint: '양성이 나오는 경우는 모두 몇 가지인가요?' }], hints: ['양성이 나오는 경우는 몇 가지인가요?', '앞의 두 단계 값을 어떻게 합칠까요?', '두 경우는 동시에 일어나지 않으니 더하면 됩니다. 값을 더해 보세요.'] },
      { goal: '양성일 때 실제 질병일 확률', question: '검사가 양성일 때 실제로 질병이 있을 확률은 얼마일까요?', expected: '1/6', accept: ['약 16.7%', '0.1667'], common_mistakes: [{ wrong: '99%', diagnosis: 'P(양성|질병)과 P(질병|양성) 혼동', hint: "지금 구하는 것은 '양성일 때' 질병일 확률이에요. 분모는 무엇이어야 할까요?" }], hints: ['조건부 확률의 분모는 무엇인가요?', '1단계 값을 3단계 값으로 나누는 구조예요.', '두 값을 나눈 뒤 기약분수로 나타내 보세요.'] },
    ],
  },
  {
    id: 'S-2',
    match: /동전/,
    course: '알고리즘',
    type: 'calculation',
    text: '동전 1원, 3원, 4원을 무제한으로 쓸 수 있다. 10원을 만드는 데 필요한 최소 동전 개수는?',
    final_answer: '3개 (3+3+4)',
    steps: [
      { goal: '3원을 만드는 최소 개수', question: 'dp[3], 즉 3원을 만드는 최소 동전 개수는 몇 개일까요?', expected: '1', accept: ['1개'], common_mistakes: [{ wrong: '2', diagnosis: '1원 동전을 섞어 계산', hint: '쓸 수 있는 동전 중 3원을 한 번에 만드는 것은 무엇인가요?' }], hints: ['쓸 수 있는 동전 중 3원과 같은 것이 있나요?', '동전 하나로 만들 수 있는 금액을 먼저 떠올려 보세요.', '3원짜리 동전 하나면 어떻게 될까요?'] },
      { goal: '6원을 만드는 최소 개수', question: 'dp[6], 즉 6원을 만드는 최소 동전 개수는 몇 개일까요?', expected: '2', accept: ['2개'], common_mistakes: [{ wrong: '4', diagnosis: '1원 동전을 여러 개 포함해 계산', hint: '4원을 쓰지 않으면 6원을 몇 개로 만들 수 있나요?' }], hints: ['6원을 만드는 조합을 몇 가지 적어 보세요.', 'dp[6] = 1 + min(dp[5], dp[3], dp[2])로 생각해 보세요.', 'dp[3]을 쓰는 경우 동전이 몇 개 필요한지 세어 보세요.'] },
      { goal: '7원을 만드는 최소 개수', question: 'dp[7], 즉 7원을 만드는 최소 동전 개수는 몇 개일까요?', expected: '2', accept: ['2개'], common_mistakes: [{ wrong: '4', diagnosis: '4원 1개와 1원 3개로만 계산', hint: '3원과 4원을 함께 쓰면 어떻게 될까요?' }], hints: ['7원을 3원과 4원으로 나눌 수 있을까요?', 'dp[7] = 1 + min(dp[6], dp[4], dp[3])입니다.', 'dp[4]와 dp[3] 중 작은 값에 1을 더해 보세요.'] },
      { goal: '10원을 만드는 최소 개수', question: 'dp[10], 즉 10원을 만드는 최소 동전 개수는 몇 개일까요?', expected: '3', accept: ['3개'], common_mistakes: [{ wrong: '4', diagnosis: '큰 동전부터 고르는 탐욕(4+4+1+1)', hint: '4원을 한 번만 쓰면 10원을 몇 개로 만들 수 있나요?' }], hints: ['dp[10]은 어떤 이전 값들로 구할 수 있나요?', 'dp[10] = 1 + min(dp[9], dp[7], dp[6])입니다.', 'dp[9], dp[7], dp[6] 중 가장 작은 값을 고르고 1을 더해 보세요.'] },
    ],
  },
  {
    id: 'S-3',
    match: /이진\s*탐색|이진탐색/,
    course: '자료구조',
    type: 'trace',
    text: '정렬된 배열 [2, 5, 8, 12, 16, 23, 38, 56, 72, 91] (인덱스는 0부터)에서 이진 탐색으로 23을 찾는다. lo=0, hi=9에서 시작하고 mid = (lo+hi)를 2로 나눈 몫이다. 비교하는 원소를 순서대로 쓰시오.',
    final_answer: '16 → 56 → 23',
    steps: [
      { goal: '첫 번째 비교 원소', question: 'lo=0, hi=9일 때 처음 비교하는 원소는 무엇일까요?', expected: '16', accept: ['a[4]', '인덱스 4'], common_mistakes: [{ wrong: '23', diagnosis: '중간값을 올림으로 계산', hint: '(0+9)를 2로 나눈 몫은 몇인가요?' }], hints: ['mid는 어떻게 계산하나요?', '(lo+hi)를 2로 나눈 몫을 구해 보세요.', '그 인덱스에 있는 원소를 배열에서 찾아보세요.'] },
      { goal: '두 번째 비교 원소', question: '첫 비교 뒤 범위를 좁혔을 때 두 번째로 비교하는 원소는 무엇일까요?', expected: '56', accept: ['a[7]', '인덱스 7'], common_mistakes: [{ wrong: '38', diagnosis: 'lo를 mid+1이 아니라 mid로 갱신', hint: '16보다 크니 lo는 어디로 옮겨야 할까요?' }], hints: ['23은 16보다 큰가요, 작은가요?', 'lo를 mid+1로 옮긴 뒤 mid를 다시 계산하세요.', '(5+9)를 2로 나눈 몫의 인덱스를 확인하세요.'] },
      { goal: '세 번째 비교 원소와 전체 비교 순서', question: '세 번째로 비교하는 원소를 찾은 뒤, 비교한 원소를 처음부터 순서대로 쓰면 무엇일까요?', expected: '16 → 56 → 23', accept: ['16, 56, 23', '16 56 23'], common_mistakes: [{ wrong: '16 → 56 → 38', diagnosis: '중간값을 올림으로 계산', hint: '(5+6)을 2로 나눈 몫은 몇인가요?' }], hints: ['56보다 작으니 hi는 어디로 옮겨야 할까요?', 'hi를 mid-1로 옮긴 뒤 mid를 다시 계산하세요.', '(lo+hi)를 2로 나눈 몫의 인덱스에 있는 원소를 확인한 뒤, 앞의 두 원소 뒤에 이어 쓰세요.'] },
    ],
  },
];

const clone = (x) => JSON.parse(JSON.stringify(x));

// 김준영 K-1(samples/K-1_샘플_기준단계표.json)의 S-4~S-8을 모의 응답에 더한다.
// K-1 표본에 hints가 비어 있을 때 추상적인 빈 힌트 대신 학생 사고를 단계적으로 끌어올리는 구체적 3단계 힌트를 채운다.
// S-7·S-8은 개념 단계표(C-6): kind·concept·foundation을 그대로 넘긴다.
const K1_KEYWORDS = { 'S-4': /병렬|저항|회로/, 'S-5': /다익스트라/, 'S-6': /삽입\s*정렬|삽입정렬/, 'S-7': /퀵\s*소트|로무토/, 'S-8': /1\/2\s*\+\s*1\/3|분수\s*덧셈/ };
const K1_HINTS = {
  'S-7': [
    [
      '배열을 피벗 기준으로 한 번 나누고 나면 왼쪽과 오른쪽 부분 배열은 아직 정렬이 끝나지 않았어요. 큰 문제를 작은 부분으로 나눈 뒤에는 나뉜 부분들에 무엇을 해야 할까요?',
      '전체 배열에 방금 적용한 정렬 방법을 나뉜 왼쪽 부분과 오른쪽 부분에도 똑같이 적용한다고 생각해 보세요. 같은 방식을 반복 적용하는 걸 어떻게 표현할 수 있을까요?',
      '원소가 1개가 될 때까지 나뉜 왼쪽·오른쪽 부분 배열에 처음과 똑같이 다시 분할(정렬)을 반복합니다. 나뉜 각 부분을 어떻게 처리한다고 말하면 될까요?',
    ],
    [
      '문제에서 "피벗을 마지막 원소로 잡는다"고 정해 주었어요. 배열 [5, 3, 8, 1, 4]의 맨 끝자리를 확인해 보세요.',
      '배열의 맨 앞은 5이고, 오른쪽 끝으로 갈수록 3, 8, 1을 지나 맨 뒤에 수 하나가 남습니다. 그 마지막 원소는 무엇인가요?',
      '배열 [5, 3, 8, 1, 4]에서 5번째(가장 오른쪽) 숫자를 그대로 말해 주세요.',
    ],
    [
      '피벗 4를 기준으로 나머지 원소 5, 3, 8, 1을 하나씩 비교해 보세요. 피벗보다 작거나 같은 수들이 왼쪽으로 모입니다.',
      '5, 3, 8, 1 중에서 4보다 작은 수만 골라 보면 두 개가 남아요. 어떤 두 수인가요?',
      '5와 8은 4보다 커서 오른쪽으로 가고, 나머지 두 수가 피벗 4의 왼쪽에 옵니다. 그 두 수를 말해 주세요.',
    ],
    [
      '로무토 첫 분할 결과는 [피벗보다 작은 수들] → 피벗 4 → [피벗보다 큰 수들] 순서로 놓입니다. 세 구역을 차례로 이어 보세요.',
      '앞 단계에서 찾은 작은 수 3, 1은 왼쪽에, 그 뒤에 피벗 4를 두고, 4보다 큰 5, 8을 오른쪽에 두면 됩니다.',
      '왼쪽 3, 1과 가운데 4, 오른쪽 5, 8을 한 배열로 묶으면 어떻게 되나요? (첫 분할이라 왼쪽 두 수의 순서는 그대로 둡니다)',
    ],
  ],
  'S-8': [
    [
      '어떤 수의 배수는 그 수에 1, 2, 3, …을 차례로 곱해 얻는 수예요. 3에 1, 2, 3을 곱한 값을 차례로 구해 보세요.',
      '3×1은 3, 3×2는 6이에요. 그다음 3×3까지 묶어 작은 것부터 세 개를 적어 보세요.',
      '3씩 커지는 수 세 개(3×1, 3×2, 3×3)를 쉼표로 이어 말해 주세요.',
    ],
    [
      '2의 배수(2, 4, 6, 8, …)와 3의 배수(3, 6, 9, …)를 나란히 써 두고 둘 다에 들어 있는 수를 찾아보세요.',
      '2의 배수와 3의 배수 목록에서 처음 겹치는 공배수가 가장 작은 공배수예요. 어느 수가 겹치나요?',
      '2로도 3으로도 나누어떨어지는 가장 작은 자연수는 얼마인가요?',
    ],
    [
      '분모 2를 6으로 바꾸려면 분모에 몇을 곱해야 할지 먼저 생각해 보세요. 분수의 크기가 같으려면 분자에도 같은 수를 곱해야 합니다.',
      '분모 2에 3을 곱해 6이 되었으니, 분자 1에도 똑같이 3을 곱하면 새 분자가 나와요.',
      '분자는 1×3, 분모는 2×3인 분수로 나타내면 무엇인가요?',
    ],
    [
      '앞에서 1/2을 분모 6으로 바꿨어요. 같은 방법으로 1/3도 분모 6인 분수로 바꾼 뒤 두 분자를 더해 보세요.',
      '분모가 6으로 같아지면 분모는 6 그대로 두고 두 분자만 더하면 됩니다. 1/3은 분모 6으로 바꾸면 분자가 얼마가 될까요?',
      '통분한 두 분수(3/6과 2/6)에서 분모 6은 그대로 두고 분자끼리 더한 기약분수는 무엇인가요?',
    ],
  ],
};
const fallbackHints = (s) => {
  const focus = s.concept || s.goal || '이 단계';
  return [
    `${focus}를 확인할 때 문제에서 주어진 조건 중 가장 먼저 봐야 할 값은 무엇인가요?`,
    `${s.goal ? `'${s.goal}'을 떠올려 보며 ` : ''}문제의 숫자나 순서를 한 칸씩 따라가면 어떤 규칙이 보이나요?`,
    `주어진 값을 ${focus} 규칙에 그대로 적용했을 때 나오는 결과만 짧게 말해 볼까요?`,
  ];
};
(function addK1() {
  try {
    const k1 = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'samples', 'K-1_샘플_기준단계표.json'), 'utf8'));
    for (const p of k1.problems || []) {
      if (SAMPLES.some((s) => s.id === p.id) || !K1_KEYWORDS[p.id]) continue;
      SAMPLES.push({
        id: p.id,
        match: K1_KEYWORDS[p.id],
        course: p.topic || null,
        type: /추적/.test(p.type) ? 'trace' : 'calculation',
        text: p.text,
        final_answer: p.final_answer,
        steps: p.steps.map((s, idx) => ({
          ...(s.kind ? { kind: s.kind } : {}),
          ...(s.concept ? { concept: s.concept } : {}),
          ...(s.foundation ? { foundation: s.foundation } : {}),
          goal: s.goal || s.question,
          question: s.question,
          expected: s.expected,
          accept: (s.accept || []).slice(0, 3),
          common_mistakes: (s.common_mistakes || []).slice(0, 3).map((m) => ({
            wrong: m.wrong,
            diagnosis: m.diagnosis,
            hint: m.hint || `${m.diagnosis} 부분을 다시 확인해 볼까요? ${s.concept || '이 단계'}에서 어떤 값을 써야 하나요?`,
          })),
          hints: s.hints?.length === 3 ? s.hints : (K1_HINTS[p.id]?.[idx] ?? fallbackHints(s)),
        })),
      });
    }
  } catch {
    /* K-1 파일이 없으면 S-1~S-3만 쓴다 */
  }
})();

const findSample = (text) => SAMPLES.find((s) => s.match.test(String(text ?? '')));

function planOf(sample, no) {
  return { no, final_answer: sample.final_answer, steps: sample.steps.map((s, i) => ({ id: i + 1, ...clone(s) })) };
}

/* ---------------- 분류 ---------------- */
function classify({ message, history }) {
  const m = String(message);
  const lastBot = [...history].reverse().find((h) => h.role === 'tutorlab')?.text || '';
  if (/자동\s*점검|테스트해/.test(m)) return { category: 'auto_check' };
  if (/다음\s*문제/.test(m) || findSample(m)) return { category: 'new_input' };
  if (/정답 확인이 필요|확인할 것이 있습니다/.test(lastBot)) return { category: 'confirm' };
  if (/단계|힌트|빼|바꿔|정답 알려줘도|확인 질문 없이/.test(m) && /붙여넣기 묶음/.test(lastBot)) return { category: 'revise' };
  if (/문제|과제/.test(m)) return { category: 'new_input' };
  return { category: 'other' };
}

/* ---------------- P1 ---------------- */
function intentFrom(text) {
  const t = String(text);
  const intent = { final_answer_policy: 'never', after_hints_policy: 'show_step_and_check', explain_check: true, hint_strength: 'normal', focus_note: '' };
  const used = new Set(['final_answer_policy', 'after_hints_policy', 'explain_check', 'hint_strength']);
  if (/다 풀면.*(정답|답).*(알려|공개)/.test(t)) (intent.final_answer_policy = 'after_all_steps'), used.delete('final_answer_policy');
  if (/끝까지 답.*(주지|말하지)/.test(t)) (intent.after_hints_policy = 'never_reveal'), used.delete('after_hints_policy');
  if (/확인 질문 없이/.test(t)) (intent.explain_check = false), used.delete('explain_check');
  if (/최소한|스스로/.test(t)) (intent.hint_strength = 'light'), used.delete('hint_strength');
  if (/친절|자세히/.test(t)) (intent.hint_strength = 'strong'), used.delete('hint_strength');
  const f = t.match(/([^.\n]*헷갈[^.\n]*)/);
  if (f) intent.focus_note = f[1].trim();
  return { intent, defaults_used: [...used] };
}

function answerIn(text) {
  const t = String(text);
  const array = t.match(/(?:정답|답)\s*(?:은|는|:)?\s*(\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\])/);
  if (array) return array[1];
  const seq = t.match(/\d+\s*(?:→|->)\s*\d+(?:\s*(?:→|->)\s*\d+)*/);
  if (seq) return seq[0].replace(/\s*->\s*/g, ' → ');
  // "정답 16 56 23", "답 3개", "답 1/6" 처럼 숫자가 이어지면 모두 가져온다
  const m = t.match(/(?:정답|답)\s*(?:은|는|:)?\s*(\d+\s*\/\s*\d+|\d+(?:\.\d+)?(?:\s*(?:,|→|->|\s)\s*\d+(?:\.\d+)?)*\s*(?:%|개)?)/);
  return m ? m[1].trim() : null;
}

function p1({ message, history }) {
  const profTexts = [...history.filter((h) => h.role === 'professor').map((h) => h.text), message];
  const all = profTexts.join('\n');
  // C-1 (나): 이전 대화에서 이미 묶음을 만든 문제("■ N번 문제")는 다시 만들지 않는다.
  const built = new Set(history.filter((h) => h.role === 'tutorlab').flatMap((h) => [...h.text.matchAll(/■\s*(\d+)번 문제/g)].map((x) => Number(x[1]))));
  const found = [];
  for (const s of SAMPLES) {
    const src = profTexts.find((x) => s.match.test(x));
    if (!src) continue;
    // 같은 메시지에 "1번:", "2번:"처럼 문제 번호가 여러 개면 그 문제 앞의 번호를 쓴다.
    const at = src.search(s.match);
    // "4번째 패스"처럼 순서를 뜻하는 말은 문제 번호가 아니다.
    const before = src.slice(0, at).match(/(\d+)\s*번(?!째|\s*문제\s*시작)[^\d번]*$/);
    const no = Number(before?.[1] ?? (src.match(/(\d+)\s*번(?!째|\s*문제\s*시작)/) || [])[1]) || found.length + 1;
    found.push({ sample: s, src, no: found.some((f) => f.no === no) ? found.length + 1 : no });
  }
  found.sort((a, b) => a.no - b.no);
  const { intent, defaults_used } = intentFrom(all);
  const todo = found.filter((f) => !built.has(f.no));
  if (!todo.length) {
    const q = [found.length ? '남은 문제가 없습니다. 새 문제를 붙여 주세요.' : '튜터로 만들 문제 원문을 붙여 주세요. 정답도 함께 적어 주시면 더 정확합니다.'];
    return { course: /확통/.test(all) ? '확률과 통계' : null, problems: [], intent, defaults_used, questions: q, route: 'ask', questions_text: `1. ${q[0]}`, remaining: [] };
  }
  const lastBot = [...history].reverse().find((h) => h.role === 'tutorlab')?.text || '';
  const confirming = /정답 확인이 필요/.test(lastBot);
  const problems = todo.slice(0, 1).map(({ sample, src, no }) => {
    let given = answerIn(src === message ? message : src);
    if (confirming) {
      const line = lastBot.split('\n').find((l) => l.startsWith(`- ${no}번`));
      if (line) {
        const fromMsg = answerIn(message) || (message.match(/\d+\s*\/\s*\d+|\d+\s*(?:→|->)[\d\s→>-]+/) || [])[0];
        if (fromMsg) given = fromMsg.trim();
        else if (/맞/.test(message)) given = (line.match(/검산 답 \*\*(.+?)\*\*/) || [])[1] || given;
      }
    }
    return { no, type: sample.type, text: sample.text, given_answer: given };
  });
  return { course: todo[0].sample.course, problems, intent, defaults_used, questions: [], route: 'solve', questions_text: '', remaining: todo.slice(1).map((f) => f.no) };
}

/* ---------------- P2 · P3 · P4 ---------------- */
function p2({ problem }) {
  const s = findSample(problem.text);
  return { no: problem.no, final_answer: s.final_answer, steps: s.steps.map((x, i) => ({ id: i + 1, work: x.goal, result: x.expected })), assumptions: [] };
}

function p3({ problem }) {
  const s = findSample(problem.text);
  const given = problem.given_answer;
  const status = given == null ? 'ok' : same(given, s.final_answer) ? 'ok' : 'mismatch';
  return {
    no: problem.no,
    my_recalc: s.steps.map((x) => x.expected),
    my_answer: s.final_answer,
    status,
    final_answer: s.final_answer,
    given_answer: given ?? null,
    recheck: `단계 1~${s.steps.length} 재계산 일치`,
    note: given == null ? '교수 정답 없음, 최종 답 확인 필요' : status === 'mismatch' ? `교수 정답 ${given}과 검산 답 ${s.final_answer}이 다름` : '',
  };
}

function p4({ problem }) {
  return planOf(findSample(problem.text), problem.no);
}

/* ---------------- P5 ---------------- */
function p5({ intent_config, checks, step_plans }) {
  return assembleBundle(intent_config, checks, step_plans).text;
}

/* ---------------- P6 ---------------- */
function p6({ message, intent, step_plans }) {
  const m = String(message);
  const plans = clone(step_plans);
  const changes = [];
  const noM = m.match(/(\d+)\s*번\s*문제/);
  const target = plans.find((p) => noM && p.no === Number(noM[1])) || plans[plans.length - 1];
  const { intent: delta } = intentFrom(m);
  const next = { ...intent };
  if (/다 풀면/.test(m)) (next.final_answer_policy = delta.final_answer_policy), changes.push('최종 답 공개: 모든 단계를 마친 뒤 공개');
  if (/확인 질문 없이/.test(m)) (next.explain_check = false), changes.push('최종 답을 맞힌 뒤 이해 확인 질문 생략');
  const easy = m.match(/(\d+)\s*단계\s*힌트[^.\n]*(쉽게|친절)/);
  if (easy && target) {
    const st = target.steps.find((s) => s.id === Number(easy[1]));
    if (st) {
      st.hints = st.hints.map((h, i) => (i === 0 ? `${h} 문제에 주어진 값부터 하나씩 적어 보세요.` : h));
      changes.push(`${target.no}번 문제 ${st.id}단계: 힌트를 더 구체적으로 바꿈`);
    }
  }
  const drop = m.match(/(\d+)\s*단계[^.\n]*빼/);
  if (drop && target) {
    if (target.steps.length <= 3) changes.push(`${target.no}번 문제: 단계가 3개 미만이 되어 ${drop[1]}단계를 빼지 않음`);
    else if (Number(drop[1]) === target.steps.length) changes.push(`${target.no}번 문제: 마지막 단계는 최종 답이라 빼지 않음`);
    else {
      target.steps = target.steps.filter((s) => s.id !== Number(drop[1])).map((s, i) => ({ ...s, id: i + 1 }));
      changes.push(`${target.no}번 문제: ${drop[1]}단계를 빼고 단계 번호를 다시 매김`);
    }
  }
  if (!changes.length) changes.push('요청을 단계표에 반영할 곳을 찾지 못했습니다(모의 응답)');
  return { intent: next, step_plans: plans, changes, recheck: [] };
}

module.exports = { SAMPLES, findSample, planOf, classify, p1, p2, p3, p4, p5, p6, intentFrom, answerIn };
