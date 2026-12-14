// v6 선수 개념 튜터용 교수자 설계서 · 학생 학습 가이드 PDF 저장 및 파일 내려받기 유틸.
import { splitAnswerLines } from "./answer-lines";
import { resolveCriteria } from "./criteria";
import { SMALL_SAMPLE, type ClassReport, type StepStat } from "./report";
import { V6_NOTICE, type Built, type Form, type PlanStep, type V6ExportSections } from "./v6-types";

export type V6ExportPayload = {
  courseName: string;
  title: string;
  version: string;
  form: Form;
  built: Built;
};

export function downloadText(name: string, text: string, mime = "text/markdown"): void {
  const type = mime.includes("charset") ? mime : `${mime};charset=utf-8`;
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function openPrintHtml(html: string): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("tabindex", "-1");
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;";
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    const doc = win?.document;
    if (!win || !doc) throw new Error("iframe 문서를 열 수 없습니다.");
    doc.open();
    doc.write(html);
    doc.close();

    let printed = false;
    const cleanup = () => setTimeout(() => frame.remove(), 1000);
    const doPrint = () => {
      if (printed) return;
      printed = true;
      try {
        win.focus();
        win.addEventListener("afterprint", cleanup, { once: true });
        win.print();
        setTimeout(() => frame.parentNode && frame.remove(), 60_000);
      } catch {
        frame.remove();
        printViaWindow(html);
      }
    };
    const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
    if (doc.readyState === "complete") {
      (fonts?.ready ?? Promise.resolve()).then(() => setTimeout(doPrint, 150), () => setTimeout(doPrint, 150));
    } else {
      frame.addEventListener("load", () => setTimeout(doPrint, 150), { once: true });
      setTimeout(doPrint, 1500);
    }
    return true;
  } catch {
    return printViaWindow(html);
  }
}

function printViaWindow(html: string): boolean {
  try {
    const w = window.open("", "_blank");
    if (!w) return false;
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => {
      try {
        w.print();
      } catch {}
    }, 400);
    return true;
  } catch {
    return false;
  }
}

