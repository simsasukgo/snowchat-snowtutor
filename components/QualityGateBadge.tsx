"use client";

// P4 자동 품질 검증 결과를 1줄 배지로 보여 주고, 누르면 검사 항목별 상세를 펼칩니다.
import { useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, Minus, ShieldCheck, XCircle } from "lucide-react";
import type { QualityReport } from "@/lib/v6-types";

export type QualityGateBadgeProps = { report?: QualityReport | null };

export default function QualityGateBadge({ report }: QualityGateBadgeProps) {
  const [open, setOpen] = useState(false);
  if (!report) return null;

  const ok = report.passed;
  const retries = Math.max(0, report.attempts - 1);

  return (
    <div className={`qg ${ok ? "ok" : "warn"}`}>
      <div className="qg-bar">
        <b className="qg-title">
          {ok ? <ShieldCheck size={15} strokeWidth={1.85} aria-hidden="true" /> : <AlertTriangle size={15} strokeWidth={1.85} aria-hidden="true" />}
          {ok ? "자동 점검 통과" : `자동 점검 확인 필요 (${report.violations.length}건)`}
        </b>
        {ok && report.repaired && retries > 0 && <span className="qg-chip">자동 복구 {retries}회</span>}
        {!ok && retries > 0 && <span className="qg-chip">재시도 {retries}회</span>}
        <button type="button" className="qg-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "접기" : "상세 보기"}
          {open ? <ChevronUp size={14} strokeWidth={1.85} aria-hidden="true" /> : <ChevronDown size={14} strokeWidth={1.85} aria-hidden="true" />}
        </button>
      </div>

      {open && (
        <div className="qg-detail">
          {report.summary && <p className="qg-sum">{report.summary}</p>}
          <ul className="qg-checks">
            {report.checks.map((c) => {
              const state = c.skipped ? "skip" : c.passed ? "pass" : "fail";
              return (
                <li key={c.key} className={state}>
                  <span className="qg-check-label">
                    {state === "skip" ? <Minus size={13} strokeWidth={1.85} aria-hidden="true" /> : state === "pass" ? <Check size={13} strokeWidth={1.85} aria-hidden="true" /> : <XCircle size={13} strokeWidth={1.85} aria-hidden="true" />}
                    {state === "skip" ? `${c.label} (자료 미첨부)` : c.label}
                  </span>
                  {state === "fail" && c.issues.length > 0 && (
                    <span className="qg-issues" title={c.issues.join("\n")}>
                      {c.issues.slice(0, 2).join(" · ")}
                      {c.issues.length > 2 ? ` 외 ${c.issues.length - 2}건` : ""}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {report.needsConfirm && <p className="qg-confirm">자동 재시도 후에도 확인이 필요한 항목이 남아 아래 단계 편집에서 검토해 주세요.</p>}
        </div>
      )}

      <style jsx>{`
        .qg {
          margin-top: 10px;
          border: 1px solid var(--line);
          border-radius: 10px;
          font-size: 13px;
          overflow: hidden;
        }
        .qg.ok {
          border-color: #cfe6d9;
          background: var(--pass-soft);
        }
        .qg.warn {
          border-color: #f2d48a;
          background: #fff6e3;
        }
        .qg-bar {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 7px 12px;
          min-width: 0;
        }
        .qg-title {
          flex: none;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-weight: 700;
        }
        .ok .qg-title {
          color: var(--pass);
        }
        .warn .qg-title {
          color: #8a5200;
        }
        .qg-summary {
          flex: 1;
          min-width: 0;
          color: var(--ink);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .qg-chip {
          flex: none;
          font-size: 11.5px;
          font-weight: 700;
          padding: 1px 8px;
          border-radius: 999px;
          background: var(--brand-soft);
          color: var(--brand);
        }
        .warn .qg-chip {
          background: #fde7c2;
          color: #8a5200;
        }
        .qg-toggle {
          flex: none;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          margin-left: auto;
          border: 0;
          background: transparent;
          padding: 2px 6px;
          font-size: 12px;
          font-weight: 600;
          color: var(--muted);
          border-radius: 6px;
        }
        .qg-toggle:hover {
          background: rgba(0, 0, 0, 0.05);
          color: var(--ink);
        }
        .qg-detail {
          border-top: 1px solid var(--line);
          background: #fff;
          padding: 10px 12px;
        }
        .qg-sum {
          margin: 0 0 8px;
          font-size: 12.5px;
          color: var(--muted);
        }
        .qg-checks {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
          gap: 6px;
        }
        .qg-checks li {
          display: grid;
          gap: 2px;
          padding: 6px 10px;
          border-radius: 8px;
          border: 1px solid var(--line);
          font-size: 12.5px;
        }
        .qg-checks li.pass {
          background: var(--pass-soft);
          border-color: #cfe6d9;
          color: var(--pass);
        }
        .qg-checks li.fail {
          background: #fdecea;
          border-color: #f0b8b3;
          color: #b3261e;
        }
        .qg-checks li.skip {
          background: #f4f5f8;
          color: var(--muted);
        }
        .qg-check-label {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-weight: 700;
        }
        .qg-issues {
          font-size: 11.5px;
          color: var(--ink);
          line-height: 1.4;
        }
        .qg-confirm {
          margin: 8px 0 0;
          font-size: 12px;
          color: #8a5200;
        }
        @media (max-width: 640px) {
          .qg-bar {
            flex-wrap: wrap;
          }
          .qg-summary {
            order: 3;
            flex: 1 0 100%;
            white-space: normal;
          }
        }
      `}</style>
    </div>
  );
}
