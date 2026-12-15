"use client";

// 수업 뒤 이해도 보고서: 학생이 낸 풀이 기록을 붙여 넣으면 개념별 막힘 비율을 코드로 셉니다.
// 붙여 넣은 내용은 이 화면에서만 계산하고 저장하거나 모델에 보내지 않습니다.
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowRight, ClipboardList, Download, FileDown, FileUp, Info, RotateCcw, ShieldAlert, ShieldCheck, ShieldX, Upload, Users } from "lucide-react";
import type { SignatureVerifySummary } from "@/lib/record-signature";
import type { Material } from "@/lib/types";
import { buildReteachWorksheetHtml, downloadText, openPrintHtml } from "@/lib/v6-export";
import {
  RETEACH_THRESHOLD,
  SMALL_SAMPLE,
  auditStudentRecords,
  buildReport,
  extractRecordsFromCsv,
  generateSampleClassRecords,
  parseRecords,
  percent,
  reportMarkdown,
  reviewPrompt,
  type StepStat,
} from "@/lib/report";
import type { PlanStep } from "@/lib/v6-types";

const accessCode = () => {
  try {
    return localStorage.getItem("tutorlab-code") || "";
  } catch {
    return "";
  }
};

const PLACEHOLDER = `학생들이 낸 풀이 기록 표를 이어서 붙여 넣으세요. 예)
| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |
| 1 | 2 | 통과 | 0 |
| 2 | 5 → 6 | 통과 | 1 |`;

export type ClassReportProps = {
  previewRecord?: string;
  title: string;
  courseName?: string;
  steps: PlanStep[];
  busy?: string;
  onCreateFollowupTutor?: (targets: StepStat[]) => void;
  onReportReady?: (ready: boolean) => void;
};

const SAMPLE_COUNT = 20;
const ICON = { strokeWidth: 1.85, "aria-hidden": true } as const;

