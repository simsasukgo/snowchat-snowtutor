"use client";

// 수업 뒤 이해도 보고서: 학생이 낸 풀이 기록을 붙여 넣으면 개념별 막힘 비율을 코드로 셉니다.
// 붙여 넣은 내용은 이 화면에서만 계산하고 저장하거나 모델에 보내지 않습니다.
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowRight, ClipboardList, Download, FileDown, FileUp, Info, RotateCcw, Users } from "lucide-react";
import { buildReteachWorksheetHtml, downloadText, openPrintHtml } from "@/lib/v6-export";
import {
  RETEACH_THRESHOLD,
  SMALL_SAMPLE,
  buildReport,
  generateSampleClassRecords,
  parseRecords,
  percent,
  reportMarkdown,
  reviewPrompt,
  type StepStat,
} from "@/lib/report";
import type { PlanStep } from "@/lib/v6-types";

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
  const report = useMemo(() => buildReport(parseRecords(text), steps), [text, steps]);
  const hasReport = report.students > 0;
  const onReportReadyRef = useRef(onReportReady);
  onReportReadyRef.current = onReportReady;
  useEffect(() => {
    onReportReadyRef.current?.(hasReport);
  }, [hasReport]);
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
    if (!files?.length) return;
    // 시연 기록 위에 실제 파일을 섞지 않도록 예시는 비우고 실제 집계로 전환합니다.
    if (demoMode) setText("");
    setDemoMode(false);
    const texts = await Promise.all([...files].map((f) => f.text()));
    // 파일 하나가 학생 한 명이 되도록 머리줄을 끼워 넣습니다.
    setText((prev) => [prev, ...texts.map((t) => `| 단계 | 학생 답 | 판정 |\n${t}`)].filter(Boolean).join("\n\n"));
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
      <div className="row gap mt-sm">
        <label className="chip">
          <FileUp size={14} {...ICON} />
          파일 여러 개 넣기 (.txt .md)
          <input type="file" accept=".txt,.md,text/plain,text/markdown" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        </label>
        {previewRecord && (!text || demoMode) && (
          <button type="button" className="chip" onClick={() => { setText(previewRecord); setDemoMode("preview"); setPrintNote(""); }}>
            <ClipboardList size={14} {...ICON} /> 체험 기록 1건 불러오기
          </button>
        )}
        <button type="button" className="chip strong" disabled={!steps.length || (!!text && !demoMode)} onClick={loadSample}>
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
            }}
          >
            <RotateCcw size={14} {...ICON} />
            지우기
          </button>
        )}
      </div>

      {!!text && !demoMode && <p className="hint mt-sm">예시로 바꾸려면 입력한 기록을 먼저 지워 주세요.</p>}
      {text.trim() && !report.students && <p className="hint mt cr-line"><AlertCircle size={14} {...ICON} /><span>풀이 기록 표를 찾지 못했어요. 단계·답·판정 칸이 있는 표를 붙여 넣어 주세요.</span></p>}

      {report.students > 0 && (
        <>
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
`;
