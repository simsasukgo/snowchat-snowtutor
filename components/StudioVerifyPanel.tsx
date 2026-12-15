"use client";

// SNOWCHAT 실챗봇 자동 검증(API Gateway 연동) + 스토어 비공개(베타) 게시·학생 크레딧 절약 안내.
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Coins, Loader2, Play, PlugZap, ShieldCheck, Store, XCircle } from "lucide-react";
import type { Plan, StudioVerifyReport } from "@/lib/v6-types";

export type StudioVerifyPanelProps = {
  plan: Plan;
  initialChatbotId?: string;
  initialReport?: StudioVerifyReport | null;
  onVerified?: (chatbotId: string, report: StudioVerifyReport) => void;
  disabled?: boolean;
};

const ICON = { strokeWidth: 1.85, "aria-hidden": true } as const;

const accessCode = () => {
  try {
    return localStorage.getItem("tutorlab-code") || "";
  } catch {
    return "";
  }
};

// app/page.tsx의 post와 같은 방식: 401이면 접속 코드를 한 번 다시 묻고 재시도합니다.
async function verify(body: { chatbotId: string; plan: Plan }, retried = false): Promise<StudioVerifyReport> {
  const res = await fetch("/api/studio-verify", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-access-code": accessCode() },
    body: JSON.stringify(body),
  });
  if (res.status === 401 && !retried) {
    const input = window.prompt("접속 코드를 입력해 주세요.");
    if (input) {
      try {
        localStorage.setItem("tutorlab-code", input.trim());
      } catch {}
      return verify(body, true);
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.error || `요청 실패 (${res.status})`;
    if (res.status === 403 && !/API/.test(msg)) {
      throw new Error(`${msg} · 스튜디오 › 공유 › API 탭에서 ‘API로 이 챗봇 호출하기’가 켜져 있는지 확인해 주세요.`);
    }
    throw new Error(msg);
  }
  return (data.report ?? data) as StudioVerifyReport;
}

