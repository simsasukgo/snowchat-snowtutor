// 채팅 출처는 코드가 단계표의 근거로만 붙인다.
// 실행: npx tsx --test workflow/test/citation.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { citeByStep, isStepPlanPrompt, materialsBlock } from "../../lib/materials";

const assemble = require("../assemble.js");

const step = (id: number, extra: Record<string, unknown>) => ({
  id,
  goal: "목표",
  question: `질문 ${id}`,
  expected: String(id),
  hints: ["a", "b", "c"],
  ...extra,
});
const config = {
  course: "알고리즘",
  problems: [{ no: 1, type: "calculation", text: "문제", given_answer: null }],
  intent: { final_answer_policy: "never", after_hints_policy: "show_step_and_check", explain_check: true, hint_strength: "normal", focus_note: "" },
};
const prompt: string = assemble.buildSystemPrompt(config, [
  {
    no: 1,
    final_answer: "3",
    steps: [
      step(1, { kind: "concept", concept: "피벗", source: "4주차_정렬 (보충) p.2" }),
      step(2, { kind: "concept", concept: "왼쪽 경계", source: null, out_of_scope: true }),
      step(3, { kind: "task" }),
    ],
  },
]);
const status = (n: number) => `[1번 문제 · ${n}/3단계 · 힌트 0/3]  \n`;

test("조립한 지침을 단계표 튜터로 알아본다", () => {
  assert.equal(isStepPlanPrompt(prompt), true);
  assert.equal(isStepPlanPrompt("일반 튜터 지침"), false);
});

test("근거가 있는 단계에는 그 출처를 붙인다", () => {
  assert.equal(citeByStep(`${status(1)}피벗은 무엇인가요?`, prompt), `${status(1)}피벗은 무엇인가요? (출처: 4주차_정렬 (보충) p.2)`);
});

test("모델이 적은 출처는 설계의 출처로 바꾼다", () => {
  assert.equal(citeByStep(`${status(1)}질문 (출처: 다른 자료 p.9)`, prompt), `${status(1)}질문 (출처: 4주차_정렬 (보충) p.2)`);
});

test("범위 외 단계와 과제 단계에는 출처가 없다", () => {
  assert.equal(citeByStep(`${status(2)}질문 (출처: 4주차_정렬 p.2)`, prompt), `${status(2)}질문`);
  assert.equal(citeByStep(`${status(3)}질문\n(세부 절차는 자료에 없습니다. 출처: 자료에 없음)`, prompt), `${status(3)}질문\n(세부 절차는 자료에 없습니다.)`);
});

test("모델이 지침에서 빠뜨리거나 바꿔 쓴 출처 줄을 단계표대로 되돌린다", () => {
  const plans = [{ no: 1, steps: [step(1, { kind: "concept", source: "4주차 p.2" }), step(2, { kind: "concept", out_of_scope: true }), step(3, { kind: "task" })] }];
  const written = "■ 1번 문제\n[1단계] 개념: 피벗\n질문: q\n[2단계] 개념: 경계\n강의자료 근거: 지어낸 자료 p.7\n[3단계] 과제";
  const restored: string = assemble.restoreSourceLines(written, plans);
  assert.doesNotMatch(restored, /지어낸/);
  assert.match(restored, /\[1단계\].*\n강의자료 근거: 4주차 p\.2 \(/);
  assert.match(restored, /\[2단계\].*\n참고: 범위 외 선수 개념/);
  assert.equal(assemble.restoreSourceLines(restored, plans), restored);
  assert.equal(citeByStep("[1번 문제 · 1/3단계 · 힌트 0/3]\n질문", restored), "[1번 문제 · 1/3단계 · 힌트 0/3]\n질문 (출처: 4주차 p.2)");
});

test("풀이 기록표에는 붙이지 않는다", () => {
  const table = `${status(1)}\n| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |\n|---|---|---|---|\n| 1 | 4 | 통과 | 0 |`;
  assert.equal(citeByStep(table, prompt), table);
});

test("단계표 튜터가 아니면 답변을 바꾸지 않는다", () => {
  assert.equal(citeByStep("설명 (출처: 자료 p.1)", "일반 튜터 지침"), "설명 (출처: 자료 p.1)");
});

test("단계표 튜터에게는 출처를 직접 적지 말라고 한다", () => {
  const materials = [{ name: "자료", pages: ["피벗은 기준이 되는 원소 하나를 고른 것이다. 분할의 기준이다."], chars: 0 }];
  assert.match(materialsBlock(materials, "피벗", true), /표기는 적지 않는다/);
  assert.match(materialsBlock(materials, "피벗"), /\(출처: 자료명 p\.쪽\) 형식으로 적는다/);
});
