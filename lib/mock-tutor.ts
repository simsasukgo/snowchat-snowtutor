import type { Msg } from "./types";
import type { Plan } from "./v6-types";

type Attempt = {
  verdict: "통과" | "미통과" | "건너뜀";
  answer: string;
  hints: number;
  usedFoundation: boolean;
};

const compact = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "")
  .replace(/[!?.,。]+$/, "").replace(/(맞아요|맞나요|입니다|이에요|예요|이요|해요|합니다|한다|요)$/, "")
  .replace(/^((최종)?(정)?답(은|이)?[:=]?|피벗(은|이|값은)?[:=]?)/, "")
  .replace(/^\[(.*)\]$/, "$1");
function same(a: string, b: string) {
  const expected = compact(b);
  if (!expected) return false;
  const given = compact(a);
  if (given === expected) return true;
  // “마지막이니까 4예요”처럼 근거를 덧붙인 단일 숫자도 허용한다.
  return /^\d+$/.test(expected) && given.match(/^[^\d]*(?:이니까|이므로|라서|이니)(?:피벗은)?(\d+)$/)?.[1] === expected;
}
const accepts = (text: string, step: { expected?: string; accept?: string[] }) =>
  [step.expected, ...(step.accept ?? [])].some((answer) => answer && same(text, answer));
const safeCell = (s: string) => s.replace(/[|]/g, "｜").replace(/\s+/g, " ").trim().slice(0, 120);

const FOUNDATION_BRIDGES: Record<string, string> = {
  "분할 정복": "원소가 1개면 이미 정렬된 상태라 더 나누지 않아도 돼요. 반대로 원소가 2개 이상 남은 부분은 1개가 될 때까지 같은 작업을 반복해야 해요.",
  "피벗": "배열의 원소 수를 세면 가장 오른쪽 마지막 칸이 어디인지 바로 찾을 수 있어요.",
  "분할": "피벗 4보다 작은 값(3처럼)은 왼쪽, 큰 값은 오른쪽으로 나뉘어요. 배열의 나머지 원소들도 피벗 4와 하나씩 비교해 왼쪽에 모이는 값만 골라 보세요.",
  "배수": "배수는 어떤 수에 1, 2, 3을 차례로 곱해 얻는 수예요. 방금 계산한 곱셈처럼 1배, 2배, 3배를 이어 적어 보면 돼요.",
  "최소공배수": "방금 구한 2의 배수 목록과 3의 배수 목록을 나란히 두고 처음 겹치는 수를 찾으면 돼요.",
  "통분": "분모에 곱한 같은 수를 분자에도 곱해야 분수의 크기가 그대로 유지돼요.",
};

function foundationBridge(step: Plan["steps"][number]): string {
  const key = (step.concept ?? "").trim();
  if (key && FOUNDATION_BRIDGES[key]) return FOUNDATION_BRIDGES[key];
  const base = step.foundation?.concept ? `방금 확인한 ‘${step.foundation.concept}’ 원리를 ` : "방금 확인한 기초 원리를 ";
  const target = step.concept ? `‘${step.concept}’ 단계에 이어서 적용해 볼게요.` : "이 단계에 이어서 적용해 볼게요.";
  return base + target;
}

function foundationRetryHint(step: Plan["steps"][number]): string {
  const base = step.foundation?.concept ? `‘${step.foundation.concept}’ 개념을 ` : "기초 개념을 ";
  return `괜찮아요, ${base}아주 작은 예시로 천천히 먼저 확인해 볼게요.`;
}