const esc = (v: unknown): string =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const mdCell = (v: unknown) => String(v ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");
const nowKo = () => new Date().toLocaleString("ko-KR");
const listHtml = (items: string[], empty = "없음") =>
  items.length ? `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="note">${esc(empty)}</p>`;

const PRINT_CSS = `
@page { size: A4; margin: 16mm 14mm 18mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: "Pretendard", "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", "맑은 고딕", sans-serif;
  color: #1f2430; font-size: 10.5pt; line-height: 1.6; word-break: keep-all; overflow-wrap: anywhere;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #fff;
}
.doc { max-width: 182mm; margin: 0 auto; padding: 8mm 0; }
h1 { font-size: 19pt; margin: 0 0 4px; line-height: 1.3; }
h2 { font-size: 13pt; margin: 20px 0 8px; padding-bottom: 4px; border-bottom: 2px solid #12389a; color: #12389a; break-after: avoid; page-break-after: avoid; }
h3 { font-size: 10.8pt; margin: 12px 0 6px; break-after: avoid; page-break-after: avoid; }
p { margin: 4px 0 8px; }
ul, ol { margin: 4px 0 8px; padding-left: 20px; }
li { margin: 2px 0; }
.cover { border: 1px solid #d5dbe8; border-left: 6px solid #12389a; border-radius: 6px; padding: 14px 18px; margin-bottom: 14px; background: #f6f8fc; }
.eyebrow { font-size: 9pt; letter-spacing: .04em; color: #12389a; font-weight: 700; margin-bottom: 4px; }
.meta { display: grid; grid-template-columns: max-content 1fr; gap: 2px 12px; font-size: 9.5pt; color: #444b5a; margin-top: 8px; }
.meta dt { font-weight: 700; color: #2d3445; }
.meta dd { margin: 0; }
table { width: 100%; border-collapse: collapse; margin: 6px 0 12px; font-size: 9.5pt; }
th, td { border: 1px solid #ccd3e0; padding: 6px 8px; text-align: left; vertical-align: top; }
th { background: #eef2f9; font-weight: 700; }
thead { display: table-header-group; }
tr, .card, .q-card, .ok-box { break-inside: avoid; page-break-inside: avoid; }
.num { text-align: center; white-space: nowrap; }
.task-row { background: #f3f6ff; font-weight: 600; }
.ok-box { border: 1px solid #c3e4d0; background: #e8f6ee; color: #136c3a; border-radius: 6px; padding: 8px 12px; font-size: 9.5pt; font-weight: 600; margin: 8px 0; }
.quote { border-left: 3px solid #ccd3e0; padding: 8px 12px; color: #2d3445; background: #f8f9fb; white-space: pre-wrap; margin: 6px 0; }
pre { white-space: pre-wrap; word-break: break-word; font-family: "D2Coding", "Menlo", "Consolas", monospace; font-size: 8.8pt; background: #f6f7f9; border: 1px solid #e1e5ec; border-radius: 4px; padding: 10px 12px; margin: 6px 0; }
.q-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 6px 0 10px; }
.q-card { border: 1px solid #c8d4ef; background: #f4f7fe; border-radius: 8px; padding: 8px 12px; }
.q-card b { color: #12389a; margin-right: 6px; }
.note { font-size: 9pt; color: #5a6275; }
.warn { border: 1px solid #f2d48a; background: #fff9e6; border-radius: 6px; padding: 8px 12px; margin: 10px 0; font-size: 9.5pt; }
.check { display: inline-block; width: 11px; height: 11px; border: 1.4px solid #5a6275; border-radius: 2px; vertical-align: -1px; }
footer.doc-foot { margin-top: 18px; padding-top: 6px; border-top: 1px solid #e1e5ec; font-size: 8.5pt; color: #7a8193; }
.page-break { break-before: page; page-break-before: always; }
@media screen { body { background: #eef0f4; } .doc { background: #fff; padding: 14mm; margin: 12px auto; box-shadow: 0 2px 10px rgba(0,0,0,.08); } }
@media print { .doc { padding: 0; } }
`;

const htmlDoc = (title: string, body: string) => `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${PRINT_CSS}</style>
</head>
<body>
<main class="doc">
${body}
</main>
</body>
</html>`;

function cover(data: V6ExportPayload, eyebrow: string, heading: string) {
  const rows: [string, string][] = [
    ["과목", data.courseName],
    ["과제", data.title],
    ["버전", data.version],
    ["작성 일시", nowKo()],
  ];
  return `<header class="cover">
  <div class="eyebrow">${esc(eyebrow)}</div>
  <h1>${esc(heading)}</h1>
  <dl class="meta">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
</header>`;
}

export function buildProfessorDesignHtml(data: V6ExportPayload, sections: V6ExportSections): string {
  const { built, form } = data;
  const plan = built.plans[0];
  const check = built.checks.find((c) => c.no === plan?.no);
  const notice = built.notice?.trim() || V6_NOTICE;
  const parts: string[] = [];
  let num = 1;

  parts.push(cover(data, "SNOW 튜터랩 · 교수자용 설계서", `${data.title} — 선수 개념 튜터 설계서`));

  if (sections.summary) {
    parts.push(`<section>
<h2>${num++}. 과제 정보 및 검산 확인</h2>
<div class="quote">${esc(form.problem)}</div>
<table><tbody>
  <tr><th style="width:130px">최종 답 공개 정책</th><td>${form.revealAfter ? "모든 개념과 과제를 마친 뒤 정답 확인 허용" : "정답 비공개 (질문과 힌트로만 안내)"}</td></tr>
  ${form.confusing.trim() ? `<tr><th>자주 헷갈리는 점</th><td>${esc(form.confusing)}</td></tr>` : ""}
  ${built.mock ? `<tr><th>생성 모드</th><td>모의 응답 (실제 모델 출력 아님)</td></tr>` : ""}
</tbody></table>
${
  check
    ? `<div class="ok-box">검산 결과 · 정답 ${esc(check.final_answer)} (${esc(check.status === "ok" ? (check.given_answer ? "교수 정답과 일치" : "튜터랩 자체 검산 일치") : check.note || check.status)})</div>`
    : ""
}
</section>`);
  }

  if (sections.conceptSteps && plan) {
    parts.push(`<section>
<h2>${num++}. 교수자 채점 기준</h2>
<p class="note">제출물에서 확인할 근거입니다. 학습 기록과 힌트 사용 횟수는 성적에 반영하지 않습니다.</p>
<table>
  <thead><tr><th style="width:23%">개념</th><th>확인할 기준</th></tr></thead>
  <tbody>${resolveCriteria(plan.steps, built.criteria).map((row, i) => {
    const step = plan.steps[i];
    const name = step.kind === "task" ? "최종 과제" : step.concept || "개념";
    return `<tr><td>${i + 1}. ${esc(name)}</td><td style="white-space:pre-wrap">${esc(row.text)}</td></tr>`;
  }).join("")}</tbody>
</table>
</section>
<section>
<h2>${num++}. 선수 개념 및 과제 단계표</h2>
<table>
  <thead><tr><th class="num">단계</th><th>구분 · 개념</th><th>학생에게 할 질문</th><th>기대 답 / 기초 질문</th></tr></thead>
  <tbody>
    ${plan.steps
      .map((s, i) => {
        const isTask = s.kind === "task";
        const label = isTask ? "과제" : s.concept || s.goal || `${i + 1}단계`;
        const extra = [
          s.expected ? `기대 답: ${s.expected}` : "",
          s.foundation?.question ? `기초 질문: ${s.foundation.question}` : "",
        ]
          .filter(Boolean)
          .join("\n");
        return `<tr class="${isTask ? "task-row" : ""}">
          <td class="num">${i + 1}</td>
          <td>${esc(label)}</td>
          <td>${esc(s.question)}</td>
          <td style="white-space:pre-wrap">${esc(extra || "-")}</td>
        </tr>`;
      })
      .join("")}
  </tbody>
</table>
${built.extraRules?.length ? `<h3>교수자 보완 규칙</h3>${listHtml(built.extraRules)}` : ""}
</section>`);
  }

  if (sections.systemPrompt) {
    parts.push(`<section class="page-break">
<h2>${num++}. 시스템 프롬프트 전문</h2>
<pre>${esc(built.systemPrompt)}</pre>
</section>`);
  }

  if (sections.studioGuide) {
    parts.push(`<section>
<h2>${num++}. SNOWCHAT 스튜디오 적용 방법</h2>
<ol>
  <li>SNOWCHAT 스튜디오 › 새 챗봇 › 직접 만들기를 엽니다.</li>
  <li>동작 탭의 ‘프롬프트’ 칸에 시스템 프롬프트 전문을 그대로 붙여넣습니다.</li>
  <li>프로필 탭의 ‘추천 질문’ 칸에 아래 질문을 한 줄에 하나씩 넣습니다.</li>
  <li>공유 › 공개 링크를 복사해 학생 공지 문안과 함께 LMS에 게시합니다.</li>
</ol>
<h3>추천 질문</h3>
${listHtml(built.suggested)}
</section>`);
  }

  if (sections.studentNotice) {
    parts.push(`<section>
<h2>${num++}. 학생 공지 문안</h2>
<div class="quote">${esc(notice)}</div>
</section>`);
  }

  parts.push(`<footer class="doc-foot">SNOW 튜터랩에서 생성 · ${esc(nowKo())}</footer>`);
  return htmlDoc(`${data.title} 튜터 설계서`, parts.join("\n"));
}

// 학생 배부용 1~2쪽 학습 가이드 (정답·기대 답·시스템 프롬프트 제외!)
export function buildStudentGuideHtml(data: V6ExportPayload): string {
  const { built, form } = data;
  const plan = built.plans[0];
  const notice = built.notice?.trim() || V6_NOTICE;
  const concepts = plan ? plan.steps.filter((s) => s.kind !== "task") : [];
  const rules = [
    "이 튜터는 정답을 바로 알려 주지 않고, 과제를 풀기 전에 알아야 할 개념부터 하나씩 확인합니다.",
    "개념 질문이 어렵다면 모른다고 솔직히 말해 주세요. 더 쉬운 기초 질문으로 내려가 차근차근 도와줍니다.",
    "막힐 때는 “지금 단계 힌트 줘”라고 물어보세요.",
    "풀이 기록표 아래에 생각을 바꾼 이유나 처음 판단을 유지한 근거를 한 줄로 적어 주세요.",
  ];

  const body = `${cover(data, "SNOW 튜터랩 · 학생 배부용 학습 가이드", `${data.title} — AI 튜터와 함께 풀기`)}
<section>
<h2>과제 안내</h2>
<div class="quote">${esc(splitAnswerLines(form.problem).problem)}</div>
<p>${esc(notice)}</p>
</section>
<section>
<h2>AI 튜터 사용 수칙</h2>
<ol>${rules.map((r) => `<li>${esc(r)}</li>`).join("")}</ol>
<div class="warn"><b>개인정보 주의</b> 이름, 학번, 연락처, 계정 비밀번호 등 개인정보는 튜터 대화에 입력하지 마세요.</div>
</section>
<section>
<h2>이렇게 시작해 보세요</h2>
${built.suggested.length ? `<div class="q-cards">${built.suggested.map((s, i) => `<div class="q-card"><b>Q${i + 1}</b>${esc(s)}</div>`).join("")}</div>` : `<p class="note">추천 질문이 없습니다.</p>`}
</section>
${
  concepts.length
    ? `<section>
<h2>과제를 풀기 전 먼저 확인할 개념</h2>
<p class="note">각 개념을 과제에 어떻게 적용했는지 한 문장으로 적어 보세요. 단계별 질문은 튜터에서 확인합니다.</p>
<table><thead><tr><th class="num">번호</th><th>개념</th><th>내가 사용한 방법</th><th class="num">확인</th></tr></thead><tbody>
${concepts
  .map(
    (s, i) =>
      `<tr><td class="num">${i + 1}</td><td>${esc(s.concept || `${i + 1}단계`)}</td><td style="height:12mm"></td><td class="num"><span class="check"></span></td></tr>`,
  )
  .join("")}
</tbody></table>
</section>`
    : ""
}
<footer class="doc-foot">${esc(data.courseName)} · ${esc(data.title)} · SNOW 튜터랩 학생 학습 가이드</footer>`;
  return htmlDoc(`${data.title} 학생 학습 가이드`, body);
}

export function buildDesignBundleMarkdown(data: V6ExportPayload): string {
  const { built, form } = data;
  const plan = built.plans[0];
  const check = built.checks.find((c) => c.no === plan?.no);
  const notice = built.notice?.trim() || V6_NOTICE;
  return `# 선수 개념 튜터 설계서 (${data.version}) — ${data.courseName} / ${data.title}

> 생성: ${nowKo()} · SNOW 튜터랩${built.mock ? " (모의 응답)" : ""}

## 1. 과제 문항
${form.problem}
${check ? `\n- 검산 정답: **${check.final_answer}** (${check.status})` : ""}

## 2. 선수 개념 및 과제 단계표
| 단계 | 구분·개념 | 학생에게 할 질문 | 기대 답 | 기초 질문 |
|---|---|---|---|---|
${(plan?.steps ?? [])
  .map((s, i) => `| ${i + 1} | ${mdCell(s.kind === "task" ? "과제" : s.concept || s.goal || "")} | ${mdCell(s.question)} | ${mdCell(s.expected)} | ${mdCell(s.foundation?.question || "-")} |`)
  .join("\n")}

### 교수자 채점 기준
${resolveCriteria(plan?.steps ?? [], built.criteria).map((row, i) => `${i + 1}. ${mdCell(row.text)}`).join("\n")}

## 3. 시스템 프롬프트
\`\`\`text
${built.systemPrompt}
\`\`\`

## 4. 추천 질문
${built.suggested.map((s) => `- ${s}`).join("\n")}
${built.extraRules?.length ? `\n## 5. 교수자 보완 규칙\n${built.extraRules.map((r) => `- ${r}`).join("\n")}\n` : ""}
## 학생 공지 문안
${notice}
`;
}

export function buildStudioCopyText(built: Built): string {
  return `[프롬프트 (동작 탭)]
${built.systemPrompt}

[추천 질문 (프로필 탭)]
${built.suggested.join("\n")}

[학생 공지 문안]
${built.notice?.trim() || V6_NOTICE}
`;
}

// ---------- 막힌 개념 5분 복습지 (1쪽 학생 배부용 · 2쪽 교수자용 해설) ----------

export type ReteachWorksheetPayload = {
  title: string;
  courseName?: string;
  report: ClassReport;
  steps: PlanStep[];
};

const RETEACH_CSS = `
.rt-intro { font-size: 9.5pt; color: #444b5a; margin: 0 0 10px; }
.rt-card { border: 1px solid #c8d4ef; border-radius: 8px; padding: 10px 14px 12px; margin: 0 0 12px; break-inside: avoid; page-break-inside: avoid; }
.rt-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; margin-bottom: 6px; }
.rt-head h3 { margin: 0; color: #12389a; }
.rt-rate { font-size: 9pt; font-weight: 700; color: #8a4b00; background: #fff4e0; border: 1px solid #f2d48a; border-radius: 999px; padding: 1px 9px; white-space: nowrap; }
.rt-q { font-weight: 600; margin: 4px 0 8px; }
.rt-q b { color: #12389a; margin-right: 4px; }
.rt-found { border: 1px dashed #e0b44a; background: #fffbf0; border-radius: 6px; padding: 6px 10px; font-size: 9.5pt; margin: 6px 0; }
.rt-caution { font-size: 9pt; color: #8a2a22; margin: 6px 0; }
.rt-answer { height: 72px; border: 1px solid #d5dbe8; border-radius: 6px; margin-top: 8px; position: relative; background: repeating-linear-gradient(to bottom, transparent 0, transparent 23px, #eef1f6 23px, #eef1f6 24px); }
.rt-answer span { position: absolute; top: 4px; left: 8px; font-size: 8pt; color: #9aa1b2; background: #fff; padding: 0 4px; }
.rt-summary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 6px 0 10px; }
.rt-summary div { border: 1px solid #d5dbe8; border-radius: 6px; padding: 6px 10px; background: #f6f8fc; }
.rt-summary b { display: block; font-size: 14pt; color: #12389a; line-height: 1.2; }
.rt-summary span { font-size: 8.5pt; color: #5a6275; }
.rt-hot { background: #fff4e0; }
.rt-guide { border: 1px solid #d5dbe8; border-left: 4px solid #12389a; border-radius: 6px; padding: 8px 12px; margin: 0 0 10px; break-inside: avoid; page-break-inside: avoid; }
.rt-guide h3 { margin-top: 2px; }
.rt-guide dl { display: grid; grid-template-columns: 92px 1fr; gap: 3px 10px; margin: 4px 0 6px; font-size: 9.5pt; }
.rt-guide dt { font-weight: 700; color: #2d3445; }
.rt-guide dd { margin: 0; }
.rt-tips { margin: 4px 0 0; font-size: 9.5pt; }
`;

// report.reteach가 있으면 그대로, 없으면 답한 학생이 있는 단계 중 막힘 비율 상위 2개를 쓴다.
function reteachTargets(report: ClassReport): StepStat[] {
  if (report.reteach.length) return report.reteach;
  return report.steps
    .filter((s) => s.attempted > 0)
    .sort((a, b) => b.struggleRate - a.struggleRate || a.step - b.step)
    .slice(0, 2);
}

const ratePct = (s: StepStat) => `${Math.round(s.struggleRate * 100)}%`;
const stuckCount = (s: StepStat) => s.helped + s.failed;

export function buildReteachWorksheetHtml(data: ReteachWorksheetPayload): string {
  const { report, steps } = data;
  const targets = reteachTargets(report);
  const fromThreshold = report.reteach.length > 0;
  const planOf = (s: StepStat): PlanStep | undefined => steps[s.step - 1];
  const metaRows: [string, string][] = [
    ["과제", data.title],
    ...(data.courseName ? ([["과목", data.courseName]] as [string, string][]) : []),
    ["작성 일시", nowKo()],
  ];

  // ----- 1쪽: 학생 배부용 (정답·기대 답 미포함) -----
  const studentCards = targets.length
    ? targets
        .map((s, i) => {
          const found = planOf(s)?.foundation?.question?.trim();
          const wrongs = s.wrongAnswers.map((w) => w.answer).filter(Boolean);
          return `<section class="rt-card">
  <div class="rt-head">
    <h3>${i + 1}. ${esc(s.concept)}</h3>
    <span class="rt-rate">학급 막힘 비율 ${esc(ratePct(s))} (${esc(stuckCount(s))}/${esc(s.attempted)}명)</span>
  </div>
  <p class="rt-q"><b>Q.</b>${esc(s.question)}</p>
  ${found ? `<div class="rt-found"><b>어렵다면 이 기초 질문부터 먼저 답해 보세요:</b> ${esc(found)}</div>` : ""}
  ${wrongs.length ? `<p class="rt-caution">주의: 수업에서 자주 나온 오답 표현 — ${wrongs.map((w) => `“${esc(w)}”`).join(", ")}. 왜 맞지 않는지도 생각해 보세요.</p>` : ""}
  <div class="rt-answer"><span>내 답과 이유</span></div>
</section>`;
        })
        .join("\n")
    : `<p class="note">아직 보강할 개념을 고를 풀이 기록이 없습니다.</p>`;

  const page1 = `<header class="cover">
  <div class="eyebrow">SNOW 튜터랩 · 다음 수업 5분 핵심 복습지</div>
  <h1>${esc(data.title)} — 5분 핵심 복습</h1>
  <dl class="meta">${metaRows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
</header>
<p class="rt-intro">지난 과제에서 많은 학생이 막혔던 개념입니다. 교재나 노트를 보지 말고 5분 안에 스스로 답해 보세요. 정답은 수업에서 함께 확인합니다.</p>
${studentCards}
<footer class="doc-foot">이 복습지에는 이름·학번 등 개인정보를 적지 마세요. 점수와 무관한 학습 확인용입니다. · ${esc(data.courseName || "")} ${esc(data.title)}</footer>`;

  // ----- 2쪽: 교수자용 5분 해설 가이드 -----
  const targetSteps = new Set(targets.map((s) => s.step));
  const tableRows = report.steps
    .map(
      (s) => `<tr class="${targetSteps.has(s.step) ? "rt-hot" : s.isTask ? "task-row" : ""}">
  <td class="num">${s.isTask ? "과제" : esc(s.step)}</td><td>${esc(s.concept)}</td>
  <td class="num">${esc(s.attempted)}</td><td class="num">${esc(s.clean)}</td><td class="num">${esc(s.helped)}</td>
  <td class="num">${esc(s.failed)}</td><td class="num">${esc(s.notReached)}</td>
  <td class="num"><b>${s.attempted ? esc(ratePct(s)) : "-"}</b></td>
</tr>`,
    )
    .join("");

  const guides = targets
    .map((s, i) => {
      const plan = planOf(s);
      const f = plan?.foundation;
      const wrongs = s.wrongAnswers.length
        ? s.wrongAnswers.map((w) => `“${esc(w.answer)}” ${esc(w.count)}명`).join(", ")
        : "기록된 오답 없음";
      const tips = [
        f?.question?.trim()
          ? `기초 질문(“${esc(f.question)}”)을 먼저 던져 1분 안에 손을 들게 하고, 답을 확인한 뒤 본 질문으로 올라갑니다.`
          : `본 질문을 바로 던지기 전에 이 개념의 정의를 학생 말로 한 문장씩 말하게 합니다.`,
        s.wrongAnswers.length
          ? `가장 많이 나온 오답(“${esc(s.wrongAnswers[0].answer)}”)을 칠판에 적고, 어디서 어긋났는지 학생이 찾게 합니다.`
          : `학생 두세 명의 답을 들어 보고 서로 다른 답을 비교하게 합니다.`,
        `마지막 1분은 복습지 ${i + 1}번 답안 칸을 고쳐 쓰게 하고 기대 답과 맞춰 봅니다.`,
      ];
      return `<section class="rt-guide">
  <h3>${i + 1}. ${esc(s.concept)} <span class="note">막힘 ${esc(ratePct(s))} · 답한 ${esc(s.attempted)}명 중 ${esc(stuckCount(s))}명 (도움받고 통과 ${esc(s.helped)} · 미통과 ${esc(s.failed)})</span></h3>
  <dl>
    <dt>핵심 질문</dt><dd>${esc(s.question)}</dd>
    <dt>기대 답</dt><dd>${esc(plan?.expected || "-")}</dd>
    ${f?.question?.trim() ? `<dt>기초 질문</dt><dd>${esc(f.question)}</dd><dt>기초 기대 답</dt><dd>${esc(f.expected || "-")}</dd>` : ""}
    <dt>자주 나온 오답</dt><dd>${wrongs}</dd>
  </dl>
  <b class="note">5분 수업 진행 팁</b>
  <ol class="rt-tips">${tips.map((t) => `<li>${t}</li>`).join("")}</ol>
</section>`;
    })
    .join("\n");

  const page2 = `<section class="page-break">
<header class="cover">
  <div class="eyebrow">SNOW 튜터랩 · 교수자용 5분 해설 가이드 (학생 배부 금지)</div>
  <h1>${esc(data.title)} — 보강 수업 가이드</h1>
</header>
<h2>학급 전체 요약</h2>
<div class="rt-summary">
  <div><b>${esc(report.students)}건</b><span>풀이 기록</span></div>
  <div><b>${esc(report.unfinished)}건</b><span>끝까지 가지 못한 기록</span></div>
  <div><b>${esc(targets.length)}개</b><span>보강 개념${fromThreshold ? " (막힘 40% 이상)" : " (막힘 비율 상위)"}</span></div>
</div>
${report.students < SMALL_SAMPLE ? `<div class="warn">풀이 기록이 ${esc(report.students)}건으로 적어 비율이 크게 흔들릴 수 있습니다. 참고용으로만 보세요.</div>` : ""}
${report.unknownRows ? `<p class="note">이 튜터의 단계 수를 벗어난 행 ${esc(report.unknownRows)}개는 집계에서 뺐습니다.</p>` : ""}
<table>
  <thead><tr><th class="num">단계</th><th>개념</th><th class="num">답한 학생</th><th class="num">도움 없이 통과</th><th class="num">도움받고 통과</th><th class="num">미통과</th><th class="num">미도달</th><th class="num">막힘 비율</th></tr></thead>
  <tbody>${tableRows}</tbody>
</table>
<p class="note">막힘 = 힌트나 기초 질문을 썼거나 통과하지 못한 경우. 색칠한 행이 복습지에 들어간 개념입니다.</p>
<h2>개념별 5분 해설</h2>
${guides || `<p class="note">보강할 개념이 없습니다.</p>`}
<footer class="doc-foot">풀이 기록은 튜터가 작성한 참고 자료이며 채점 자료로 사용하지 않습니다. · SNOW 튜터랩 · ${esc(nowKo())}</footer>
</section>`;

  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`${data.title} 5분 핵심 복습지`)}</title>
<style>${PRINT_CSS}${RETEACH_CSS}</style>
</head>
<body>
<main class="doc">
${page1}
${page2}
</main>
</body>
</html>`;
}
