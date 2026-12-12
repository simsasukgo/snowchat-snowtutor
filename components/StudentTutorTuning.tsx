"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Msg } from "@/lib/types";
import type { Built, PlanStep } from "@/lib/v6-types";

export type TunedMsg = Msg & {
  previousContent?: string;
  tunedNote?: string;
};

export type StudentTutorTuningProps = {
  title: string;
  version: string;
  built: Built;
  steps: PlanStep[];
  chat: TunedMsg[];
  busy: string;
  onClearChat: () => void;
  onSendMessage: (text: string) => Promise<void>;
  onTuneReply: (assistantIndex: number, studentMessage: string, assistantReply: string, feedback: string) => Promise<void>;
};

const QUICK_FEEDBACK = [
  "힌트를 덜 직접적으로",
  "먼저 기초 질문으로 내려가게",
  "답변을 더 짧고 명확하게",
  "학생 시도를 먼저 물어보게",
];

const bold = (text: string) => text.split(/\*\*(.+?)\*\*/g).map((part, j) => (j % 2 ? <b key={j}>{part}</b> : part));

const isRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const rowCells = (line: string) => line.trim().slice(1, -1).split("|").map((c) => c.trim());

// 튜터의 풀이 기록은 마크다운 표로 옵니다. 표 부분만 표로 그리고, 복사는 원문 그대로 합니다(교수 보고서에 붙여 넣기용).
function renderReply(text: string) {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  let buffer: string[] = [];
  const flush = () => {
    if (buffer.length) out.push(<span key={out.length}>{bold(buffer.join("\n"))}</span>);
    buffer = [];
  };
  for (let i = 0; i < lines.length; i++) {
    if (!(isRow(lines[i]) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? ""))) {
      buffer.push(lines[i]);
      continue;
    }
    flush();
    const start = i;
    const head = rowCells(lines[i]);
    const rows: string[][] = [];
    for (i += 2; i < lines.length && isRow(lines[i]); i++) rows.push(rowCells(lines[i]));
    const raw = lines.slice(start, i).join("\n");
    i--;
    out.push(
      <div key={out.length} className="reply-table">
        <table>
          <thead><tr>{head.map((c, j) => <th key={j}>{c}</th>)}</tr></thead>
          <tbody>{rows.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{bold(c)}</td>)}</tr>)}</tbody>
        </table>
        <button type="button" className="tune-link" onClick={() => navigator.clipboard?.writeText(raw)}>표 복사 (과제로 낼 때)</button>
      </div>,
    );
  }
  flush();
  return out;
}

function stepHits(steps: PlanStep[], text: string): Set<number> {
  const hits = new Set<number>();
  if (!text) return hits;
  // 상태 줄 "[1번 문제 · 2/4단계 · 힌트 0/3]"은 앞의 수(2)가 현재 단계이고, 뒤의 수(4)는 전체 단계 수입니다.
  const status = text.match(/(\d+)\s*\/\s*\d+\s*단계/);
  const current = status ? steps[Number(status[1]) - 1] : undefined;
  if (current) return hits.add(current.id);
  for (const s of steps) {
    if (new RegExp(`(^|[^0-9/])${s.id}\\s*단계`).test(text)) hits.add(s.id);
  }
  if (hits.size) return hits;
  for (const s of steps) {
    const label = s.concept || s.goal || "";
    if (label.length >= 2 && text.includes(label)) hits.add(s.id);
  }
  return hits;
}

