// 학생이 낸 "풀이 기록" 표를 읽어 개념별 막힘 정도를 셉니다. 모델을 부르지 않고 코드로만 셉니다.
// 표 형식은 tutor/template.js 규칙 12: | 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |
import type { PlanStep } from "./v6-types";

export type Verdict = "pass" | "fail" | "skip";
export type RecordRow = { step: number; answer: string; verdict: Verdict; hints: number; foundation: boolean };
export type StudentRecord = RecordRow[];

export type StepStat = {
  step: number;
  concept: string;
  question: string;
  isTask: boolean;
  attempted: number; // 답을 내 본 학생 수
  clean: number; // 힌트·기초 질문 없이 통과
  helped: number; // 힌트나 기초 질문 뒤 통과
  failed: number; // 답을 냈지만 미통과
  skipped: number; // 최종 답을 먼저 맞혀 거치지 않음
  notReached: number; // 그 단계까지 가지 못함
  struggleRate: number; // (helped + failed) / attempted
  wrongAnswers: { answer: string; count: number }[];
};

export type ClassReport = {
  students: number;
  unfinished: number; // 끝까지 가지 못한 기록 수
  unknownRows: number; // 이 튜터의 단계 수를 벗어난 행
  steps: StepStat[];
  reteach: StepStat[];
};

export const RETEACH_THRESHOLD = 0.4;
export const SMALL_SAMPLE = 5;

