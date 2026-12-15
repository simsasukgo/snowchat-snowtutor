"use client";

// 교수자 배포용: 서버가 HMAC 서명 기록을 발급하는 학생 학습 링크(/learn)를 만들어 복사·테스트합니다.
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, ExternalLink, KeyRound, Link2 } from "lucide-react";

export type SignedLearnLinkCardProps = {
  chatbotId?: string;
  title: string;
  courseName?: string;
  problem: string;
  isDemo?: boolean;
  demoKey?: "s7" | "s8";
  onCopied?: () => void;
};

const I = { strokeWidth: 1.85, "aria-hidden": true } as const;
const PROBLEM_MAX = 320;

const clip = (s: string, n: number) => {
  const t = s.trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

export default function SignedLearnLinkCard({ chatbotId, title, courseName, problem, isDemo, demoKey, onCopied }: SignedLearnLinkCardProps) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);

  // window는 브라우저에서만 있으므로 마운트 후 읽습니다(서버 렌더 결과와 어긋나지 않게).
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const id = chatbotId?.trim();
  const url = useMemo(() => {
    const q = new URLSearchParams();
    if (id) q.set("bot", id);
    else q.set("demo", demoKey || "s7");
    if (title.trim()) q.set("title", title.trim());
    if (courseName?.trim()) q.set("course", courseName.trim());
    if (problem.trim()) q.set("problem", clip(problem, PROBLEM_MAX));
    return `${origin}/learn?${q.toString()}`;
  }, [origin, id, demoKey, title, courseName, problem]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      onCopied?.();
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="sl">
      <div className="sl-head">
        <b className="sl-title">
          <KeyRound size={15} {...I} />
          조작 방지 · 서명 기록 발급 학생 링크 (선택)
        </b>
        <span className="sl-tag">Zero-DB · HMAC-SHA256</span>
      </div>
      <p className="sl-desc">
        참여 점수 등 조작 방지가 필요한 수업에서는 이 링크로 학생이 대화하게 하세요. 종료 시 서버가 위변조 검증코드를 자동 발급합니다.
      </p>

      <div className="sl-row">
        <label className="sl-url">
          <Link2 size={14} {...I} />
          <input readOnly value={origin ? url : "링크를 만드는 중…"} aria-label="학생 학습 링크" onFocus={(e) => e.currentTarget.select()} />
        </label>
        <button type="button" className={`sl-btn ${copied ? "done" : ""}`} disabled={!origin} onClick={copy}>
          {copied ? <Check size={14} {...I} /> : <Copy size={14} {...I} />}
          {copied ? "복사됨" : "링크 복사"}
        </button>
        <a className={`sl-test ${origin ? "" : "off"}`} href={origin ? url : undefined} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={14} {...I} />
          새 탭에서 학생 화면 테스트
        </a>
      </div>

      <p className="sl-note">
        {id
          ? "API Gateway 호출분은 교수자 API 키 크레딧을 사용합니다. 일반 수업은 SNOWCHAT 직접 공유와 선택해 쓰세요."
          : "챗봇 ID를 아래에서 연결하면 실제 SNOWCHAT 챗봇 링크로 바뀌며, 지금은 시연용 링크로 바로 테스트할 수 있어요."}
        {!id && isDemo && <span className="sl-demo">시연 과제</span>}
      </p>

      <style jsx>{`
        .sl {
          border: 1px solid var(--line, #dfe4ee);
          border-radius: 10px;
          padding: 12px 14px;
          background: #fff;
          font-size: 13px;
          color: var(--ink, #14213d);
        }
        .sl-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .sl-title,
        .sl-btn,
        .sl-test,
        .sl-url {
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .sl-title {
          font-size: 14px;
          color: #1b3b7a;
        }
        .sl-tag {
          font-size: 11px;
          font-weight: 700;
          padding: 1px 8px;
          border-radius: 999px;
          background: #1b3b7a;
          color: #fff;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }
        .sl-desc {
          margin: 4px 0 0;
          font-size: 12px;
          line-height: 1.5;
          color: var(--muted, #5b6577);
        }
        .sl-row {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-top: 8px;
          flex-wrap: wrap;
        }
        .sl-url {
          flex: 1 1 280px;
          min-width: 0;
          padding: 0 10px;
          border: 1px solid var(--line, #dfe4ee);
          border-radius: 8px;
          background: #f7f9fc;
          color: var(--muted, #5b6577);
        }
        .sl-url input {
          flex: 1;
          min-width: 0;
          border: 0;
          background: transparent;
          padding: 8px 0;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 12px;
          color: var(--ink, #14213d);
          outline: none;
          text-overflow: ellipsis;
        }
        .sl-btn {
          flex: none;
          padding: 8px 14px;
          border: 0;
          border-radius: 8px;
          background: #1b3b7a;
          color: #fff;
          font: inherit;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }
        .sl-btn.done {
          background: var(--pass, #17794a);
        }
        .sl-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .sl-test {
          flex: none;
          padding: 7px 10px;
          border-radius: 8px;
          color: #1b3b7a;
          font-size: 12.5px;
          font-weight: 600;
          text-decoration: none;
        }
        .sl-test:hover {
          background: var(--brand-soft, #e8eefc);
        }
        .sl-test.off {
          opacity: 0.5;
          pointer-events: none;
        }
        .sl-note {
          margin: 8px 0 0;
          font-size: 12px;
          color: #8a6100;
          line-height: 1.5;
        }
        .sl-demo {
          margin-left: 6px;
          font-size: 11px;
          font-weight: 700;
          padding: 0 6px;
          border-radius: 999px;
          border: 1px dashed #e0b44a;
        }
        @media (max-width: 640px) {
          .sl-btn,
          .sl-test {
            flex: 1 1 auto;
            justify-content: center;
          }
        }
      `}</style>
    </div>
  );
}
