"use client";

// 학생 전용 학습 화면. 대화가 끝나면 서버가 HMAC 서명한 풀이 기록과 검증코드를 발급합니다(Zero-DB).
// 정답·단계표는 이 화면에 표시하지 않습니다.
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  FileText,
  Loader2,
  RotateCcw,
  Send,
  ShieldCheck,
} from "lucide-react";
import { BrandMark } from "@/components/BrandLogo";

type ChatMsg = { role: "user" | "assistant"; content: string };

type LearnResponse = {
  answer: string;
  signedRecord: string | null;
  verificationCode: string | null;
  mock: boolean;
  botScope: string;
  problem?: string;
  title?: string;
};

const SUGGESTED = ["1번 문제 시작", "내 풀이 기록 보여 줘"];
const I = { strokeWidth: 1.85, "aria-hidden": true } as const;

const accessCode = () => {
  try {
    return localStorage.getItem("tutorlab-code") || "";
  } catch {
    return "";
  }
};

async function postLearn(body: { bot?: string; demo?: string; messages: ChatMsg[] }, retried = false): Promise<LearnResponse> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const code = accessCode();
  if (code) headers["x-access-code"] = code;
  const res = await fetch("/api/learn", { method: "POST", headers, body: JSON.stringify(body) });
  if (res.status === 401 && !retried) {
    const input = window.prompt("접속 코드를 입력해 주세요.");
    if (input) {
      try {
        localStorage.setItem("tutorlab-code", input.trim());
      } catch {}
      return postLearn(body, true);
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data as LearnResponse;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 클립보드 권한이 없는 환경용 대체 경로
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

function LearnInner() {
  const params = useSearchParams();
  const bot = params.get("bot")?.trim() || undefined;
  const demoParam = params.get("demo")?.trim();
  const demo = demoParam === "s7" || demoParam === "s8" ? demoParam : bot ? undefined : "s7";
  const queryTitle = params.get("title")?.trim() || "";
  const course = params.get("course")?.trim() || "";
  const queryProblem = params.get("problem")?.trim() || "";

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mock, setMock] = useState<boolean>(!bot);
  const [serverTitle, setServerTitle] = useState("");
  const [serverProblem, setServerProblem] = useState("");
  const [problemOpen, setProblemOpen] = useState(true);
  const [record, setRecord] = useState<{ text: string; code: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const title = queryTitle || serverTitle || "과제 튜터";
  const problem = queryProblem || serverProblem;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading, record]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || loading) return;
    const next: ChatMsg[] = [...messages, { role: "user", content }];
    setMessages(next);
    setInput("");
    setError("");
    setLoading(true);
    try {
      const data = await postLearn({ bot, demo, messages: next });
      setMessages([...next, { role: "assistant", content: data.answer }]);
      setMock(data.mock);
      if (data.title) setServerTitle(data.title);
      if (data.problem) setServerProblem(data.problem);
      if (data.signedRecord && data.verificationCode) {
        const body = data.signedRecord.includes("[검증코드:")
          ? data.signedRecord
          : `${data.signedRecord.trimEnd()}\n\n[검증코드: ${data.verificationCode}]`;
        setRecord({ text: body, code: data.verificationCode });
        setCopied(false);
      }
    } catch (e) {
      setMessages(messages);
      setInput(content);
      setError(e instanceof Error ? e.message : "응답을 받지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setLoading(false);
    }
  };

  const reset = () => {
    if (loading) return;
    setMessages([]);
    setInput("");
    setError("");
    setRecord(null);
    setCopied(false);
  };

  return (
    <div className="lp">
      <header className="lp-head">
        <div className="lp-brand">
          <BrandMark size={30} />
          <span className="lp-word">
            <b>SNOW</b>TUTOR
          </span>
        </div>
        <div className="lp-titles">
          {course && <span className="lp-course">{course}</span>}
          <h1>{title}</h1>
        </div>
        <span className={`lp-mode ${bot && !mock ? "live" : "demo"}`}>
          <ShieldCheck size={13} {...I} />
          {bot && !mock ? "SNOWCHAT 연동 · 서명 발급" : "시연 모드 · 서명 발급"}
        </span>
      </header>

      <main className="lp-main">
        {problem && (
          <section className="lp-problem">
            <button type="button" className="lp-problem-head" aria-expanded={problemOpen} onClick={() => setProblemOpen((v) => !v)}>
              <FileText size={15} {...I} />
              <b>과제 문항</b>
              <span className="lp-grow" />
              {problemOpen ? <ChevronUp size={15} {...I} /> : <ChevronDown size={15} {...I} />}
            </button>
            {problemOpen && <p className="lp-problem-body">{problem}</p>}
          </section>
        )}

        <section className="lp-chat" aria-label="튜터와 대화">
          <div className="lp-msgs">
            {!messages.length && (
              <div className="lp-empty">
                <p>튜터는 정답을 바로 알려 주지 않고 한 단계씩 질문해요. 아래 버튼으로 시작해 보세요.</p>
                <div className="lp-sugg">
                  {SUGGESTED.map((s) => (
                    <button key={s} type="button" disabled={loading} onClick={() => send(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`lp-bubble ${m.role}`}>
                {m.content}
              </div>
            ))}
            {loading && (
              <div className="lp-bubble assistant lp-typing" role="status" aria-live="polite">
                <Loader2 size={14} className="lp-spin" {...I} />
                튜터가 답을 생각하고 있어요
              </div>
            )}
            <div ref={endRef} />
          </div>

          {error && (
            <p className="lp-error" role="alert">
              {error}
            </p>
          )}

          <form
            className="lp-composer"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <textarea
              rows={2}
              value={input}
              disabled={loading}
              aria-label="튜터에게 보낼 메시지"
              placeholder={loading ? "응답을 기다리는 중이에요" : "답이나 질문을 입력하세요 (Enter 전송 · Shift+Enter 줄바꿈)"}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
            />
            <button type="submit" className="lp-send" disabled={loading || !input.trim()}>
              <Send size={15} {...I} />
              <span>보내기</span>
            </button>
          </form>
        </section>

        {record && (
          <section className="lp-record" aria-live="polite">
            <div className="lp-record-head">
              <BadgeCheck size={18} {...I} />
              <b>서명된 풀이 기록 발급 완료</b>
              <span className="lp-code">검증코드 {record.code}</span>
            </div>
            <pre className="lp-record-body">{record.text}</pre>
            <div className="lp-record-actions">
              <button
                type="button"
                className={`lp-copy ${copied ? "done" : ""}`}
                onClick={async () => setCopied(await copyText(record.text))}
              >
                {copied ? <Check size={15} {...I} /> : <ClipboardCopy size={15} {...I} />}
                {copied ? "복사했어요" : "검증코드 포함 기록 복사"}
              </button>
            </div>
            <p className="lp-record-note">표를 1글자라도 고치거나 다른 학생의 코드를 복사하면 교수자 검증에서 자동으로 감지됩니다.</p>
          </section>
        )}

        <footer className="lp-foot">
          <button type="button" className="lp-ghost" disabled={loading || (!messages.length && !record)} onClick={reset}>
            <RotateCcw size={14} {...I} />
            새 대화 시작
          </button>
          <a className="lp-link" href="/">
            <ArrowLeft size={14} {...I} />
            교수자 스튜디오로 돌아가기
          </a>
        </footer>
        <p className="lp-privacy">대화 내용은 서버에 저장하지 않습니다. 이 창을 닫기 전에 발급된 기록을 복사해 제출하세요.</p>
      </main>

      <style jsx>{`
        .lp {
          --c: #1b3b7a;
          --c-soft: #e8eefc;
          --ink: #14213d;
          --muted: #5b6577;
          --line: #dfe4ee;
          --ok: #17794a;
          --ok-soft: #e6f4ec;
          min-height: 100vh;
          background: #f5f7fb;
          color: var(--ink);
          font-family: system-ui, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
          font-size: 15px;
          line-height: 1.55;
        }
        .lp-head {
          position: sticky;
          top: 0;
          z-index: 10;
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 10px 20px;
          background: #fff;
          border-bottom: 1px solid var(--line);
        }
        .lp-brand {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          flex: none;
        }
        .lp-word {
          font-weight: 800;
          letter-spacing: 0.02em;
          color: #f2ae00;
          font-size: 15px;
        }
        .lp-word b {
          color: var(--c);
        }
        .lp-titles {
          flex: 1;
          min-width: 0;
          display: flex;
          align-items: baseline;
          gap: 8px;
          padding-left: 14px;
          border-left: 1px solid var(--line);
        }
        .lp-course {
          flex: none;
          font-size: 12px;
          color: var(--muted);
        }
        h1 {
          margin: 0;
          font-size: 16px;
          font-weight: 700;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .lp-mode {
          flex: none;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 3px 10px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 700;
        }
        .lp-mode.live {
          background: var(--c);
          color: #fff;
        }
        .lp-mode.demo {
          background: #fff;
          color: var(--c);
          border: 1px dashed #9fb2db;
        }
        .lp-main {
          max-width: 760px;
          margin: 0 auto;
          padding: 18px 16px 40px;
          display: grid;
          gap: 12px;
        }
        .lp-problem {
          background: #fff;
          border: 1px solid var(--line);
          border-radius: 12px;
          overflow: hidden;
        }
        .lp-problem-head {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 10px 14px;
          border: 0;
          background: var(--c-soft);
          color: var(--c);
          font: inherit;
          font-size: 14px;
          cursor: pointer;
        }
        .lp-grow {
          flex: 1;
        }
        .lp-problem-body {
          margin: 0;
          padding: 12px 14px;
          white-space: pre-wrap;
          font-size: 14.5px;
        }
        .lp-chat {
          background: #fff;
          border: 1px solid var(--line);
          border-radius: 14px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
        }
        .lp-msgs {
          min-height: 320px;
          max-height: 58vh;
          overflow-y: auto;
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .lp-empty {
          margin: auto 0;
          text-align: center;
          color: var(--muted);
          font-size: 14px;
        }
        .lp-empty p {
          margin: 0 0 12px;
        }
        .lp-sugg {
          display: flex;
          justify-content: center;
          flex-wrap: wrap;
          gap: 8px;
        }
        .lp-sugg button {
          padding: 8px 16px;
          border-radius: 999px;
          border: 1px solid #b9c8ef;
          background: #fff;
          color: var(--c);
          font: inherit;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
        }
        .lp-sugg button:hover:not(:disabled) {
          background: var(--c-soft);
        }
        .lp-bubble {
          max-width: 86%;
          padding: 9px 13px;
          border-radius: 14px;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
          font-size: 14.5px;
        }
        .lp-bubble.user {
          align-self: flex-end;
          background: var(--c);
          color: #fff;
          border-bottom-right-radius: 4px;
        }
        .lp-bubble.assistant {
          align-self: flex-start;
          background: #f1f4fa;
          border-bottom-left-radius: 4px;
        }
        .lp-typing {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          color: var(--muted);
        }
        .lp-typing :global(.lp-spin) {
          animation: lp-spin 1s linear infinite;
        }
        @keyframes lp-spin {
          to {
            transform: rotate(360deg);
          }
        }
        .lp-error {
          margin: 0;
          padding: 8px 16px;
          font-size: 13px;
          color: #b3261e;
          background: #fdecea;
        }
        .lp-composer {
          display: flex;
          gap: 8px;
          align-items: flex-end;
          padding: 10px 12px;
          border-top: 1px solid var(--line);
        }
        .lp-composer textarea {
          flex: 1;
          min-width: 0;
          resize: none;
          padding: 9px 12px;
          border: 1px solid var(--line);
          border-radius: 10px;
          font: inherit;
          font-size: 14.5px;
          color: var(--ink);
        }
        .lp-composer textarea:focus {
          outline: 2px solid #9fb2db;
          outline-offset: 0;
          border-color: var(--c);
        }
        .lp-send {
          flex: none;
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 10px 16px;
          border: 0;
          border-radius: 10px;
          background: var(--c);
          color: #fff;
          font: inherit;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
        }
        .lp-send:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .lp-record {
          border: 1.5px solid #8fd1ac;
          border-radius: 14px;
          background: var(--ok-soft);
          padding: 14px 16px;
          display: grid;
          gap: 10px;
          box-shadow: 0 6px 18px rgba(23, 121, 74, 0.12);
        }
        .lp-record-head {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
          color: var(--ok);
          font-size: 15px;
        }
        .lp-code {
          margin-left: auto;
          padding: 2px 9px;
          border-radius: 999px;
          background: #fff;
          border: 1px solid #b7e4c7;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 12px;
          font-weight: 700;
        }
        .lp-record-body {
          margin: 0;
          max-height: 260px;
          overflow: auto;
          padding: 10px 12px;
          border-radius: 10px;
          border: 1px solid #b7e4c7;
          background: #fff;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 12.5px;
          line-height: 1.5;
          white-space: pre;
          color: var(--ink);
        }
        .lp-record-actions {
          display: flex;
        }
        .lp-copy {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 10px 18px;
          border: 0;
          border-radius: 10px;
          background: var(--ok);
          color: #fff;
          font: inherit;
          font-size: 14.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .lp-copy.done {
          background: var(--c);
        }
        .lp-record-note {
          margin: 0;
          font-size: 12.5px;
          color: #2f5f45;
        }
        .lp-foot {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .lp-ghost,
        .lp-link {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 8px 14px;
          border-radius: 10px;
          font: inherit;
          font-size: 13.5px;
          font-weight: 600;
          text-decoration: none;
        }
        .lp-ghost {
          border: 1px solid var(--line);
          background: #fff;
          color: var(--ink);
          cursor: pointer;
        }
        .lp-ghost:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .lp-link {
          color: var(--c);
        }
        .lp-link:hover {
          background: var(--c-soft);
        }
        .lp-privacy {
          margin: 0;
          font-size: 12px;
          color: var(--muted);
          text-align: center;
        }
        @media (max-width: 640px) {
          .lp-head {
            flex-wrap: wrap;
            gap: 8px 10px;
            padding: 8px 12px;
          }
          .lp-titles {
            order: 3;
            flex-basis: 100%;
            padding-left: 0;
            border-left: 0;
          }
          .lp-mode {
            margin-left: auto;
            font-size: 11px;
          }
          .lp-main {
            padding: 12px 10px 32px;
          }
          .lp-msgs {
            min-height: 260px;
            padding: 12px;
          }
          .lp-bubble {
            max-width: 92%;
          }
          .lp-send span {
            display: none;
          }
          .lp-copy {
            width: 100%;
            justify-content: center;
          }
        }
      `}</style>
    </div>
  );
}

export default function LearnPage() {
  return (
    <Suspense
      fallback={
        <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "#5b6577", fontSize: 14 }}>
          학습 화면을 불러오는 중이에요
        </div>
      }
    >
      <LearnInner />
    </Suspense>
  );
}