const EMPTY_ANSWER = /^(?:[-—–·\s]*|없음|미도달|미응답)$/;
const clean = (cell: string) => cell.replace(/\*\*/g, "").replace(/`/g, "").trim();

// 마크다운 표(|)와, 화면의 표를 복사했을 때 나오는 탭 구분 줄을 모두 읽습니다.
function cellsOf(line: string): string[] | null {
  if (line.includes("|")) return line.trim().replace(/^\||\|$/g, "").split("|").map(clean);
  if (line.includes("\t")) return line.split("\t").map(clean);
  return null;
}

export function parseRecords(text: string): StudentRecord[] {
  const records: StudentRecord[] = [];
  let current: StudentRecord = [];
  const close = () => {
    if (current.length) records.push(current);
    current = [];
  };
  for (const line of text.split(/\r?\n/)) {
    const cells = cellsOf(line);
    if (!cells || cells.length < 3) continue;
    // 머리줄은 새 학생 기록의 시작입니다.
    if (cells.some((c) => c.includes("판정")) && cells.some((c) => c.includes("단계"))) {
      close();
      continue;
    }
    const step = cells[0].match(/^(\d+)\s*(?:단계)?(?:\s*\(.*\))?$/);
    const at = cells.findIndex((c, i) => i > 0 && /^(통과|미통과|건너뜀)/.test(c));
    if (!step || at < 0) continue;
    const n = Number(step[1]);
    // 머리줄 없이 붙여 넣어도 단계 번호가 되돌아가면 다음 학생으로 봅니다.
    if (current.length && n <= current[current.length - 1].step) close();
    const rawAnswer = at > 1 ? cells[1] : "";
    current.push({
      step: n,
      answer: rawAnswer.replace(/\(\s*기초 질문 거침\s*\)/g, "").trim(),
      verdict: cells[at].startsWith("통과") ? "pass" : cells[at].startsWith("건너뜀") ? "skip" : "fail",
      // 음수("-1", "−1")도 그대로 읽어 점검에서 범위 밖으로 잡히게 합니다. 양수 읽기는 예전과 같습니다.
      hints: Number(cells[at + 1]?.replace(/−/g, "-").match(/-?\d+/)?.[0] ?? 0),
      foundation: /기초 질문/.test(rawAnswer),
    });
  }
  close();
  return records;
}

// "5 → 6"처럼 적힌 답은 처음 낸 오답과 통과한 답입니다. 답 자체가 순서인 문제에서는 쓰지 않습니다.
function firstWrong(answer: string, expected: string): string {
  if (/→|->|,/.test(expected)) return "";
  const m = answer.match(/^(.+?)\s*(?:→|->)\s*.+$/);
  return m ? m[1].trim() : "";
}

export function buildReport(records: StudentRecord[], steps: PlanStep[]): ClassReport {
  let unknownRows = 0;
  let unfinished = 0;
  const stats: StepStat[] = steps.map((s, i) => ({
    step: i + 1,
    concept: s.kind === "task" ? "과제" : s.concept || s.goal || `${i + 1}단계`,
    question: s.question,
    isTask: s.kind === "task",
    attempted: 0,
    clean: 0,
    helped: 0,
    failed: 0,
    skipped: 0,
    notReached: 0,
    struggleRate: 0,
    wrongAnswers: [],
  }));
  const wrong = stats.map(() => new Map<string, number>());

  for (const record of records) {
    let stopped = false;
    for (const row of record) {
      const stat = stats[row.step - 1];
      if (!stat) {
        unknownRows++;
        continue;
      }
      if (row.verdict === "skip") {
        stat.skipped++;
        continue;
      }
      if (row.verdict === "fail" && EMPTY_ANSWER.test(row.answer)) {
        stat.notReached++;
        stopped = true;
        continue;
      }
      stat.attempted++;
      const first = firstWrong(row.answer, steps[row.step - 1].expected ?? "");
      let miss = "";
      if (row.verdict === "fail") {
        stat.failed++;
        stopped = true;
        miss = first || row.answer;
      } else if (row.hints > 0 || row.foundation || first) {
        stat.helped++;
        miss = first;
      } else {
        stat.clean++;
      }
      if (miss) wrong[row.step - 1].set(miss, (wrong[row.step - 1].get(miss) ?? 0) + 1);
    }
    if (stopped) unfinished++;
  }

  stats.forEach((stat, i) => {
    stat.struggleRate = stat.attempted ? (stat.helped + stat.failed) / stat.attempted : 0;
    stat.wrongAnswers = [...wrong[i]].map(([answer, count]) => ({ answer, count })).sort((a, b) => b.count - a.count).slice(0, 3);
  });

  const reteach = stats
    .filter((s) => s.attempted > 0 && s.struggleRate >= RETEACH_THRESHOLD)
    .sort((a, b) => b.struggleRate - a.struggleRate || a.step - b.step)
    .slice(0, 2);

  return { students: records.length, unfinished, unknownRows, steps: stats, reteach };
}

export const percent = (rate: number) => `${Math.round(rate * 100)}%`;

// S-7 복습은 입력이나 규칙을 바꿔, 분할 문항이 앞 문항의 피벗을 알려 주지 않게 한다.
export function reviewPrompt(step: StepStat, plan?: PlanStep) {
  if (step.concept === "피벗" && step.question.includes("피벗을 마지막 원소로 잡으면") && plan?.expected === "4" &&
      plan.foundation?.question?.includes("[5, 3, 8, 1, 4]")) {
    return {
      question: "배열 [5, 3, 8, 1, 4]에서 이번에는 첫 원소를 피벗으로 정했습니다. 무엇을 골랐고 그 이유는 무엇인가요?",
      expected: "5. 이번 규칙은 첫 원소를 선택합니다.",
      foundation: "이번에는 배열의 어느 위치를 확인해야 하나요?",
      foundationAnswer: "첫 번째 위치",
      changed: true,
    };
  }
  if (step.concept === "분할" && step.question.includes("피벗 4의 왼쪽") && plan?.expected === "3, 1") {
    return {
      question: "배열 [9, 2, 7, 3, 6]을 피벗 6으로 분할할 때 왼쪽에 놓이는 값과 그 이유를 적어 보세요.",
      expected: "2와 3. 두 값 모두 피벗 6보다 작습니다.",
      foundation: "9와 6 중 어느 값이 더 작나요?",
      foundationAnswer: "6",
      changed: true,
    };
  }
  return {
    question: step.question, expected: plan?.expected,
    foundation: plan?.foundation?.question, foundationAnswer: plan?.foundation?.expected, changed: false,
  };
}

export function reportMarkdown(title: string, report: ClassReport, steps: PlanStep[] = [], source = ""): string {
  const reteach = report.reteach.length
    ? report.reteach.map((s) => `- ${s.concept} · 답한 ${s.attempted}명 중 ${s.helped + s.failed}명이 막힘 (${percent(s.struggleRate)})\n  - 다음 수업 5분 질문 · ${reviewPrompt(s, steps[s.step - 1]).question}`).join("\n")
    : "- 기준(답한 학생의 40% 이상)을 넘은 개념이 없습니다.";
  const rows = report.steps
    .map((s) => `| ${s.step} | ${s.concept} | ${s.attempted} | ${s.clean} | ${s.helped} | ${s.failed} | ${s.skipped} | ${s.notReached} | ${s.attempted ? percent(s.struggleRate) : "-"} |`)
    .join("\n");
  return `# ${title} · 수업 뒤 이해도 보고서${source ? "\n\n> " + source : ""}

풀이 기록 ${report.students}건 (끝까지 가지 못한 기록 ${report.unfinished}건)

## 다음 수업에서 다시 설명할 개념
${reteach}

## 단계별 결과
| 단계 | 개념 | 답한 학생 | 도움 없이 통과 | 도움받고 통과 | 미통과 | 건너뜀 | 미도달 | 막힘 비율 |
|---|---|---:|---:|---:|---:|---:|---:|---:|
${rows}

막힘 = 힌트나 기초 질문을 썼거나 통과하지 못한 경우입니다. 풀이 기록은 튜터가 적은 것이라 채점 자료로 쓰지 않습니다.
`;
}

// ---------- 시연용 가상 학급 풀이 기록 ----------
// 실제 학생 데이터가 아닙니다. 이름·학번 없이 "가상 학생 NN"으로만 적고, Math.random 없이 인덱스로 분포를 정합니다.

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const cellText = (s: string, max = 48) => {
  const t = s.replace(/\|/g, "/").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

// 기대 답과 다른, 그럴듯한 오답을 고릅니다. 교수자가 적은 흔한 오답을 먼저 씁니다.
function plausibleWrong(s: PlanStep, variant: number): string {
  const mistakes = (s.common_mistakes ?? []).map((m) => m.wrong?.trim()).filter((w): w is string => !!w);
  if (mistakes.length) return cellText(mistakes[variant % mistakes.length]);
  const expected = (s.expected ?? "").trim();
  const num = expected.match(/^-?\d+(?:\.\d+)?$/) ? Number(expected) : NaN;
  if (Number.isFinite(num)) return String(variant % 2 ? num - 1 : num + 1);
  const parts = expected.split(/\s*(?:→|->|,)\s*/).filter(Boolean);
  if (parts.length > 1) return cellText(parts.slice().reverse().join(" → "));
  return variant % 2 ? "핵심 조건을 빠뜨린 답" : "개념을 반대로 적은 답";
}

// 단계마다 학생 순서를 섞는 결정론적 백분위(0~1). count와 서로소인 곱수를 써서 각 단계에서 정확한 비율이 나오게 합니다.
function percentile(student: number, stepIndex: number, count: number): number {
  let m = 7;
  while (gcd(m, count) !== 1) m++;
  return ((student * m + stepIndex * 5 + 3) % count) / count;
}

export function generateSampleClassRecords(steps: PlanStep[], count = 20): string {
  const n = Math.max(1, Math.floor(count));
  if (!steps.length) return "";
  const conceptIdx = steps.map((s, i) => (s.kind === "task" ? -1 : i)).filter((i) => i >= 0);
  const taskIdx = steps.findIndex((s) => s.kind === "task");
  // 개념 단계 표시가 없는 옛 형식이면 마지막 단계를 과제로 봅니다.
  const concepts = conceptIdx.length && taskIdx >= 0 ? conceptIdx : steps.length > 1 ? steps.map((_, i) => i).slice(0, -1) : [0];
  const isTask = (i: number) => (taskIdx >= 0 ? steps[i].kind === "task" : steps.length > 1 && i === steps.length - 1);

  // 막힘이 몰리는 핵심 선수 개념: 두 번째 개념(없으면 첫 개념)과 과제 직전 개념. 앞쪽이 중도 포기가 나는 단계입니다.
  const hot = [...new Set([concepts[1] ?? concepts[0], concepts[concepts.length - 1]])].sort((a, b) => a - b);
  const stopAt = hot[0];
  const stopRate = n >= 10 ? 3 / 20 : 0; // 20명 기준 3명

  const answerOf = (s: PlanStep) => cellText(s.expected?.trim() || "정답");
  const header = "| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |\n|---|---|---|---|";
  const blocks: string[] = [];

  for (let k = 0; k < n; k++) {
    const rows: string[] = [];
    let stopped = false;
    steps.forEach((s, i) => {
      const no = i + 1;
      if (stopped) {
        rows.push(`| ${no} | - | 미통과 | 0 |`);
        return;
      }
      const p = percentile(k, i, n);
      const right = answerOf(s);
      const wrong = plausibleWrong(s, k + i);
      if (hot.includes(i)) {
        if (p < stopRate && i === stopAt) {
          rows.push(`| ${no} | ${wrong} | 미통과 | 2 |`);
          stopped = true;
        } else if (p < 0.3) rows.push(`| ${no} | ${wrong} → ${right} | 통과 | ${p < stopRate ? 2 : 1} |`);
        else if (p < 0.45) rows.push(`| ${no} | ${right} (기초 질문 거침) | 통과 | 1 |`);
        else if (p < 0.6) rows.push(`| ${no} | ${right} | 통과 | 2 |`);
        else rows.push(`| ${no} | ${right} | 통과 | 0 |`);
      } else if (isTask(i)) {
        if (p < 0.15) rows.push(`| ${no} | ${wrong} → ${right} | 통과 | 1 |`);
        else if (p < 0.25) rows.push(`| ${no} | ${right} | 통과 | 1 |`);
        else rows.push(`| ${no} | ${right} | 통과 | 0 |`);
      } else {
        if (p < 0.1) rows.push(`| ${no} | ${wrong} → ${right} | 통과 | 1 |`);
        else if (p < 0.2) rows.push(`| ${no} | ${right} | 통과 | 1 |`);
        else rows.push(`| ${no} | ${right} | 통과 | 0 |`);
      }
    });
    blocks.push(`가상 학생 ${String(k + 1).padStart(2, "0")}\n${header}\n${rows.join("\n")}`);
  }
  return blocks.join("\n\n");
}

// ---------- 설문·LMS CSV에서 풀이 기록 꺼내기 ----------
// RFC 4180: 큰따옴표로 감싼 셀은 쉼표·줄바꿈을 품을 수 있고, 셀 안의 큰따옴표는 ""로 적습니다.

function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const RECORD_HEADER = "| 단계 | 학생 답 | 판정 | 쓴 힌트 수 |";

// 행마다 풀이 기록 표가 든 셀을 찾아, 학생 1명이 1개 기록이 되도록 머리줄을 붙여 잇습니다.
// 질문 제목만 있는 머리 행, 빈 행, 표가 없는 일반 텍스트 셀은 건너뜁니다.
export function extractRecordsFromCsv(csvText: string): string {
  const blocks: string[] = [];
  for (const row of parseCsv(csvText ?? "")) {
    for (const cell of row) {
      const body = cell.trim();
      if (!body || !/통과|미통과|건너뜀/.test(body)) continue;
      if (!parseRecords(body).length) continue;
      blocks.push(`${RECORD_HEADER}\n${body}`);
    }
  }
  return blocks.join("\n\n");
}

// ---------- 풀이 기록 점검 (조작·복붙 의심) ----------
// 오탐을 줄이려고 확실한 경우만 잡습니다. 점검 결과는 교수자 확인용 참고이며 자동 감점에 쓰지 않습니다.

export type AuditIssue = {
  kind: "step_mismatch" | "empty_pass" | "answer_mismatch" | "hint_range" | "duplicate";
  studentIndex?: number;
  detail: string;
};

export type RecordAudit = {
  totalFlags: number;
  stepMismatchCount: number;
  emptyPassCount: number;
  answerMismatchCount: number;
  outOfRangeHintCount: number;
  duplicateGroups: { count: number; sample: string }[];
  issues: AuditIssue[];
};

const MAX_ISSUES = 12;
const MAX_HINTS = 3;
const ARROW = /→|->/;

// 공백·괄호를 지우고, 숫자 뒤에 붙은 단위·말끝("A", "개", "이요", "%")을 뗍니다.
const normAnswer = (s: string) =>
  s
    .replace(/[−–]/g, "-")
    .replace(/，/g, ",")
    .replace(/[\s[\](){}]/g, "")
    .replace(/(\d)[A-Za-z가-힣%°Ω]+$/, "$1");

// 숫자가 들어 있고 짧은 값형 기대 답만 비교합니다. 글로 설명하는 개념 단계는 건너뜁니다.
function valueExpected(expected: string): string | null {
  const e = (expected ?? "").trim();
  if (!e || e.length > 24 || !/\d/.test(e)) return null;
  const n = normAnswer(e);
  return /^[-\d.,/+→>]+$/.test(n) ? n : null;
}

// "5 → 6"처럼 고친 기록은 오른쪽 최종 답을 봅니다. 기대 답 자체가 화살표 순서면 자르지 않습니다.
function finalStudentAnswer(answer: string, expected: string): string {
  if (ARROW.test(expected)) return answer;
  const parts = answer.split(ARROW);
  return parts[parts.length - 1];
}

function answerMatches(answer: string, step: PlanStep, expectedNorm: string): boolean {
  const a = normAnswer(finalStudentAnswer(answer, step.expected ?? ""));
  if (!a) return false;
  if (a.includes(expectedNorm)) return true;
  const n = Number(a);
  if (Number.isFinite(n) && n === Number(expectedNorm)) return true;
  return (step.accept ?? []).some((acc) => {
    const b = normAnswer(acc);
    return !!b && (a === b || a.includes(b));
  });
}

const signature = (record: StudentRecord) =>
  record.map((r) => `${r.step}:${normAnswer(r.answer)}:${r.verdict}:${r.hints}`).join("|");

export function auditStudentRecords(records: StudentRecord[], steps: PlanStep[]): RecordAudit {
  const issues: AuditIssue[] = [];
  const add = (issue: AuditIssue) => {
    if (issues.length < MAX_ISSUES) issues.push(issue);
  };
  let stepMismatchCount = 0;
  let emptyPassCount = 0;
  let answerMismatchCount = 0;
  let outOfRangeHintCount = 0;
  const expectedNorms = steps.map((s) => valueExpected(s.expected ?? ""));

  records.forEach((record, si) => {
    const who = `학생 ${si + 1}`;
    const seen = new Set<number>();
    for (const row of record) {
      // (a) 단계 번호
      if (!Number.isInteger(row.step) || row.step < 1 || row.step > steps.length) {
        stepMismatchCount++;
        add({ kind: "step_mismatch", studentIndex: si, detail: `${who}: 이 튜터에 없는 ${row.step}단계 기록이 있어요 (전체 ${steps.length}단계).` });
      } else if (seen.has(row.step)) {
        stepMismatchCount++;
        add({ kind: "step_mismatch", studentIndex: si, detail: `${who}: ${row.step}단계 기록이 두 번 이상 나와요.` });
      }
      seen.add(row.step);

      // (d) 힌트 수
      if (row.hints < 0 || row.hints > MAX_HINTS) {
        outOfRangeHintCount++;
        add({ kind: "hint_range", studentIndex: si, detail: `${who}: ${row.step}단계 힌트 수가 ${row.hints}회예요 (0~${MAX_HINTS}회 범위 밖).` });
      }

      if (row.verdict !== "pass") continue;

      // (b) 답 없이 통과
      if (EMPTY_ANSWER.test(row.answer.trim())) {
        emptyPassCount++;
        add({ kind: "empty_pass", studentIndex: si, detail: `${who}: ${row.step}단계가 답 없이 통과로 적혀 있어요.` });
        continue;
      }

      // (c) 값형 단계인데 기대 답과 다른 답으로 통과
      const step = steps[row.step - 1];
      const expectedNorm = expectedNorms[row.step - 1];
      if (step && expectedNorm && !answerMatches(row.answer, step, expectedNorm)) {
        answerMismatchCount++;
        add({
          kind: "answer_mismatch",
          studentIndex: si,
          detail: `${who}: ${row.step}단계 답 "${row.answer}"이(가) 기대 답 "${step.expected}"과 달라 보이는데 통과로 적혀 있어요.`,
        });
      }
    }
  });

  // (e) 복붙 중복: 정답·힌트 수만 같은 기록은 학생끼리 자연스럽게 겹치므로 증거로 보지 않습니다.
  //     오답 흔적(미통과 답, "오답 → 정답", 값형 단계의 다른 답)이 2칸 이상 있는 기록만 비교합니다.
  const offAnswer = (r: RecordRow) => {
    if (EMPTY_ANSWER.test(r.answer.trim())) return false;
    const step = steps[r.step - 1];
    if (!step) return true;
    if (ARROW.test(r.answer) && !ARROW.test(step.expected ?? "")) return true;
    if (r.verdict === "fail") return true;
    const expectedNorm = expectedNorms[r.step - 1];
    // 서술형 단계는 표현이 달라도 오답이라 단정할 수 없어 세지 않습니다.
    return expectedNorm ? !answerMatches(r.answer, step, expectedNorm) : false;
  };
  const distinctive = (record: StudentRecord) => record.filter(offAnswer).length >= 2;
  const groups = new Map<string, number[]>();
  records.forEach((record, si) => {
    if (record.length < 2) return;
    if (!record.some((r) => !EMPTY_ANSWER.test(r.answer.trim()))) return;
    if (!distinctive(record)) return;
    const key = signature(record);
    groups.set(key, [...(groups.get(key) ?? []), si]);
  });
  const duplicateGroups: RecordAudit["duplicateGroups"] = [];
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const first = records[members[0]];
    const sample = first.map((r) => `${r.step}단계 ${r.answer || "-"}`).join(" / ");
    duplicateGroups.push({ count: members.length, sample });
    add({
      kind: "duplicate",
      studentIndex: members[0],
      detail: `학생 ${members.map((i) => i + 1).join(", ")}: 답·판정·힌트 수가 모두 같은 기록이에요 (복붙 의심 ${members.length}명).`,
    });
  }

  return {
    totalFlags: stepMismatchCount + emptyPassCount + answerMismatchCount + outOfRangeHintCount + duplicateGroups.length,
    stepMismatchCount,
    emptyPassCount,
    answerMismatchCount,
    outOfRangeHintCount,
    duplicateGroups,
    issues,
  };
}
