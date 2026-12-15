// 학급 풀이 기록 CSV 가져오기와 조작·복붙 의심 점검 (모두 가상 데이터, 실제 학생 정보 없음)
// 실행: npx tsx --test workflow/test/report-import.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  auditStudentRecords,
  extractRecordsFromCsv,
  generateSampleClassRecords,
  parseRecords,
  type StudentRecord,
} from "../../lib/report";
import type { PlanStep } from "../../lib/v6-types";

const k1 = JSON.parse(readFileSync("samples/K-1_샘플_기준단계표.json", "utf8"));
const stepsOf = (id: string): PlanStep[] => k1.problems.find((p: { id: string }) => p.id === id).steps;
const S7 = stepsOf("S-7"); // 1단계 서술형 "각 부분을 다시 퀵소트", 2 "4", 3 "3, 1", 4 "[3, 1, 4, 5, 8]"
const S8 = stepsOf("S-8"); // "3, 6, 9", "6", "3/6", "5/6"

const table = (rows: string[]) => rows.join("\n");

test("extractRecordsFromCsv: BOM·여러 줄 따옴표 셀·\"\" 이스케이프·헤더/빈 행 처리", () => {
  const student1 = table([
    "| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |",
    "|---|---|---|---|",
    "| 1 | 재귀로 다시 정렬 | 통과 | 0 |",
    "| 2 | 5 → 4 | 통과 | 1 |",
    "| 3 | 3, 1 | 통과 | 0 |",
    "| 4 | [3, 1, 4, 5, 8] | 통과 | 0 |",
  ]);
  const student2 = table([
    "| 1 | 각 부분을 다시 퀵소트 | 통과 | 0 |",
    "| 2 | 4 | 통과 | 0 |",
    "| 3 | 1 | 미통과 | 2 |",
  ]);
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const csv =
    "﻿" +
    [
      `타임스탬프,"소감 (자유롭게, 쉼표 포함)",풀이 기록 표를 붙여 넣으세요`,
      `2026-12-01 10:00,${q('어려웠지만 "피벗" 개념이 이해됐어요,\n다음엔 더 잘할게요')},${q(student1)}`,
      ``,
      `2026-12-01 10:05,없음,${q(student2)}`,
      `2026-12-01 10:07,${q("표를 못 붙였어요")},`,
    ].join("\r\n");

  const text = extractRecordsFromCsv(csv);
  assert.equal(text.split("\n\n").length, 2);
  assert.ok(text.startsWith("| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |\n"));
  const records = parseRecords(text);
  assert.equal(records.length, 2);
  assert.deepEqual(records[0].map((r) => r.step), [1, 2, 3, 4]);
  assert.equal(records[0][1].answer, "5 → 4");
  assert.equal(records[0][1].hints, 1);
  assert.deepEqual(records[1].map((r) => [r.step, r.verdict, r.hints]), [[1, "pass", 0], [2, "pass", 0], [3, "fail", 2]]);

  assert.equal(extractRecordsFromCsv(""), "");
  assert.equal(extractRecordsFromCsv("이름,소감\n가상 학생,좋았어요\n"), "");
});

test("parseRecords: 음수 힌트를 읽고 양수·빈 칸 읽기는 그대로", () => {
  const r = parseRecords(table(["| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |", "| 1 | 6 | 통과 | -1 |", "| 2 | 6 | 통과 | 2회 |", "| 3 | 3/6 | 통과 | - |"]))[0];
  assert.deepEqual(r.map((x) => x.hints), [-1, 2, 0]);
});

test("정상 기록은 점검 결과 0건 (S-7 서술형 1단계·S-8 값형·시연 학급 포함)", () => {
  const s7Normal: StudentRecord[] = parseRecords(
    [
      table(["| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |", "| 1 | 쪼갠 부분을 각각 재귀 호출해요 | 통과 | 1 |", "| 2 | 피벗은 4 | 통과 | 0 |", "| 3 | 1 → 3, 1 | 통과 | 1 |", "| 4 | 3, 1, 4, 5, 8 | 통과 | 0 |"]),
      table(["| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |", "| 1 | 다시 정렬 | 통과 | 0 |", "| 2 | 4 | 통과 | 0 |", "| 3 | [1, 3] | 통과 | 0 |", "| 4 | [3,1,4,5,8] | 통과 | 0 |"]),
      table(["| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |", "| 1 | 다시 정렬 | 통과 | 0 |", "| 2 | 4 | 통과 | 0 |", "| 3 | [1, 3] | 통과 | 0 |", "| 4 | [3,1,4,5,8] | 통과 | 0 |"]),
      table(["| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |", "| 1 | 모르겠어요 | 미통과 | 3 |", "| 2 | - | 미통과 | 0 |"]),
    ].join("\n\n"),
  );
  assert.equal(s7Normal.length, 4);
  const a7 = auditStudentRecords(s7Normal, S7);
  assert.equal(a7.totalFlags, 0, JSON.stringify(a7.issues));

  const s8Normal = parseRecords(
    table(["| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |", "| 1 | 3 6 9 | 통과 | 0 |", "| 2 | 6이요 | 통과 | 0 |", "| 3 | 6분의 3 | 통과 | 1 |", "| 4 | 2/5 → 5/6 | 통과 | 2 |"]),
  );
  assert.equal(auditStudentRecords(s8Normal, S8).totalFlags, 0);

  for (const p of k1.problems as { id: string; steps: PlanStep[] }[]) {
    const audit = auditStudentRecords(parseRecords(generateSampleClassRecords(p.steps, 20)), p.steps);
    assert.equal(audit.totalFlags, 0, `${p.id}: ${JSON.stringify(audit.issues)}`);
  }
});