export default function ClassReport({ title, courseName, steps, busy, onCreateFollowupTutor, previewRecord, onReportReady }: ClassReportProps) {
  const [text, setText] = useState("");
  const [demoMode, setDemoMode] = useState<false | "class" | "preview">(false);
  const source = demoMode === "class" ? `시연용 가상 학급 ${SAMPLE_COUNT}명` : demoMode === "preview" ? "학생 미리보기 1건" : "";
  const [printNote, setPrintNote] = useState("");
  const [importNote, setImportNote] = useState("");
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [sigSummary, setSigSummary] = useState<SignatureVerifySummary | null>(null);
  const [sigBusy, setSigBusy] = useState(false);
  const records = useMemo(() => parseRecords(text), [text]);
  const report = useMemo(() => buildReport(records, steps), [records, steps]);
  const audit = useMemo(() => auditStudentRecords(records, steps), [records, steps]);
  const hasReport = report.students > 0;
  const hasSignedTag = /\[검증코드:/.test(text);
  const onReportReadyRef = useRef(onReportReady);
  onReportReadyRef.current = onReportReady;
  useEffect(() => {
    onReportReadyRef.current?.(hasReport);
  }, [hasReport]);

  // 풀이 기록에 [검증코드: ...]가 있으면 서버에서 Zero-DB HMAC 서명·변조·코드 중복을 실시간 확인합니다.
  useEffect(() => {
    if (!hasReport || !hasSignedTag) {
      setSigSummary(null);
      setSigBusy(false);
      return;
    }
    const ctrl = new AbortController();
    setSigBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/verify-records", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-access-code": accessCode() },
          body: JSON.stringify({ text }),
          signal: ctrl.signal,
        });
        if (!res.ok) {
          setSigSummary(null);
          return;
        }
        const data = (await res.json()) as SignatureVerifySummary;
        if (!ctrl.signal.aborted) setSigSummary(data);
      } catch {
        if (!ctrl.signal.aborted) setSigSummary(null);
      } finally {
        if (!ctrl.signal.aborted) setSigBusy(false);
      }
    }, 220);
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [text, hasReport, hasSignedTag]);
  // 기준을 넘은 개념이 없으면 막힘 비율이 높은 순으로 2개를 보강 대상으로 잡습니다.
  const targets = useMemo(
    () =>
      report.reteach.length > 0
        ? report.reteach
        : report.steps
            .filter((s) => s.attempted > 0)
            .sort((a, b) => b.struggleRate - a.struggleRate)
            .slice(0, 2),
    [report],
  );

  const loadSample = () => {
    setText(generateSampleClassRecords(steps, SAMPLE_COUNT));
    setDemoMode("class");
    setPrintNote("");
  };

  const printWorksheet = () => {
    const ok = openPrintHtml(buildReteachWorksheetHtml({ title, courseName, report, steps, source }));
    setPrintNote(ok ? "인쇄 창에서 대상을 ‘PDF로 저장’으로 고르면 복습지가 저장됩니다." : "인쇄 창을 열지 못했어요. 팝업 차단을 확인해 주세요.");
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length || importing) return;
    setImporting(true);
    setImportNote("");
    try {
      const list = Array.from(files);
      const chunks: string[] = [];
      const skipped: string[] = [];
      const pdfs: File[] = [];

      for (const f of list) {
        if (/\.pdf$/i.test(f.name)) {
          pdfs.push(f);
        } else if (/\.csv$/i.test(f.name)) {
          const extracted = extractRecordsFromCsv(await f.text());
          if (extracted) chunks.push(extracted);
          else skipped.push(`${f.name}(풀이 기록 표 없음)`);
        } else if (/\.(txt|md)$/i.test(f.name)) {
          const body = (await f.text()).trim();
          if (body) chunks.push(`| 단계 | 학생 답 | 판정 |\n${body}`);
          else skipped.push(`${f.name}(빈 파일)`);
        } else {
          skipped.push(`${f.name}(지원 형식: .txt .md .csv .pdf)`);
        }
      }

      if (pdfs.length) {
        const body = new FormData();
        pdfs.forEach((f) => body.append("files", f));
        const send = () => fetch("/api/parse", { method: "POST", body, headers: { "x-access-code": accessCode() } });
        let res = await send();
        if (res.status === 401) {
          const input = window.prompt("접속 코드를 입력해 주세요.");
          if (input) {
            try {
              localStorage.setItem("tutorlab-code", input.trim());
            } catch {}
            res = await send();
          }
        }
        if (res.status === 413) throw new Error("배포 환경에서는 파일 합계 4MB까지 올릴 수 있습니다. PDF를 나눠 올려 주세요.");
        const data = (await res.json().catch(() => ({}))) as { materials?: Material[]; skipped?: string[]; error?: string };
        if (!res.ok) throw new Error(data.error || "PDF 파일을 읽지 못했어요.");
        for (const m of data.materials ?? []) {
          const joined = m.pages.join("\n").trim();
          if (joined) chunks.push(`| 단계 | 학생 답 | 판정 |\n${joined}`);
        }
        if (data.skipped?.length) skipped.push(...data.skipped);
      }

      if (chunks.length) {
        // 시연 기록 위에 실제 파일을 섞지 않도록 예시는 비우고 실제 집계로 전환합니다.
        const wasDemo = Boolean(demoMode);
        setDemoMode(false);
        setText((prev) => [wasDemo ? "" : prev, ...chunks].filter(Boolean).join("\n\n"));
      }
      if (skipped.length) setImportNote(`제외됨: ${skipped.join(", ")}`);
    } catch (e) {
      setImportNote(e instanceof Error ? e.message : "파일을 불러오지 못했어요.");
    } finally {
      setImporting(false);
    }
  };

  return (
    <section className="card mt" id="report">
      <style>{REPORT_CSS}</style>
      <h2>학생들이 어디서 막혔는지 보기</h2>
      <p className="hint cr-line">
        <ClipboardList size={14} {...ICON} />
        <span>
          학생이 튜터에서 &ldquo;내 풀이 기록 보여 줘&rdquo;를 입력하고, 나온 표를 LMS 과제로 제출하면, 모아서 아래에 붙여 넣으세요. 이름·학번은 지우고 넣어 주세요.
        </span>
      </p>
      {demoMode && (
        <p className="banner cr-line" role="status">
          <Info size={14} {...ICON} />
          <span>
          {source}의 풀이 기록이에요(실제 학생 데이터 아님). 직접 붙여 넣거나 파일을 올리면 실제 집계로 전환돼요.
          </span>
        </p>
      )}
      <div
        className={`cr-drop${dragOver ? " over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void addFiles(e.dataTransfer.files);
        }}
      >
        <div className="cr-drop-info">
          <Upload size={15} {...ICON} />
          <span>
            <b>.csv(설문·LMS 내보내기) · .pdf · .txt · .md</b> 파일을 끌어다 놓거나 아래 버튼으로 여러 개 올리세요.
          </span>
        </div>
        <textarea
          rows={7}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setDemoMode(false);
          }}
          placeholder={PLACEHOLDER}
          aria-label="학생 풀이 기록"
        />
      </div>
      <div className="row gap mt-sm">
        <label className="chip">
          <FileUp size={14} {...ICON} />
          {importing ? "파일 읽는 중…" : "파일 여러 개 넣기 (.csv .pdf .txt .md)"}
          <input
            type="file"
            accept=".txt,.md,.csv,.pdf,text/plain,text/markdown,text/csv,application/pdf"
            multiple
            hidden
            disabled={importing}
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        {previewRecord && (!text || demoMode) && (
          <button type="button" className="chip" onClick={() => { setText(previewRecord); setDemoMode("preview"); setPrintNote(""); setImportNote(""); }}>
            <ClipboardList size={14} {...ICON} /> 체험 기록 1건 불러오기
          </button>
        )}
        <button type="button" className="chip strong" disabled={!steps.length || (!!text && !demoMode)} onClick={() => { setImportNote(""); loadSample(); }}>
          <Users size={14} {...ICON} />
          가상 학급 {SAMPLE_COUNT}명으로 체험
        </button>
        {text && (
          <button
            type="button"
            className="ghost"
            onClick={() => {
              setText("");
              setDemoMode(false);
              setPrintNote("");
              setImportNote("");
            }}
          >
            <RotateCcw size={14} {...ICON} />
            지우기
          </button>
        )}
      </div>

      {importNote && <p className="hint mt-sm cr-line"><AlertCircle size={14} {...ICON} /><span>{importNote}</span></p>}
      {!!text && !demoMode && <p className="hint mt-sm">예시로 바꾸려면 입력한 기록을 먼저 지워 주세요.</p>}
      {text.trim() && !report.students && <p className="hint mt cr-line"><AlertCircle size={14} {...ICON} /><span>풀이 기록 표를 찾지 못했어요. 단계·답·판정 칸이 있는 표를 붙여 넣어 주세요.</span></p>}

      {report.students > 0 && (
        <>
          {hasSignedTag && (sigSummary || sigBusy) && (
            <div
              className={`cr-sig mt-sm ${
                sigBusy
                  ? "checking"
                  : sigSummary && (sigSummary.tampered > 0 || sigSummary.duplicateCode > 0)
                    ? "bad"
                    : "ok"
              }`}
              role="status"
            >
              <div className="cr-audit-head">
                {sigBusy ? (
                  <Info size={15} {...ICON} />
                ) : sigSummary && (sigSummary.tampered > 0 || sigSummary.duplicateCode > 0) ? (
                  <ShieldX size={15} {...ICON} />
                ) : (
                  <ShieldCheck size={15} {...ICON} />
                )}
                <b>
                  {sigBusy
                    ? "HMAC 검증코드 확인 중…"
                    : sigSummary && (sigSummary.tampered > 0 || sigSummary.duplicateCode > 0)
                      ? `위변조·중복 서명 감지 (${sigSummary.tampered + sigSummary.duplicateCode}건)`
                      : `서버 발급 HMAC 서명 검증 통과 (${sigSummary?.verified ?? 0}/${sigSummary?.total ?? 0}건 원본 확인)`}
                </b>
                {!sigBusy && sigSummary && (
                  <span className="hint">
                    {[
                      sigSummary.verified > 0 && `원본 확인 ${sigSummary.verified}`,
                      sigSummary.tampered > 0 && `서명 불일치(변조 의심) ${sigSummary.tampered}`,
                      sigSummary.duplicateCode > 0 && `동일 코드 중복 ${sigSummary.duplicateCode}`,
                      sigSummary.unsigned > 0 && `미서명(직접 제출) ${sigSummary.unsigned}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
              </div>
              {!sigBusy && sigSummary && (sigSummary.tampered > 0 || sigSummary.duplicateCode > 0) && (
                <details className="cr-audit-list" open>
                  <summary>
                    서명 이상 항목 ({sigSummary.entries.filter((e) => e.status === "tampered" || e.status === "duplicate_code").length}건)
                  </summary>
                  <ul>
                    {sigSummary.entries
                      .filter((e) => e.status === "tampered" || e.status === "duplicate_code")
                      .map((entry) => (
                        <li key={`${entry.studentIndex}-${entry.status}`}>{entry.detail}</li>
                      ))}
                  </ul>
                </details>
              )}
            </div>
          )}
          <div className={`cr-audit mt-sm ${audit.totalFlags > 0 ? "warn" : "ok"}`} role="status">
            <div className="cr-audit-head">
              {audit.totalFlags > 0 ? <ShieldAlert size={15} {...ICON} /> : <ShieldCheck size={15} {...ICON} />}
              <b>
                {audit.totalFlags > 0
                  ? `기록 정합성·중복 점검: 확인 필요 ${audit.totalFlags}건`
                  : "기록 정합성·중복 점검 통과 (이상 0건)"}
              </b>
              <span className="hint">
                {audit.totalFlags > 0
                  ? [
                      audit.stepMismatchCount > 0 && `단계 불일치 ${audit.stepMismatchCount}`,
                      audit.emptyPassCount > 0 && `답 없이 통과 ${audit.emptyPassCount}`,
                      audit.answerMismatchCount > 0 && `기대 답 불일치 ${audit.answerMismatchCount}`,
                      audit.outOfRangeHintCount > 0 && `힌트 범위 밖 ${audit.outOfRangeHintCount}`,
                      audit.duplicateGroups.length > 0 && `복붙 의심 ${audit.duplicateGroups.length}그룹`,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : "단계·값형 답·힌트 범위·동일 오답 복붙 이상 없음"}
              </span>
            </div>
            {audit.totalFlags > 0 && (
              <details className="cr-audit-list">
                <summary>의심 항목 보기 ({audit.issues.length}건)</summary>
                <ul>
                  {audit.issues.map((issue, idx) => (
                    <li key={`${issue.kind}-${idx}`}>{issue.detail}</li>
                  ))}
                </ul>
                <p className="hint">점검 결과는 교수자 확인용 참고이며 자동 감점에 쓰지 않습니다.</p>
              </details>
            )}
          </div>
          <h3 className="mt">다음 수업에서 다시 설명할 개념</h3>
          <p className="hint">
            풀이 기록 {report.students}건 · 끝까지 가지 못한 기록 {report.unfinished}건
            {report.students < SMALL_SAMPLE && " · 기록이 적어 비율은 참고만 하세요"}
            {report.unknownRows > 0 && ` · 이 튜터에 없는 단계 ${report.unknownRows}행은 뺐어요`}
          </p>
          {report.reteach.length ? (
            report.reteach.map((s) => (
              <div key={s.step} className="field cr-card">
                <div className="cr-card-head">
                  <b className="cr-name">{s.concept}</b>
                  <span className="cr-rate">막힘 {percent(s.struggleRate)}</span>
                </div>
                <p className="cr-meta">
                  답한 {s.attempted}명 중 {s.helped + s.failed}명이 막혔어요 · 도움받고 통과 {s.helped}명 · 미통과 {s.failed}명
                </p>
                <div className="cr-q">
                  <span>다음 수업 5분 질문</span>
                  <p>{reviewPrompt(s, steps[s.step - 1]).question}</p>
                </div>
                {s.wrongAnswers.length > 0 && <p className="cr-meta">나온 오답: {s.wrongAnswers.map((w) => `${w.answer} (${w.count}명)`).join(", ")}</p>}
              </div>
            ))
          ) : (
            <p className="hint">답한 학생의 {percent(RETEACH_THRESHOLD)} 이상이 막힌 개념은 없어요.</p>
          )}

          {targets.length > 0 && (
            <div className="field pdf-callout mt-sm">
              <b>다음 수업 보강 액션</b>
              <p className="hint">
                {report.reteach.length
                  ? "기준을 넘은 개념으로 5분 복습지와 보강용 미니 튜터를 바로 만들 수 있어요."
                  : `기준(${percent(RETEACH_THRESHOLD)})을 넘은 개념은 없지만, 막힘 비율이 높은 순으로 골랐어요.`}
              </p>
              <ul className="qs">
                {targets.map((s) => (
                  <li key={s.step}>
                    <b>{s.concept}</b> · 막힘 {percent(s.struggleRate)} (답한 {s.attempted}명 중 {s.helped + s.failed}명)
                  </li>
                ))}
              </ul>
              <div className="row gap mt-sm">
                <button type="button" className="primary" onClick={printWorksheet}>
                  <FileDown size={15} {...ICON} />
                  막힌 개념 5분 복습지 PDF 저장
                </button>
                {onCreateFollowupTutor && (
                  <button type="button" className="ghost" disabled={!!busy} onClick={() => onCreateFollowupTutor(targets)}>
                    {busy ? (
                      `${busy}…`
                    ) : (
                      <>
                        보강 미니 튜터 바로 만들기
                        <ArrowRight size={15} {...ICON} />
                      </>
                    )}
                  </button>
                )}
              </div>
              {printNote && <p className="hint mt-sm">{printNote}</p>}
            </div>
          )}

          <h3 className="mt">단계별 막힘 비율</h3>
          {report.steps.map((s) => (
            <div key={s.step} className="field cr-card">
              <div className="cr-card-head">
                <b className="cr-name">{s.step}. {s.concept}</b>
                <span className="cr-rate">{s.attempted ? `막힘 ${percent(s.struggleRate)}` : "-"}</span>
              </div>
              <div className="seg" aria-hidden="true">
                {s.attempted > 0 && (
                  <>
                    <i className="clean" style={{ width: percent(s.clean / s.attempted) }} />
                    <i className="helped" style={{ width: percent(s.helped / s.attempted) }} />
                    <i className="failed" style={{ width: percent(s.failed / s.attempted) }} />
                  </>
                )}
              </div>
              <p className="cr-meta cr-legend">
                <span><em className="clean" />도움 없이 통과 {s.clean}</span>
                <span><em className="helped" />도움받고 통과 {s.helped}</span>
                <span><em className="failed" />미통과 {s.failed}</span>
                {s.skipped > 0 && <span>건너뜀 {s.skipped}</span>}
                {s.notReached > 0 && <span>미도달 {s.notReached}</span>}
              </p>
            </div>
          ))}
          <p className="note">막힘은 힌트나 기초 질문을 쓰고 통과했거나(노랑) 통과하지 못한(빨강) 경우예요. 풀이 기록은 튜터가 적은 것이라 채점 자료로 쓰지 않습니다.</p>
          <div className="row end gap">
            <button type="button" className="ghost" onClick={() => downloadText(`${title}-이해도-보고서.md`, reportMarkdown(title, report, steps, source))}>
              <Download size={14} {...ICON} />
              보고서 내려받기
            </button>
          </div>
        </>
      )}
    </section>
  );
}

