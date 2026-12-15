import type { PlanStep, TeacherCriterion } from "./v6-types";

// 순번은 삽입/삭제로 달라진다. 질문·목표·기대 답 중 하나라도 달라지면 새 기준을 제안한다.
function identity(step: PlanStep) {
  return JSON.stringify([step.kind, step.concept, step.goal, step.question, step.expected].map((v) => v?.trim() || ""));
}

export function suggestCriterion(step: PlanStep): string {
  const goal = step.goal?.trim();
  const topic = step.concept?.trim();
  const prompt = step.question.trim();
  if (topic === "분할 정복" && /퀵소트/.test(prompt)) return "첫 분할 뒤에 각 부분을 어떻게 처리하는지 설명한다.";
  if (topic === "피벗" && /마지막 원소/.test(prompt)) return "문제에 주어진 피벗 선택 규칙을 입력 배열에 적용하고 그 근거를 밝힌다.";
  if (topic === "분할" && /피벗/.test(prompt)) return "어떤 값이 피벗의 왼쪽으로 이동하는지 비교 규칙에 근거해 설명한다.";
  if (step.kind === "task" && /첫 분할/.test(prompt)) return "첫 분할 결과와 전체 정렬 결과를 구분하고 배열의 순서를 정확히 제시한다.";
  if (goal && goal !== topic && goal !== "선수 개념 확인") {
    const action = goal.replace(/[.。]+$/, "").replace(/ 안다$/, " 설명한다");
    if (/다$/.test(action)) return action + ".";
    return `‘${action}’에 필요한 조건과 풀이 근거를 제시한다.`;
  }
  if (topic) return `‘${topic}’의 핵심 규칙을 과제에 적용하고 선택의 이유를 설명한다.`;
  return `‘${prompt}’에 대한 답과 그 판단의 근거를 제시한다.`;
}

export function resolveCriteria(steps: PlanStep[], saved: TeacherCriterion[] = []): TeacherCriterion[] {
  const keys = steps.map(identity);
  const unique = (key: string) => keys.indexOf(key) === keys.lastIndexOf(key);
  return steps.map((step, index) => {
    const stepKey = keys[index];
    // 같은 질문이 두 곳에 있으면 순서가 그대로인 버전에서만 각자의 문구를 복원한다.
    const previous = unique(stepKey) && saved.filter((entry) => entry.stepKey === stepKey).length === 1
      ? saved.find((entry) => entry.stepKey === stepKey)
      : saved.length === steps.length && saved.every((entry, i) => entry.stepKey === keys[i]) ? saved[index] : undefined;
    return { stepKey, text: previous?.text.trim() || suggestCriterion(step) };
  });
}