test("조작 의심: 빈 통과·숫자 오답 통과·단계 범위 밖·힌트 5회를 각각 잡는다", () => {
  const records: StudentRecord[] = [
    // 학생 1: 답 없이 통과
    [
      { step: 1, answer: "다시 정렬", verdict: "pass", hints: 0, foundation: false },
      { step: 2, answer: "-", verdict: "pass", hints: 0, foundation: false },
    ],
    // 학생 2: 피벗 7인데 통과, 분할 "8, 5"인데 통과
    [
      { step: 2, answer: "7", verdict: "pass", hints: 0, foundation: false },
      { step: 3, answer: "8, 5", verdict: "pass", hints: 0, foundation: false },
    ],
    // 학생 3: 없는 5단계
    [
      { step: 4, answer: "[3, 1, 4, 5, 8]", verdict: "pass", hints: 0, foundation: false },
      { step: 5, answer: "끝", verdict: "pass", hints: 0, foundation: false },
    ],
    // 학생 4: 힌트 5회
    [{ step: 2, answer: "4", verdict: "pass", hints: 5, foundation: false }],
    // 학생 5: 같은 단계 두 번
    [
      { step: 2, answer: "4", verdict: "pass", hints: 0, foundation: false },
      { step: 2, answer: "4", verdict: "pass", hints: 0, foundation: false },
    ],
  ];
  const a = auditStudentRecords(records, S7);
  assert.equal(a.emptyPassCount, 1);
  assert.equal(a.answerMismatchCount, 2);
  assert.equal(a.stepMismatchCount, 2);
  assert.equal(a.outOfRangeHintCount, 1);
  assert.equal(a.duplicateGroups.length, 0);
  assert.equal(a.totalFlags, 6);
  assert.deepEqual(
    a.issues.map((i) => [i.kind, i.studentIndex]),
    [["empty_pass", 0], ["answer_mismatch", 1], ["answer_mismatch", 1], ["step_mismatch", 2], ["hint_range", 3], ["step_mismatch", 4]],
  );
  assert.match(a.issues[0].detail, /학생 1: 2단계가 답 없이 통과/);
  assert.match(a.issues[4].detail, /5회/);
});

test("복붙 의심: 오답 흔적까지 똑같은 2명만 한 그룹으로 잡는다", () => {
  const copied = table([
    "| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |",
    "| 1 | 다시 정렬 | 통과 | 0 |",
    "| 2 | 5 → 4 | 통과 | 1 |",
    "| 3 | 8, 1 → 3, 1 | 통과 | 2 |",
    "| 4 | [1, 3, 4, 5, 8] | 미통과 | 3 |",
  ]);
  const other = table([
    "| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |",
    "| 1 | 다시 정렬 | 통과 | 0 |",
    "| 2 | 5 → 4 | 통과 | 1 |",
    "| 3 | 8, 1 → 3, 1 | 통과 | 2 |",
    "| 4 | [1, 3, 4, 5, 8] | 미통과 | 2 |",
  ]);
  const allRight = table(["| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |", "| 1 | 다시 정렬 | 통과 | 0 |", "| 2 | 4 | 통과 | 0 |", "| 3 | 3, 1 | 통과 | 0 |", "| 4 | [3, 1, 4, 5, 8] | 통과 | 0 |"]);
  const records = parseRecords([copied, allRight, copied, other, allRight, allRight].join("\n\n"));
  assert.equal(records.length, 6);
  const a = auditStudentRecords(records, S7);
  assert.deepEqual(a.duplicateGroups.map((g) => g.count), [2]);
  assert.match(a.duplicateGroups[0].sample, /2단계 5 → 4/);
  assert.equal(a.totalFlags, 1);
  const dup = a.issues.find((i) => i.kind === "duplicate")!;
  assert.equal(dup.studentIndex, 0);
  assert.match(dup.detail, /학생 1, 3/);
});

test("issues는 최대 12건, totalFlags는 전체 개수", () => {
  const records: StudentRecord[] = Array.from({ length: 20 }, () => [{ step: 2, answer: "", verdict: "pass", hints: 0, foundation: false }]);
  const a = auditStudentRecords(records, S7);
  assert.equal(a.emptyPassCount, 20);
  assert.equal(a.totalFlags, 20);
  assert.equal(a.issues.length, 12);
});
