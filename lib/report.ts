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
      hints: Number(cells[at + 1]?.match(/\d+/)?.[0] ?? 0),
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

export function reportMarkdown(title: string, report: ClassReport): string {
  const reteach = report.reteach.length
    ? report.reteach.map((s) => `- ${s.concept}: 답한 ${s.attempted}명 중 ${s.helped + s.failed}명이 막힘 (${percent(s.struggleRate)})\n  - 수업 끝 5분 확인 질문: ${s.question}`).join("\n")
    : "- 기준(답한 학생의 40% 이상)을 넘은 개념이 없습니다.";
  const rows = report.steps
    .map((s) => `| ${s.step} | ${s.concept} | ${s.attempted} | ${s.clean} | ${s.helped} | ${s.failed} | ${s.skipped} | ${s.notReached} | ${s.attempted ? percent(s.struggleRate) : "-"} |`)
    .join("\n");
  return `# ${title} · 수업 뒤 이해도 보고서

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
