"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, FileText, GraduationCap, Printer, X, type LucideIcon } from "lucide-react";
import {
  buildDesignBundleMarkdown,
  buildProfessorDesignHtml,
  buildStudentGuideHtml,
  buildStudioCopyText,
  downloadText,
  openPrintHtml,
  type V6ExportPayload,
} from "@/lib/v6-export";
import { DEFAULT_V6_EXPORT_SECTIONS, type V6ExportSections } from "@/lib/v6-types";

export type ExportModalProps = { open: boolean; onClose: () => void; data: V6ExportPayload };

type DocKind = "professor" | "student";

const DOC_ICON: Record<DocKind, LucideIcon> = { professor: FileText, student: GraduationCap };
const ICON = { size: 15, strokeWidth: 1.85, "aria-hidden": true } as const;

const DOC_LABEL: Record<DocKind, string> = {
  professor: "교수자용 설계서 PDF",
  student: "학생용 학습 가이드 PDF",
};

const SECTION_LABELS: { key: keyof V6ExportSections; label: string; desc: string }[] = [
  { key: "summary", label: "과제 정보 · 검산 결과", desc: "과제 문항, 정답 공개 정책, 검산 확인" },
  { key: "conceptSteps", label: "개념 단계표 · 채점 기준", desc: "교수자 채점 기준, 질문, 기대 답, 기초 질문, 보완 규칙" },
  { key: "systemPrompt", label: "시스템 프롬프트 전문", desc: "SNOWCHAT에 그대로 붙여넣을 지침 전문" },
  { key: "studioGuide", label: "SNOWCHAT 적용 방법", desc: "스튜디오 붙여넣기 절차와 추천 질문" },
  { key: "studentNotice", label: "학생 공지 문안", desc: "LMS 과제 공지용 안내 문안" },
];

type Status = { tone: "ok" | "error"; text: string } | null;