const REPORT_CSS = `
#report .chip, #report .ghost, #report .primary { display: inline-flex; align-items: center; gap: 6px; }
#report .cr-line { display: flex; align-items: flex-start; gap: 6px; }
#report .cr-line > svg { flex: none; margin-top: 3px; }
#report .cr-drop { margin-top: 8px; padding: 10px; border: 1.5px dashed var(--line); border-radius: 12px; background: #FAFBFD; transition: border-color 0.15s, background 0.15s; }
#report .cr-drop.over { border-color: var(--brand); background: var(--brand-soft); }
#report .cr-drop-info { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; font-size: 12.5px; color: var(--muted); }
#report .cr-drop-info b { color: var(--brand); }
#report .cr-drop textarea { margin-top: 0; background: #fff; }
#report .cr-audit { padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); font-size: 13px; }
#report .cr-audit.ok { background: #F1F8F4; border-color: #C7E6D3; color: #1B5E3A; }
#report .cr-audit.warn { background: #FFF8EB; border-color: #F3D19C; color: #8A4B08; }
#report .cr-sig { padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); font-size: 13px; }
#report .cr-sig.ok { background: #EDF6FF; border-color: #B9D4F5; color: #1B3B7A; }
#report .cr-sig.checking { background: #F5F7FA; border-color: var(--line); color: var(--muted); }
#report .cr-sig.bad { background: #FEF2F2; border-color: #F6B8B8; color: #9B1C1C; }
#report .cr-audit-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
#report .cr-audit-head .hint { margin: 0; color: inherit; opacity: 0.85; font-size: 12px; }
#report .cr-audit-list { margin-top: 8px; }
#report .cr-audit-list summary { cursor: pointer; font-weight: 600; font-size: 12.5px; }
#report .cr-audit-list ul { margin: 6px 0 6px 18px; padding: 0; display: grid; gap: 4px; font-size: 12.5px; }
#report .cr-audit-list .hint { margin: 4px 0 0; font-size: 11.5px; color: inherit; opacity: 0.85; }
`;
