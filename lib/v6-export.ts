// v6 선수 개념 튜터용 교수자 설계서 · 학생 학습 가이드 PDF 저장 및 파일 내려받기 유틸.
import { V6_NOTICE, type Built, type Form, type V6ExportSections } from "./v6-types";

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
<h2>${num++}. 선수 개념 및 과제 단계표</h2>
<table>
  <thead><tr><th class="num">단계</th><th>구분 · 개념</th><th>학생에게 할 질문</th><th>기대 답 / 기초 질문</th></tr></thead>
  <tbody>
    ${plan.steps
      .map((s, i) => {
        const isTask = s.kind === "task";
        const label = isTask ? "★ 과제" : s.concept || s.goal || `${i + 1}단계`;
        const extra = [
          s.expected ? `기대 답: ${s.expected}` : "",
          s.foundation?.question ? `기초 질문: ${s.foundation.question}` : "",
        ]
          .filter(Boolean)
          .join("\n");
        return `<tr class="${isTask ? "task-row" : ""}">
          <td class="num">${isTask ? "★" : i + 1}</td>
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
    "모든 단계를 마치면 “내 풀이 기록 보여 줘”로 학습 기록을 정리해 과제와 함께 제출할 수 있습니다.",
  ];

  const body = `${cover(data, "SNOW 튜터랩 · 학생 배부용 학습 가이드", `${data.title} — AI 튜터와 함께 풀기`)}
<section>
<h2>과제 안내</h2>
<div class="quote">${esc(form.problem)}</div>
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
<p class="note">아래 개념을 스스로 설명할 수 있는지 확인해 보세요. 정답은 포함되어 있지 않습니다.</p>
<table><thead><tr><th class="num">번호</th><th>먼저 알아야 할 개념</th><th>스스로 던질 질문</th><th class="num">확인</th></tr></thead><tbody>
${concepts
  .map(
    (s, i) =>
      `<tr><td class="num">${i + 1}</td><td>${esc(s.concept || s.goal || `${i + 1}단계`)}</td><td>${esc(s.question)}</td><td class="num"><span class="check"></span></td></tr>`,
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
  .map((s, i) => `| ${s.kind === "task" ? "★" : i + 1} | ${mdCell(s.kind === "task" ? "과제" : s.concept || s.goal || "")} | ${mdCell(s.question)} | ${mdCell(s.expected)} | ${mdCell(s.foundation?.question || "-")} |`)
  .join("\n")}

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