export default function StudentTutorTuning({
  title,
  version,
  built,
  steps,
  chat,
  busy,
  onClearChat,
  onSendMessage,
  onTuneReply,
}: StudentTutorTuningProps) {
  const [input, setInput] = useState("");
  const [tuneAt, setTuneAt] = useState<number | null>(null);
  const [chips, setChips] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [tuning, setTuning] = useState(false);
  const [showPrev, setShowPrev] = useState<Record<number, boolean>>({});
  const endRef = useRef<HTMLDivElement>(null);

  const locked = !!busy || tuning;
  const lastReply = useMemo(() => [...chat].reverse().find((m) => m.role === "assistant")?.content ?? "", [chat]);
  const hits = useMemo(() => stepHits(steps, lastReply), [steps, lastReply]);
  const currentId = hits.size ? Math.max(...hits) : null;

  useEffect(() => {
    if (chat.length) endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chat.length, busy]);

  useEffect(() => {
    if (tuneAt !== null && chat[tuneAt]?.role !== "assistant") setTuneAt(null);
  }, [chat, tuneAt]);

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || locked) return;
    setInput("");
    await onSendMessage(text);
  };

  const feedback = [...chips, note.trim()].filter(Boolean).join(" / ");

  const submitTune = async (i: number) => {
    const reply = chat[i];
    if (!reply || reply.role !== "assistant" || !feedback || locked) return;
    let student = "";
    for (let j = i - 1; j >= 0; j--) {
      if (chat[j].role === "user") {
        student = chat[j].content;
        break;
      }
    }
    setTuning(true);
    try {
      await onTuneReply(i, student, reply.content, feedback);
      setTuneAt(null);
      setChips([]);
      setNote("");
      setShowPrev((s) => ({ ...s, [i]: false }));
    } finally {
      setTuning(false);
    }
  };

  const extraRules = built.extraRules ?? [];

  return (
    <section className="card mt" id="try">
      <style>{TUNING_CSS}</style>
      <p className="who">학생이 보는 화면 · 대화형 튜닝</p>
      <h2>학생 입장에서 써 보고 바로 다듬기</h2>
      <p className="hint">
        &ldquo;그냥 답 알려 주세요&rdquo;나 틀린 답을 넣어 보세요. 마음에 들지 않는 답변은 말풍선 아래 <b>이 답변 다듬기</b>로 바로 고칠 수 있습니다.
      </p>

      <div className="tuning-layout">
        <div className="tuning-chat">
          <div className="chathead">
            <div className="row gap">
              <b>{title} 튜터</b>
              <span className="tune-version">{version}</span>
            </div>
            <span>SNOWCHAT API로 실행</span>
          </div>

          <div className="msgs">
            {!chat.length && (
              <div className="empty">
                <p><b>{title}</b></p>
                <div className="sugg">
                  {built.suggested.map((s) => (
                    <button key={s} type="button" className="chip" disabled={locked} onClick={() => send(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {chat.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="bubble user">{m.content}</div>
              ) : (
                <div key={i} className="tune-turn">
                  <div className="bubble assistant">{renderReply(m.content)}</div>
                  <div className="tune-meta">
                    {m.tunedNote && <span className="tune-badge" title={m.tunedNote}>규칙 반영됨</span>}
                    {m.previousContent !== undefined && (
                      <button type="button" className="tune-link" onClick={() => setShowPrev((s) => ({ ...s, [i]: !s[i] }))}>
                        {showPrev[i] ? "이전 답변 접기" : "이전 답변 비교"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="tune-link strong"
                      disabled={locked}
                      onClick={() => {
                        if (tuneAt === i) setTuneAt(null);
                        else {
                          setTuneAt(i);
                          setChips([]);
                          setNote("");
                        }
                      }}
                    >
                      {tuneAt === i ? "다듬기 닫기" : "이 답변 다듬기"}
                    </button>
                  </div>
                  {m.tunedNote && <p className="tune-note">반영한 피드백: {m.tunedNote}</p>}
                  {showPrev[i] && m.previousContent !== undefined && (
                    <div className="tune-prev">
                      <span>이전 답변</span>
                      <div>{renderReply(m.previousContent)}</div>
                    </div>
                  )}
                  {tuneAt === i && (
                    <div className="tune-bar">
                      <b>이 답변을 어떻게 바꿀까요?</b>
                      <div className="tune-chips">
                        {QUICK_FEEDBACK.map((c) => (
                          <button
                            key={c}
                            type="button"
                            className={`chip ${chips.includes(c) ? "sel" : ""}`}
                            onClick={() => setChips((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]))}
                          >
                            {c}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="예: 피벗 개념을 먼저 물어보고 나서 다음 단계로 넘어가게"
                      />
                      <div className="row between">
                        <span className="hint">{feedback ? `보낼 피드백: ${feedback}` : "칩을 고르거나 직접 적어 주세요"}</span>
                        <button type="button" className="primary" disabled={!feedback || locked} onClick={() => submitTune(i)}>
                          {tuning ? "반영 중…" : "규칙 반영 후 다시 답받기"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ),
            )}

            {(busy === "튜터가 답하는 중" || tuning) && (
              <div className="bubble assistant typing" role="status" aria-live="polite">
                <span className="dots" aria-hidden="true"><b /><b /><b /></span>
                {tuning ? "피드백을 반영해 다시 답하는 중" : "튜터가 답을 생각하고 있어요"}
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <textarea
              rows={2}
              value={input}
              disabled={locked}
              onChange={(e) => setInput(e.target.value)}
              placeholder={locked ? "응답을 기다리는 중이에요" : "답이나 질문을 입력하세요"}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
            />
            <div className="row gap">
              <button type="button" className="ghost" disabled={locked || !chat.length} onClick={onClearChat}>새 대화</button>
              <button className="primary" disabled={locked || !input.trim()}>보내기</button>
            </div>
          </form>
        </div>

        <aside className="tuning-panel">
          <div className="tune-section">
            <h4>
              선수 개념 진행 <small>{currentId === null ? "대화 시작 전" : `${currentId}단계 진행 추정`}</small>
            </h4>
            <ol className="ladder-track">
              {steps.map((s, idx) => {
                const isTask = s.kind === "task";
                const hit = hits.has(s.id);
                const past = currentId !== null && s.id < currentId;
                return (
                  <li key={s.id} className={`ladder-node ${hit ? "hit" : ""} ${past ? "past" : ""}`}>
                    <i>{isTask ? "★" : idx + 1}</i>
                    <div>
                      <div className="ladder-kind">
                        {isTask ? "과제" : s.concept || s.goal || `${idx + 1}단계`}
                        {s.id === currentId && <em>현재 진행</em>}
                      </div>
                      <p>{s.question}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="tune-section">
            <h4>
              반영된 보완 규칙 <small>{extraRules.length}개</small>
            </h4>
            {extraRules.length ? (
              <ul className="tune-rules">
                {extraRules.map((r, i) => (
                  <li key={`${i}-${r}`}>{r}</li>
                ))}
              </ul>
            ) : (
              <p className="hint">답변을 다듬으면 보완 규칙이 여기에 쌓이고 설계서와 PDF에 자동 반영됩니다.</p>
            )}
          </div>
        </aside>
      </div>
      <p className="hint mt-sm">대화는 이 브라우저에만 있고 저장하지 않습니다.</p>
    </section>
  );
}

const TUNING_CSS = `
.reply-table { white-space: normal; overflow-x: auto; margin: 8px 0 2px; }
.reply-table table { border-collapse: collapse; font-size: 12.5px; background: #fff; }
.reply-table th, .reply-table td { border: 1px solid var(--line); padding: 4px 8px; text-align: left; }
.tuning-layout { display: grid; grid-template-columns: 1.55fr 1fr; gap: 14px; margin-top: 14px; align-items: start; }
@media (max-width: 960px) { .tuning-layout { grid-template-columns: 1fr; } }
.tuning-chat { border: 1px solid var(--line); border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; height: 580px; background: #fff; min-width: 0; }
.tune-version { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: var(--brand); color: #fff; }
.tune-turn { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
.tune-turn .bubble { max-width: 86%; }
.tune-meta { display: flex; gap: 10px; align-items: center; padding-left: 4px; }
.tune-link { border: 0; background: none; padding: 0; font-size: 12px; color: var(--muted); border-radius: 4px; cursor: pointer; }
.tune-link.strong { color: var(--brand); font-weight: 600; }
.tune-link:hover:not(:disabled) { text-decoration: underline; }
.tune-badge { font-size: 11px; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: var(--pass-soft); color: var(--pass); }
.tune-note { margin: 0; padding-left: 4px; font-size: 12px; color: var(--pass); }
.tune-prev { width: 86%; border: 1px dashed var(--line); border-radius: 10px; padding: 8px 12px; font-size: 13px; color: var(--muted); white-space: pre-wrap; background: #fafafa; }
.tune-prev span { display: block; font-size: 11px; font-weight: 700; margin-bottom: 4px; }
.tune-bar { width: 100%; border: 1px solid var(--brand); border-radius: 12px; padding: 12px 14px; background: #fafbff; display: grid; gap: 8px; font-size: 13px; }
.tune-bar textarea { margin: 0; }
.tune-bar .primary { padding: 8px 14px; font-size: 13px; }
.tune-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.tuning-panel { border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; background: #fcfdff; display: grid; gap: 14px; min-width: 0; }
.tune-section h4 { margin: 0 0 8px; font-size: 14px; display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.tune-section h4 small { font-size: 12px; font-weight: 500; color: var(--muted); }
.ladder-track { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.ladder-node { display: flex; gap: 10px; align-items: flex-start; padding: 8px 10px; border: 1px solid var(--line); border-radius: 10px; background: #fff; }
.ladder-node i { font-style: normal; flex: none; width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; background: var(--line); font-size: 12px; font-weight: 700; }
.ladder-node .ladder-kind { font-size: 12px; font-weight: 700; color: var(--muted); display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.ladder-node .ladder-kind em { font-style: normal; font-size: 11px; padding: 1px 7px; border-radius: 999px; background: var(--brand); color: #fff; }
.ladder-node p { margin: 2px 0 0; font-size: 12.5px; line-height: 1.45; }
.ladder-node.past i { background: var(--pass-soft); color: var(--pass); }
.ladder-node.hit { border-color: var(--brand); background: var(--brand-soft); }
.ladder-node.hit i { background: var(--brand); color: #fff; }
.ladder-node.hit .ladder-kind { color: var(--brand); }
.tune-rules { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.tune-rules li { font-size: 13px; padding: 8px 10px; border: 1px solid #cfe6d9; border-radius: 9px; background: var(--pass-soft); color: var(--ink); line-height: 1.45; }
`;