const slug = (s: string) => (s || "과제").replace(/[\\/:*?"<>|\s]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "과제";
const stamp = () => new Date().toISOString().slice(0, 10);

export default function ExportModal({ open, onClose, data }: ExportModalProps) {
  const [doc, setDoc] = useState<DocKind>("professor");
  const [sections, setSections] = useState<V6ExportSections>(DEFAULT_V6_EXPORT_SECTIONS);
  const [status, setStatus] = useState<Status>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setStatus(null);
      setCopied(false);
    }
  }, [open]);

  const previewHtml = useMemo(
    () => (open ? (doc === "professor" ? buildProfessorDesignHtml(data, sections) : buildStudentGuideHtml(data)) : ""),
    [open, doc, data, sections],
  );

  if (!open) return null;

  const base = `${slug(data.title)}_${data.version.replace(/\s+/g, "")}_${stamp()}`;
  const selectedCount = SECTION_LABELS.filter((s) => sections[s.key]).length;
  const allOn = selectedCount === SECTION_LABELS.length;
  const noSection = doc === "professor" && selectedCount === 0;
  const toggleAll = () => setSections(Object.fromEntries(SECTION_LABELS.map((s) => [s.key, !allOn])) as V6ExportSections);

  const print = () => {
    const ok = openPrintHtml(previewHtml);
    setStatus(
      ok
        ? { tone: "ok", text: `${DOC_LABEL[doc]} 인쇄 창을 열었습니다. 대상에서 ‘PDF로 저장’을 선택하세요.` }
        : { tone: "error", text: "인쇄 창을 열지 못했습니다. ‘HTML 파일 내려받기’ 후 브라우저에서 인쇄해 주세요." },
    );
  };

  const save = (name: string, text: string, mime: string) => {
    downloadText(name, text, mime);
    setStatus({ tone: "ok", text: `${name} 파일을 내려받았습니다.` });
  };

  const copyStudio = async () => {
    try {
      await navigator.clipboard.writeText(buildStudioCopyText(data.built));
      setCopied(true);
      setStatus({ tone: "ok", text: "SNOWCHAT 붙여넣기용 텍스트를 복사했습니다." });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setStatus({ tone: "error", text: "복사하지 못했습니다. ‘SNOWCHAT 복사용 .txt’를 내려받아 주세요." });
    }
  };

  const conceptCount = (data.built.plans[0]?.steps ?? []).filter((s) => s.kind !== "task").length;

  return (
    <div className="xm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <style>{MODAL_CSS}</style>
      <div className="xm-card" role="dialog" aria-modal="true" aria-labelledby="export-modal-title">
        <header className="xm-head">
          <div>
            <h2 id="export-modal-title">PDF 미리보기 · 저장 · 파일 내려받기</h2>
            <p className="xm-sub">
              {data.courseName} · {data.title} · {data.version}
            </p>
          </div>
          <button type="button" className="xm-close" aria-label="닫기" onClick={onClose}>
            <X size={18} strokeWidth={1.85} aria-hidden="true" />
          </button>
        </header>

        <div className="xm-body">
          <div className="xm-controls">
            <div className="xm-tabs" role="tablist" aria-label="문서 종류">
              {(Object.keys(DOC_LABEL) as DocKind[]).map((k) => {
                const Icon = DOC_ICON[k];
                return (
                  <button key={k} type="button" role="tab" aria-selected={doc === k} className={doc === k ? "on" : ""} onClick={() => setDoc(k)}>
                    <Icon {...ICON} />
                    {DOC_LABEL[k]}
                  </button>
                );
              })}
            </div>

            {doc === "professor" ? (
              <div className="xm-block">
                <div className="xm-toolbar">
                  <span>{selectedCount}/{SECTION_LABELS.length}개 섹션 포함</span>
                  <button type="button" className="xm-link" onClick={toggleAll}>
                    {allOn ? "전체 해제" : "전체 선택"}
                  </button>
                </div>
                <div className="xm-checks">
                  {SECTION_LABELS.map((s) => (
                    <label key={s.key} className={sections[s.key] ? "on" : ""}>
                      <input type="checkbox" checked={sections[s.key]} onChange={(e) => setSections({ ...sections, [s.key]: e.target.checked })} />
                      <span>
                        <b>{s.label}</b>
                        <small>{s.desc}</small>
                      </span>
                    </label>
                  ))}
                </div>
                {noSection && <p className="xm-warn">섹션을 하나 이상 골라야 저장할 수 있습니다.</p>}
              </div>
            ) : (
              <div className="xm-block">
                <p className="xm-desc">과제 공지에 함께 첨부할 1~2쪽 학생용 안내서입니다.</p>
                <ul className="xm-includes">
                  <li>과제 문항과 튜터 사용 안내</li>
                  <li>AI 튜터 사용 수칙 · 개인정보 주의</li>
                  <li>시작 추천 질문 카드 ({data.built.suggested.length}개)</li>
                  <li>스스로 점검할 선수 개념 체크표 ({conceptCount}개)</li>
                </ul>
                <p className="xm-excl">
                  <b>제외</b> 정답, 기대 답, 시스템 프롬프트는 포함되지 않습니다.
                </p>
              </div>
            )}

            <div className="xm-actions">
              <button type="button" className="xm-main" disabled={noSection} onClick={print}>
                <Printer {...ICON} />
                PDF로 저장 / 인쇄
              </button>
              <button
                type="button"
                className="xm-sub-btn"
                disabled={noSection}
                onClick={() => save(`${base}_${doc === "professor" ? "튜터설계서" : "학생가이드"}.html`, previewHtml, "text/html")}
              >
                <Download {...ICON} />
                HTML 파일 내려받기
              </button>
              <button type="button" className="xm-sub-btn" onClick={copyStudio}>
                {copied ? <Check {...ICON} /> : <Copy {...ICON} />}
                {copied ? "복사됨" : "SNOWCHAT 붙여넣기용 텍스트 복사"}
              </button>
            </div>

            <div className="xm-files">
              <span className="xm-files-title">다른 형식으로 내려받기</span>
              <button type="button" className="xm-file" onClick={() => save(`${base}_튜터설계서.md`, buildDesignBundleMarkdown(data), "text/markdown")}>
                <b>
                  <Download size={14} strokeWidth={1.85} aria-hidden="true" />
                  튜터 설계서 <em>.md</em>
                </b>
                <small>선수 개념 단계표·시스템 프롬프트·추천 질문·안내 문안</small>
              </button>
              <button type="button" className="xm-file" onClick={() => save(`${base}_SNOWCHAT복사용.txt`, buildStudioCopyText(data.built), "text/plain")}>
                <b>
                  <Download size={14} strokeWidth={1.85} aria-hidden="true" />
                  SNOWCHAT 복사용 <em>.txt</em>
                </b>
                <small>스튜디오 붙여넣기용 프롬프트·추천 질문·공지 문안</small>
              </button>
            </div>

            <div className="xm-foot">
              {status && (
                <p className={`xm-status ${status.tone}`} role="status" aria-live="polite">
                  {status.text}
                </p>
              )}
              <p className="xm-tip">인쇄 창에서 대상을 ‘PDF로 저장’으로 선택하면 한글이 그대로 저장됩니다.</p>
            </div>
          </div>

          <div className="xm-preview">
            <div className="xm-preview-bar">
              <span>실시간 A4 문서 미리보기</span>
              <b>{DOC_LABEL[doc]}</b>
            </div>
            <div className="xm-paper">
              <iframe title="PDF 문서 미리보기" srcDoc={previewHtml} sandbox="allow-same-origin" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const MODAL_CSS = `
.xm-backdrop { position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(18, 24, 38, .5); backdrop-filter: blur(2px); }
.xm-card { width: min(1160px, 100%); height: min(86vh, 840px); display: flex; flex-direction: column; background: #fff; color: #1f2430; border-radius: 14px; box-shadow: 0 20px 60px rgba(0,0,0,.25); overflow: hidden; }
.xm-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 16px 22px 12px; border-bottom: 1px solid #e6e9f0; flex: none; }
.xm-head h2 { margin: 0; font-size: 1.15rem; }
.xm-sub { margin: 4px 0 0; font-size: .85rem; color: #5a6275; }
.xm-close { display: inline-flex; align-items: center; justify-content: center; border: 0; background: transparent; font-size: 1.6rem; line-height: 1; cursor: pointer; color: #5a6275; padding: 2px 8px; border-radius: 6px; }
.xm-close:hover { background: #f0f2f6; }
.xm-body { flex: 1; min-height: 0; display: flex; }
.xm-controls { width: 380px; flex: none; display: flex; flex-direction: column; gap: 14px; padding: 16px 18px; overflow-y: auto; border-right: 1px solid #e6e9f0; background: #fbfcfe; }
.xm-tabs { display: grid; grid-template-columns: 1fr 1fr; padding: 3px; gap: 3px; background: #eef1f6; border-radius: 10px; }
.xm-tabs button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 0; border-radius: 8px; padding: 8px 6px; font-size: .82rem; font-weight: 600; color: #5a6275; background: transparent; cursor: pointer; }
.xm-tabs button.on { background: #fff; color: #12389a; box-shadow: 0 1px 3px rgba(0,0,0,.1); }
.xm-block { display: grid; gap: 8px; }
.xm-toolbar { display: flex; justify-content: space-between; align-items: center; font-size: .8rem; color: #5a6275; }
.xm-link { border: 0; background: none; color: #12389a; font-weight: 600; cursor: pointer; padding: 0; font-size: .8rem; }
.xm-link:hover { text-decoration: underline; }
.xm-checks { display: grid; gap: 6px; }
.xm-checks label { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; border: 1px solid #dde2ec; border-radius: 8px; background: #fff; cursor: pointer; font-weight: 400; }
.xm-checks label.on { border-color: #8fa6dc; background: #eef3ff; }
.xm-checks input { margin-top: 3px; accent-color: #12389a; }
.xm-checks b { display: block; font-size: .85rem; }
.xm-checks small { display: block; font-size: .74rem; color: #6a7285; line-height: 1.35; }
.xm-desc { margin: 0; font-size: .85rem; color: #3a4152; }
.xm-includes { margin: 0; padding-left: 18px; font-size: .85rem; color: #3a4152; }
.xm-includes li { margin: 3px 0; }
.xm-excl { margin: 0; font-size: .8rem; color: #3a4152; background: #f1f3f7; border-radius: 8px; padding: 8px 10px; }
.xm-warn { margin: 0; font-size: .8rem; color: #5f4400; background: #fff9e6; border: 1px solid #f2d48a; border-radius: 8px; padding: 8px 10px; }
.xm-actions { display: grid; gap: 8px; }
.xm-main, .xm-sub-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border-radius: 8px; padding: 10px 14px; font-weight: 700; font-size: .9rem; cursor: pointer; }
.xm-main { border: 1px solid #12389a; background: #12389a; color: #fff; }
.xm-main:hover:not(:disabled) { background: #0e2d7d; }
.xm-sub-btn { border: 1px solid #c3cad8; background: #fff; color: #2d3445; }
.xm-sub-btn:hover:not(:disabled) { background: #f2f4f8; }
.xm-main:disabled, .xm-sub-btn:disabled { opacity: .45; cursor: not-allowed; }
.xm-files { display: grid; gap: 6px; padding-top: 12px; border-top: 1px solid #e6e9f0; }
.xm-files-title { font-size: .8rem; font-weight: 700; color: #5a6275; }
.xm-file { display: block; text-align: left; padding: 9px 12px; border: 1px solid #dde2ec; border-radius: 8px; background: #fff; cursor: pointer; color: inherit; font: inherit; }
.xm-file:hover { border-color: #8fa6dc; background: #fafcff; }
.xm-file b { display: flex; align-items: center; gap: 6px; font-size: .85rem; }
.xm-file em { font-style: normal; font-weight: 600; color: #12389a; font-size: .8rem; }
.xm-file small { display: block; font-size: .74rem; color: #6a7285; line-height: 1.4; margin-top: 2px; }
.xm-foot { margin-top: auto; display: grid; gap: 6px; }
.xm-status { margin: 0; font-size: .84rem; font-weight: 600; }
.xm-status.ok { color: #17794a; }
.xm-status.error { color: #b3261e; }
.xm-tip { margin: 0; font-size: .78rem; color: #5a6275; }
.xm-preview { flex: 1; min-width: 0; display: flex; flex-direction: column; background: #e9ecf2; }
.xm-preview-bar { flex: none; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 8px 16px; font-size: .78rem; color: #5a6275; background: #f4f6f9; border-bottom: 1px solid #dde2ec; }
.xm-preview-bar b { color: #12389a; font-size: .8rem; }
.xm-paper { flex: 1; min-height: 0; padding: 14px; }
.xm-paper iframe { display: block; width: 100%; height: 100%; border: 1px solid #d5dbe8; border-radius: 6px; background: #eef0f4; box-shadow: 0 4px 18px rgba(0,0,0,.08); }
@media (max-width: 900px) {
  .xm-card { height: min(92vh, 900px); }
  .xm-body { flex-direction: column; overflow-y: auto; }
  .xm-controls { width: auto; border-right: 0; border-bottom: 1px solid #e6e9f0; overflow: visible; }
  .xm-preview { min-height: 520px; }
}
`;