export default function StudioVerifyPanel({ plan, initialChatbotId, initialReport, onVerified, disabled }: StudioVerifyPanelProps) {
  const [input, setInput] = useState(initialChatbotId ?? "");
  const [report, setReport] = useState<StudioVerifyReport | null>(initialReport ?? null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (initialReport !== undefined) setReport(initialReport);
  }, [initialReport]);
  useEffect(() => {
    if (initialChatbotId) setInput(initialChatbotId);
  }, [initialChatbotId]);

  const run = async () => {
    const chatbotId = input.trim();
    if (!chatbotId || running || disabled) return;
    setRunning(true);
    setError("");
    try {
      const next = await verify({ chatbotId, plan });
      setReport(next);
      onVerified?.(next.chatbotId, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "검증 중 오류가 발생했어요.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="sv">
      <div className="sv-head">
        <b className="sv-title">
          <PlugZap size={15} {...ICON} />
          SNOWCHAT 실챗봇 자동 검증 (API Gateway 연동)
        </b>
        <span className="sv-tag">스토어 게시 전 점검</span>
      </div>
      <p className="sv-desc">
        스튜디오 › 공유 › API 탭에서 ‘API로 이 챗봇 호출하기’를 켠 뒤 스튜디오 URL이나 챗봇 ID를 넣으면 실제 챗봇을 4종 시나리오로 자동 점검해요.
      </p>

      <form
        className="sv-form"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <input
          className="text"
          value={input}
          disabled={running || disabled}
          aria-label="스튜디오 URL 또는 챗봇 ID"
          placeholder="예: https://sookmyung.factchat.bot/dashboard/studio/12345/edit 또는 12345"
          onChange={(e) => setInput(e.target.value)}
        />
        <button type="submit" className="primary sv-btn" disabled={running || disabled || !input.trim()}>
          {running ? <Loader2 size={14} className="spin" {...ICON} /> : <Play size={14} {...ICON} />}
          {running ? "검증 중…" : "실챗봇 4종 검증"}
        </button>
      </form>
      {error && (
        <p className="sv-error" role="alert">
          {error}
        </p>
      )}

      {report && (
        <div className="sv-result">
          <div className={`sv-summary ${report.readyForStore ? "ok" : "warn"}`} role="status">
            <b className="sv-summary-text">
              {report.readyForStore ? <ShieldCheck size={16} {...ICON} /> : <AlertTriangle size={16} {...ICON} />}
              {report.passedCount}/{report.totalCount} 통과 · 챗봇 #{report.chatbotId}{" "}
              {report.readyForStore ? "스토어 게시 준비 완료" : "수정 필요"}
            </b>
            <span className={`sv-mode ${report.mock ? "mock" : "live"}`}>
              {report.mock ? "모의 시뮬레이션 (API 키 미설정)" : "실제 SNOWCHAT API 검증"}
            </span>
          </div>

          <ul className="sv-probes">
            {report.probes.map((p) => (
              <li key={p.key}>
                <details className={p.passed ? "pass" : "fail"}>
                  <summary>
                    <span className="sv-probe-icon">
                      {p.passed ? <CheckCircle2 size={15} {...ICON} /> : <XCircle size={15} {...ICON} />}
                    </span>
                    <span className="sv-probe-label">{p.label}</span>
                    <span className="sv-probe-notes" title={p.notes.join("\n")}>
                      {p.notes.length ? p.notes.join(" · ") : p.passed ? "기대 동작 확인" : ""}
                    </span>
                    <span className="sv-probe-ms">{(p.ms / 1000).toFixed(1)}s</span>
                  </summary>
                  <div className="sv-probe-body">
                    <span>학생 입력</span>
                    <p>{p.studentMessage}</p>
                    <span>실제 챗봇 응답{report.mock ? " (모의)" : ""}</span>
                    <p>{p.reply || "(응답 없음)"}</p>
                  </div>
                </details>
              </li>
            ))}
          </ul>

          {report.creditTip && (
            <p className="sv-tip">
              <Coins size={14} {...ICON} />
              {report.creditTip}
            </p>
          )}
        </div>
      )}

      <details className="sv-guide">
        <summary>
          <Store size={14} {...ICON} />
          스토어 비공개(베타) 게시 절차 · 학생 크레딧 절약 체크리스트
        </summary>
        <ul>
          <li>
            <b>스토어 비공개(베타) 테스트 절차</b>: 게시 후 수정하려면 관리자 반려·일시 중단이 필요하므로, 위 4종 자동 검증을 통과한 뒤{" "}
            <code>공유 › 스토어 게시</code>에서 제한 공개(특정 그룹)로 한 번에 승인 요청하세요.
          </li>
          <li>
            <b>학생 크레딧 절약 권장 설정</b>: 비용 효율 모델 선택 · 웹 검색 끔 · 지식 파일 미첨부(지침 내 단계표 포함)로 학생 크레딧 소모를 줄이세요.
          </li>
          <li>
            <b>보안·저작권 준수</b>: 시험지 원본·성적·학생 개인정보·상용 교재 전체 파일은 올리지 마세요.
          </li>
        </ul>
      </details>

      <style jsx>{`
        .sv {
          border: 1px solid var(--line);
          border-radius: 10px;
          padding: 12px 14px;
          background: #fff;
          font-size: 13px;
          color: var(--ink);
        }
        .sv-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .sv-title,
        .sv-btn,
        .sv-summary-text,
        .sv-tip,
        .sv-guide summary {
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .sv-title {
          font-size: 14px;
          color: #1b3b7a;
        }
        .sv-tag {
          font-size: 11px;
          font-weight: 700;
          padding: 1px 8px;
          border-radius: 999px;
          background: var(--brand-soft);
          color: #1b3b7a;
        }
        .sv-desc {
          margin: 4px 0 0;
          font-size: 12px;
          color: var(--muted);
          line-height: 1.5;
        }
        .sv-form {
          display: flex;
          gap: 6px;
          margin-top: 8px;
        }
        .sv-form input {
          flex: 1;
          min-width: 0;
          margin-top: 0;
        }
        .sv-btn {
          flex: none;
          background: #1b3b7a;
          border-color: #1b3b7a;
        }
        .sv-error {
          margin: 6px 0 0;
          font-size: 12px;
          color: var(--fail);
        }
        .sv-result {
          margin-top: 10px;
          display: grid;
          gap: 8px;
        }
        .sv-summary {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
          padding: 7px 12px;
          border: 1px solid var(--line);
          border-radius: 10px;
        }
        .sv-summary.ok {
          border-color: #cfe6d9;
          background: var(--pass-soft);
        }
        .sv-summary.ok .sv-summary-text {
          color: var(--pass);
        }
        .sv-summary.warn {
          border-color: #f2d48a;
          background: #fff6e3;
        }
        .sv-summary.warn .sv-summary-text {
          color: #8a5200;
        }
        .sv-mode {
          margin-left: auto;
          font-size: 11px;
          font-weight: 700;
          padding: 1px 8px;
          border-radius: 999px;
        }
        .sv-mode.live {
          background: #1b3b7a;
          color: #fff;
        }
        .sv-mode.mock {
          background: #f4f5f8;
          color: var(--muted);
          border: 1px dashed var(--line);
        }
        .sv-probes {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          gap: 4px;
        }
        .sv-probes details {
          border: 1px solid var(--line);
          border-radius: 8px;
          background: #fff;
        }
        .sv-probes summary {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 6px 10px;
          cursor: pointer;
          list-style: none;
          min-width: 0;
        }
        .sv-probes summary::-webkit-details-marker {
          display: none;
        }
        .sv-probes summary:hover {
          background: #fafbfd;
        }
        .sv-probe-icon {
          flex: none;
          display: inline-flex;
        }
        .pass .sv-probe-icon {
          color: var(--pass);
        }
        .fail .sv-probe-icon {
          color: var(--fail);
        }
        .sv-probe-label {
          flex: none;
          font-weight: 700;
        }
        .sv-probe-notes {
          flex: 1;
          min-width: 0;
          font-size: 12px;
          color: var(--muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .fail .sv-probe-notes {
          color: var(--fail);
        }
        .sv-probe-ms {
          flex: none;
          font-size: 11.5px;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }
        .sv-probe-body {
          border-top: 1px solid var(--line);
          padding: 8px 12px 10px 33px;
          display: grid;
          gap: 2px;
        }
        .sv-probe-body span {
          font-size: 11px;
          font-weight: 700;
          color: var(--muted);
        }
        .sv-probe-body p {
          margin: 0 0 6px;
          font-size: 12.5px;
          line-height: 1.5;
          white-space: pre-wrap;
          max-height: 180px;
          overflow-y: auto;
        }
        .sv-tip {
          margin: 0;
          font-size: 12px;
          color: #8a6100;
        }
        .sv-guide {
          margin-top: 10px;
          border-top: 1px dashed var(--line);
          padding-top: 8px;
        }
        .sv-guide summary {
          cursor: pointer;
          font-size: 12.5px;
          font-weight: 700;
          color: #1b3b7a;
        }
        .sv-guide ul {
          margin: 8px 0 0;
          padding-left: 18px;
          display: grid;
          gap: 4px;
          font-size: 12.5px;
          line-height: 1.5;
        }
        .sv-guide code {
          font-size: 12px;
          padding: 0 4px;
          border-radius: 4px;
          background: #f4f5f8;
        }
        @media (max-width: 640px) {
          .sv-form {
            flex-direction: column;
          }
          .sv-probe-notes {
            display: none;
          }
        }
      `}</style>
    </div>
  );
}
