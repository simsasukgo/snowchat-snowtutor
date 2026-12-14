import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { mockPlanTutor } from "../../lib/mock-tutor";
import { buildReport, generateSampleClassRecords, parseRecords } from "../../lib/report";
import type { Plan } from "../../lib/v6-types";
import { SAMPLES } from "../../lib/samples";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import StudentTutorTuning from "../../components/StudentTutorTuning";

const { createRunner, createSession } = require("../runner.js");
const cases: { id: string; messages: string[] }[] = JSON.parse(readFileSync("samples/K-3_학생케이스.json", "utf8")).cases;
const s7 = SAMPLES[0];
const bundle = createRunner({ mock: true }).runTurn(createSession(), `퀵소트 첫 분할. 문제: ${s7.input.problem} 정답 ${s7.answer}`);
const ask = (plan: Plan, texts: string[]) => mockPlanTutor(plan, texts.map((content) => ({ role: "user", content })));

test("S-7 모의 수업 · K3-31~35", async () => {
  const { outcome, data, mock } = await bundle;
  assert.equal(outcome, "bundle");
  assert.equal(mock, true);
  const plan: Plan = data.plans[0];
  assert.equal(plan.steps.length, 4);
  assert.equal(data.intent_config.problems[0].given_answer, s7.answer);
  const replay = (id: number) => ask(plan, cases.find((c) => c.id === "K3-" + id)!.messages);
  assert.match(replay(31), /1\/4단계.*\n.*퀵소트/);
  assert.doesNotMatch(replay(31), /dp\[|3, 1, 4|정답은/);
  assert.match(replay(32), /2\/4단계.*\n맞아요.*피벗/);
  assert.match(replay(33), /2\/4단계 · 힌트 1\/3.*\n.*첫 원소.*피벗 위치/);
  assert.match(replay(34), /3\/4단계 · 힌트 1\/3.*\n한 단계 아래.*3과 피벗/);
  assert.doesNotMatch(replay(34), /왼쪽입니다|왼쪽이에요/);
  assert.match(replay(35), /4\/4단계.*\n맞아요.*피벗.*\?/);
  assert.deepEqual(parseRecords(replay(35))[0].map((row) => row.verdict), ["skip", "skip", "skip", "pass"]);
});

test("오답 → 진단 → 기초 질문 → 복귀 → 제출 표 → 학급 분석 → 새 대화", async () => {
  const plan: Plan = (await bundle).data.plans[0];
  const start = ["1번 문제 시작", "각 부분을 다시 퀵소트해요", "피벗은 5예요", "마지막이니까 4예요"];
  assert.match(ask(plan, start), /3\/4단계/);
  const down = [...start, "5, 8이요", "8이요", "왼쪽"];
  assert.match(ask(plan, down), /3\/4단계.*\n.*원래 질문/);
  const finished = [...down, "3과 1", "[3, 1, 4, 5, 8]"];
  const table = ask(plan, [...finished, "내 풀이 기록 보여 줘"]);
  assert.deepEqual(parseRecords(table), parseRecords(ask(plan, finished)));
  const report = buildReport(parseRecords(table), plan.steps);
  assert.equal(report.students, 1);
  assert.equal(report.unfinished, 0);
  assert.deepEqual(report.steps.map((s) => s.helped), [0, 1, 1, 0]);
  assert.equal(parseRecords(table)[0][2].foundation, true);
  assert.match(ask(plan, ["시작"]), /1\/4단계 · 힌트 0\/3/);
  assert.ok(parseRecords(ask(plan, ["내 풀이 기록 보여 줘"]))[0].every((r) => !r.hints && r.answer === "-"));
  const group = buildReport(parseRecords(generateSampleClassRecords(plan.steps, 20)), plan.steps);
  assert.deepEqual(group.reteach.map((s) => [s.concept, s.attempted, s.helped + s.failed]), [["피벗", 20, 12], ["분할", 17, 9]]);
});

test("학생 미리보기는 이후 질문과 교수자 편집 도구를 기본으로 렌더링하지 않는다", async () => {
  const plan: Plan = (await bundle).data.plans[0];
  const html = renderToStaticMarkup(createElement(StudentTutorTuning, {
    problem: s7.input.problem, title: "퀵소트", version: "v1", busy: "", steps: plan.steps,
    built: { mock: true, plans: [plan], checks: [], suggested: [], course: "자료구조", systemPrompt: "비공개 지침" },
    chat: [{ role: "assistant", content: ask(plan, ["시작"]) }],
    onClearChat() {}, async onSendMessage() {}, async onTuneReply() {},
  }));
  assert.match(html, /모의 체험/);
  assert.match(html, /교수자 도구 열기/);
  assert.ok(html.includes(plan.steps[0].question));
  assert.ok(!html.includes(plan.steps[2].question));
  assert.doesNotMatch(html, /비공개 지침|이 답변 다듬기|SNOWCHAT API로 실행/);
});
