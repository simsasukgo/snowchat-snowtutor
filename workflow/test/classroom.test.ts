import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { POST as runWebWorkflow } from "../../app/api/workflow/route";
import { mockPlanTutor } from "../../lib/mock-tutor";
import { buildReport, generateSampleClassRecords, parseRecords, reportMarkdown } from "../../lib/report";
import type { Plan } from "../../lib/v6-types";
import { SAMPLES } from "../../lib/samples";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import StudentTutorTuning from "../../components/StudentTutorTuning";
import { resolveCriteria } from "../../lib/criteria";
import { createProject, pushVersionSnapshot, restoreVersion, loadLibrary, saveLibrary } from "../../lib/v6-library";
import { DEFAULT_V6_EXPORT_SECTIONS, EMPTY_FORM } from "../../lib/v6-types";
import { buildDesignBundleMarkdown, buildProfessorDesignHtml, buildStudentGuideHtml, buildStudioCopyText, buildReteachWorksheetHtml } from "../../lib/v6-export";

const { createRunner, createSession } = require("../runner.js");
const cases: { id: string; messages: string[] }[] = JSON.parse(readFileSync("samples/K-3_학생케이스.json", "utf8")).cases;
const s7 = SAMPLES[0];
const bundle = createRunner({ mock: true }).runTurn(createSession(), `퀵소트 첫 분할. 문제: ${s7.input.problem} 정답 ${s7.answer}`);
const ask = (plan: Plan, texts: string[]) => mockPlanTutor(plan, texts.map((content) => ({ role: "user", content })));

test("모의 수업은 예시 원문을 허용하고 같은 키워드의 다른 과제에 예시 답을 붙이지 않는다", async () => {
  const run = (problemText: string) => runWebWorkflow(new Request("http://localhost/api/workflow", {
    method: "POST", headers: { "x-access-code": process.env.TUTORLAB_ACCESS_CODE ?? "" },
    body: JSON.stringify({ demo: true, problemText, message: `문제: ${problemText}` }),
  }));
  for (const { input } of SAMPLES) {
    const res = await run(input.problem);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).mock, true);
  }
  for (const problem of [s7.input.problem.replace("5, 3", "7, 2"), "7 × 8을 구하시오."]) {
    const res = await run(problem);
    assert.equal(res.status, 422);
    assert.match((await res.json()).error, /예시 원문/);
  }
});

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

test("기준은 동일한 단계만 따라가고, 변경된 질문과 중복 단계에는 잘못 할당되지 않는다", async () => {
  const steps: Plan["steps"] = (await bundle).data.plans[0].steps;
  const saved = resolveCriteria(steps);
  assert.equal(saved.length, 4);
  saved[1].text = "피벗의 위치를 지목한다.";
  const inserted = [steps[0], { ...steps[0], question: "추가 질문" }, ...steps.slice(1)].map((s, i) => ({ ...s, id: i + 1 }));
  const aligned = resolveCriteria(inserted, saved);
  assert.equal(aligned[2].text, saved[1].text);
  assert.notEqual(aligned[1].text, saved[1].text);
  assert.notEqual(resolveCriteria([{ ...steps[1], question: "다른 질문" }], saved)[0].text, saved[1].text);
  assert.notEqual(resolveCriteria([steps[1], steps[1]], saved)[1].text, saved[1].text);
  assert.equal(resolveCriteria(steps.slice(1), saved)[0].text, saved[1].text);
});

test("채점 기준 저장·복원과 교수자/학생 문서 분리", async () => {
  const plan: Plan = (await bundle).data.plans[0];
  const project = createProject({
    form: { ...EMPTY_FORM, title: "퀵소트", problem: s7.input.problem + "\n정답: " + s7.answer },
    built: { mock: true, plans: [plan], checks: [], suggested: ["1번 문제 시작"], course: "자료구조", systemPrompt: "교수자 지침 원문" },
  });
  const criteria = resolveCriteria(plan.steps);
  criteria[1].text = "교수자 검토 <비공개> & 근거";
  const updated = pushVersionSnapshot(project, { ...project.built, criteria }, "채점 기준 수정");
  const db = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: {
    setItem: (key: string, value: string) => db.set(key, value), getItem: (key: string) => db.get(key),
  } } });
  try {
    assert.equal(saveLibrary([updated]), true);
    const [saved] = loadLibrary();
    assert.equal(saved.built.criteria?.[1].text, criteria[1].text);
    const restored = restoreVersion(saved, saved.history[0].id);
    assert.deepEqual(restored.built.criteria, project.built.criteria);
    assert.equal(restored.history.length, 3);
    const payload = { ...saved, version: "v2" };
    assert.match(buildProfessorDesignHtml(payload, DEFAULT_V6_EXPORT_SECTIONS), /교수자 검토 &lt;비공개&gt; &amp; 근거/);
    assert.match(buildDesignBundleMarkdown(payload), /교수자 검토/);
    assert.doesNotMatch(buildStudioCopyText(saved.built), /교수자 검토/);
    const student = buildStudentGuideHtml(payload);
    assert.doesNotMatch(student, /교수자 검토|교수자 지침 원문|피벗 4|3, 1, 4, 5, 8/);
    assert.ok(plan.steps.every((s) => !student.includes(s.question)));
    assert.match(student, /한 줄/);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("가상 학급 복습지와 보고서는 변형 문제를 쓰고 학생 배부 부분에서 오답 원문과 해설을 제외한다", async () => {
  const { steps }: Plan = (await bundle).data.plans[0];
  const report = buildReport(parseRecords(generateSampleClassRecords(steps, 20)), steps);
  report.reteach[0].wrongAnswers = [{ answer: "학생 오답 원문", count: 1 }];
  const source = "시연용 가상 학급 20명";
  const html = buildReteachWorksheetHtml({ title: "퀵소트", steps, report, source });
  const [student, teacher] = html.split('<section class="page-break">');
  for (const text of [student, reportMarkdown("퀵소트", report, steps, source)]) {
    assert.match(text, /첫 원소를 피벗/);
    assert.match(text, /피벗 6/);
    assert.match(text, /시연용 가상 학급 20명/);
    assert.doesNotMatch(text, /피벗 4|학생 오답 원문|기대 답/);
  }
  assert.match(teacher, /5\. 이번 규칙/);
  assert.match(teacher, /2와 3/);
});