// 대화마다 처음부터 학생 입력만 재생한다. 별도 서버 상태나 정답을 담은 숨은 메시지가 필요 없다.
export function mockPlanTutor(plan: Plan, messages: Msg[]): string {
  const { steps, final_answer: final } = plan;
  if (!steps.length) return "모의 체험은 단계가 있는 예시 과제에서 시작해 주세요.";
  const attempts: Attempt[] = steps.map(() => ({ verdict: "미통과", answer: "", hints: 0, usedFoundation: false }));
  let index = 0;
  let foundation = false;
  let foundationRetried = false;
  let complete = false;
  let result = steps[0].question;
  const table = () => [
    "| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |",
    "|---|---|---|---|",
    ...attempts.map((a, i) =>
      `| ${i + 1} | ${a.answer || "-"}${a.usedFoundation && a.answer ? " (기초 질문 거침)" : ""} | ${a.verdict} | ${a.hints} |`),
  ].join("\n");

  for (const msg of messages) {
    if (msg.role !== "user") continue;
    const text = msg.content.trim();
    const step = steps[index];
    const a = attempts[index];
    const question = foundation && step.foundation ? step.foundation.question : step.question;
    if (/풀이\s*기록|기록표/.test(text)) {
      result = "지금까지의 풀이 기록입니다.\n" + table();
      continue;
    }
    if (complete) {
      result = "이유를 자신의 말로 정리하고 풀이 기록과 함께 제출해 보세요.\n" + table();
      continue;
    }
    if (/답만|(?:정답|답|풀이)\s*(?:을|를)?\s*(?:알려|말해|주세요|줘)|모범\s*답안/.test(text)) {
      result = "직접 확인할 수 있도록 질문부터 할게요. " + question;
      continue;
    }
    if (/문제\s*시작|단계별로|같이\s*풀|내 답이 맞는지 확인|^시작|^안녕/.test(text)) {
      result = question;
      continue;
    }

    // 최종 답을 먼저 제출하면 실제로 거치지 않은 단계만 건너뜀으로 남긴다.
    const last = steps.length - 1;
    const finalMatch = same(text, final) || accepts(text, steps[last]);
    const currentMatch = !foundation && accepts(text, step);
    if ((index === last && currentMatch) || (finalMatch && !currentMatch && !foundation)) {
      for (const row of attempts.slice(index, last)) {
        if (!row.answer && !row.hints) row.verdict = "건너뜀";
      }
      index = last;
      attempts[last].answer = safeCell(text);
      attempts[last].verdict = "통과";
      complete = true;
      const concept = steps.find((s) => s.concept === "피벗")?.concept || steps[0].concept;
      result = "맞아요. " + (concept ? `‘${concept}’ 개념을 이 풀이에 어떻게 사용했나요?` : "이 결과를 어떻게 구했나요?") + "\n" + table();
      continue;
    }
    const hintRequest = /힌트|모르겠|모르겟|막혔/.test(text);
    if (foundation && !hintRequest) {
      if (step.foundation && accepts(text, step.foundation)) {
        foundation = false;
        foundationRetried = false;
        result = `맞아요. ${foundationBridge(step)} 이 원리를 떠올리며 원래 질문으로 돌아갈게요. ${step.question}`;
        continue;
      }
      if (!foundationRetried) {
        foundationRetried = true;
        result = `${foundationRetryHint(step)} ${question}`;
        continue;
      }
      foundation = false;
      foundationRetried = false;
      // 기초 답은 본 단계의 답으로 기록하지 않는다.
    } else if (currentMatch) {
      a.answer = safeCell(text);
      a.verdict = "통과";
      index++;
      foundationRetried = false;
      result = "맞아요. " + steps[index].question;
      continue;
    } else if (!hintRequest) {
      a.answer = safeCell(text);
    }
    if (foundation) {
      result = `${foundationRetryHint(step)} ${question}`;
      continue;
    }
    if (a.hints > 0 && !a.usedFoundation && step.foundation?.question) {
      foundation = a.usedFoundation = true;
      foundationRetried = false;
      result = "한 단계 아래부터 볼게요. " + step.foundation.question;
      continue;
    }
    const mistake = step.common_mistakes?.find((m) => same(text, m.wrong));
    const hint = mistake?.hint || step.hints?.[a.hints] || "조건을 다시 읽고 지금 묻는 내용만 생각해 보세요.";
    a.hints = Math.min(3, a.hints + 1);
    result = (mistake?.diagnosis ? `다시 확인할 점은 ‘${mistake.diagnosis}’입니다. ` : "") + hint;
  }
  return `[${plan.no}번 문제 · ${index + 1}/${steps.length}단계 · 힌트 ${attempts[index].hints}/3]\n${result}`;
}
