"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Copy, CornerDownRight, CornerUpRight, Flag, RotateCcw, Send, SlidersHorizontal } from "lucide-react";
import type { Msg } from "@/lib/types";
import { BrandMark } from "./BrandLogo";
import type { Built, PlanStep } from "@/lib/v6-types";

export type TunedMsg = Msg & {
  previousContent?: string;
  tunedNote?: string;
};

export type StudentTutorTuningProps = {
  problem: string;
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

// 표 원문을 복사하고 잠깐 "복사됨"으로 바꿔 보여 줍니다.
function CopyTableButton({ raw }: { raw: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      className="tune-link icon-btn"
      onClick={() => {
        navigator.clipboard?.writeText(raw).then(() => setCopied(true), () => undefined);
      }}
    >
      {copied ? <Check size={13} strokeWidth={1.85} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.85} aria-hidden="true" />}
      {copied ? "복사됨" : "표 복사 (과제로 낼 때)"}
    </button>
  );
}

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
        <CopyTableButton raw={raw} />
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

// ---------- 기초 질문 강등/복귀 판정 ----------

const FOUNDATION_PHRASES = /기초\s*질문|더\s*쉬운\s*질문|한\s*단계\s*아래|기초부터|기초적인\s*질문/;
const NOT_FOUNDATION = /\|\s*단계\s*\|[^\n]*판정|원래\s*질문으로\s*돌아/;
const norm = (s: string) => s.replace(/[\s?？!.,·:;"'“”‘’()[\]{}]/g, "");
// 질문에서 핵심 어절(조사·어미가 붙어도 4자 이상인 어절)을 뽑는다.
const keyWords = (q: string) =>
  q
    .split(/\s+/)
    .map((w) => norm(w))
    .filter((w) => w.length >= 4);

// 이 단계의 기초 질문이 답변에 나왔는지 본다: 질문 앞 12자, 또는 핵심 어절 2개 이상.
function matchesFoundation(s: PlanStep, text: string): boolean {
  const f = s.foundation;
  if (!f?.question?.trim() || !text) return false;
  const body = norm(text);
  const q = norm(f.question);
  if (q.length >= 12 ? body.includes(q.slice(0, 12)) : q.length >= 4 && body.includes(q)) return true;
  const words = keyWords(f.question);
  return words.length >= 2 && words.filter((w) => body.includes(w)).length >= 2;
}

export function isFoundationTurn(steps: PlanStep[], replyText: string): boolean {
  if (!replyText || NOT_FOUNDATION.test(replyText)) return false;
  if (FOUNDATION_PHRASES.test(replyText)) return true;
  return steps.some((s) => matchesFoundation(s, replyText));
}

type TurnInfo = { stepId: number | null; foundation: boolean; returned: boolean };

// assistant 턴마다 단계·기초 질문 여부·본 개념 복귀 여부를 계산한다. 단계가 안 보이면 직전 단계를 이어받는다.
function turnInfos(steps: PlanStep[], chat: TunedMsg[]): Record<number, TurnInfo> {
  const out: Record<number, TurnInfo> = {};
  let prev: TurnInfo | null = null;
  chat.forEach((m, i) => {
    if (m.role !== "assistant") return;
    const hits = stepHits(steps, m.content);
    let stepId = hits.size ? Math.max(...hits) : null;
    const cur = steps.find((s) => s.id === stepId);
    const foundation = isFoundationTurn(cur ? [cur] : steps, m.content);
    if (stepId === null && foundation) stepId = steps.find((s) => matchesFoundation(s, m.content))?.id ?? null;
    if (stepId === null) stepId = prev?.stepId ?? null;
    const info: TurnInfo = { stepId, foundation, returned: !!prev?.foundation && !foundation };
    out[i] = info;
    prev = info;
  });
  return out;
}

export default function StudentTutorTuning({
  problem,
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
  const [showTools, setShowTools] = useState(false);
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
  const turns = useMemo(() => turnInfos(steps, chat), [steps, chat]);
  const lastTurn = useMemo(() => {
    for (let i = chat.length - 1; i >= 0; i--) if (turns[i]) return turns[i];
    return null;
  }, [chat, turns]);
  const currentId = hits.size ? Math.max(...hits) : lastTurn?.stepId ?? null;
  const inFoundation = !!lastTurn?.foundation;

  const stepIndex = (id: number) => steps.findIndex((s) => s.id === id);
  const stepName = (id: number | null) => {
    if (id === null) return null;
    const idx = stepIndex(id);
    const s = steps[idx];
    if (!s) return `${id}단계`;
    return s.kind === "task" ? "과제 단계" : `${idx + 1}단계 · ${s.concept || s.goal || "개념"}`;
  };
  const currentNo = currentId === null ? null : stepIndex(currentId) + 1 || currentId;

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
      <div className="row between gap">
        <h2>{showTools ? "전체 질문과 답변 다듬기" : "학생 입장에서 써 보고 바로 다듬기"}</h2>
        <button className="ghost icon-btn" type="button" aria-expanded={showTools} disabled={locked}
          onClick={() => setShowTools(!showTools)}>
          <SlidersHorizontal size={15} /> {showTools ? "교수자 도구 닫기" : "교수자 도구 열기"}
        </button>
      </div>
      <p className="hint">
        {showTools
          ? "전체 단계는 교수자만 확인해요. 마음에 안 드는 답변은 이 답변 다듬기로 고칠 수 있어요."
          : "답을 요구하거나 일부러 틀려 보세요. 실제 학생은 공유받은 SNOWCHAT에서 풀어요."}
      </p>

      {showTools && <div className={`tune-status ${currentId === null ? "idle" : inFoundation ? "down" : "on"}`} role="status" aria-live="polite">
        <span className="tune-status-badge">
          {currentId !== null && inFoundation && <CornerDownRight size={13} strokeWidth={1.85} aria-hidden="true" />}
          {currentId === null
            ? "대화 시작 전"
            : inFoundation
              ? `${steps[stepIndex(currentId)]?.kind === "task" ? "과제 단계" : `${currentNo}단계`} 기초 질문 중`
              : `${steps[stepIndex(currentId)]?.kind === "task" ? "과제 단계" : `${currentNo}단계`} 진행 중`}
        </span>
        <span className="tune-status-text">
          {currentId === null
            ? "메시지를 보내면 진행 단계가 여기에 표시돼요."
            : inFoundation
              ? "학생이 막혀 기초 개념부터 확인하고 있어요. 이해를 확인하고 개념을 연결한 뒤 본 개념으로 올라옵니다."
              : lastTurn?.returned
                ? "기초 개념을 확인·연결한 뒤 본 개념으로 돌아왔어요."
                : stepName(currentId)}
        </span>
      </div>}

      <div className={`tuning-layout${showTools ? "" : " student-only"}`}>
        <div className="tuning-chat">
          <div className="chathead">
            <div className="row gap">
              <span className="chat-avatar"><BrandMark size={26} simple /></span>
              <b>{title} 튜터</b>
              <span className="tune-version">{version}</span>
            </div>
            <span className={built.mock ? "chat-mode is-mock" : "chat-mode"}>{built.mock ? "체험 모드" : "SNOWCHAT API로 실행"}</span>
          </div>

          <details className="preview-problem" open={!chat.length}>
            <summary>과제 문항</summary>
            <p>{problem}</p>
          </details>
          <div className="msgs" role="log" aria-label="학생과 튜터의 대화">
            {!chat.length && (
              <div className="empty">
                <p><b>어떻게 시작할까요?</b></p>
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
                <div key={i} className={`tune-turn ${turns[i]?.foundation ? "is-foundation" : ""}`}>
                  {showTools && turns[i] && (turns[i].stepId !== null || turns[i].foundation || turns[i].returned) && (
                    <div className="turn-flags">
                      {turns[i].stepId !== null && <span className="turn-step">{stepName(turns[i].stepId)}</span>}
                      {turns[i].foundation && <span className="turn-down"><CornerDownRight size={13} strokeWidth={1.85} aria-hidden="true" />기초 질문으로 내려감</span>}
                      {turns[i].returned && <span className="turn-up"><CornerUpRight size={13} strokeWidth={1.85} aria-hidden="true" />개념 연결 후 복귀</span>}
                    </div>
                  )}
                  <div className="bubble assistant">{renderReply(m.content)}</div>
                  {showTools && <div className="tune-meta">
                    {m.tunedNote && <span className="tune-badge" title={m.tunedNote}>규칙 반영됨</span>}
                    {m.previousContent !== undefined && (
                      <button type="button" className="tune-link" onClick={() => setShowPrev((s) => ({ ...s, [i]: !s[i] }))}>
                        {showPrev[i] ? "이전 답변 접기" : "이전 답변 비교"}
                      </button>
                    )}
                    <button
                      type="button"
                      className="tune-link strong icon-btn"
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
                      <SlidersHorizontal size={13} strokeWidth={1.85} aria-hidden="true" />
                      {tuneAt === i ? "다듬기 닫기" : "이 답변 다듬기"}
                    </button>
                  </div>}
                  {showTools && m.tunedNote && <p className="tune-note">반영한 피드백: {m.tunedNote}</p>}
                  {showTools && showPrev[i] && m.previousContent !== undefined && (
                    <div className="tune-prev">
                      <span>이전 답변</span>
                      <div>{renderReply(m.previousContent)}</div>
                    </div>
                  )}
                  {showTools && tuneAt === i && (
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

          {!!chat.length && <div className="row gap preview-prompts">
            {["지금 단계 힌트 줘", "내 풀이 기록 보여 줘"].map((text) => (
              <button type="button" className="chip" key={text} disabled={locked} onClick={() => send(text)}>{text}</button>
            ))}
          </div>}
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
              <button type="button" className="ghost icon-btn" disabled={locked || !chat.length} onClick={() => {
                setInput(""); setChips([]); setNote(""); setShowPrev({}); setTuneAt(null); onClearChat();
              }}>
                <RotateCcw size={13} strokeWidth={1.85} aria-hidden="true" />
                새 대화
              </button>
              <button className="primary icon-btn" disabled={locked || !input.trim()}>
                <Send size={14} strokeWidth={1.85} aria-hidden="true" />
                보내기
              </button>
            </div>
          </form>
        </div>

        {showTools && <aside className="tuning-panel" aria-label="교수자 전용 도구">
          <div className="tune-section">
            <h4>
              선수 개념 진행{" "}
              <small>{currentId === null ? "대화 시작 전" : `${currentNo}단계 ${inFoundation ? "기초 질문 중" : "진행 추정"}`}</small>
            </h4>
            <ol className="ladder-track">
              {steps.map((s, idx) => {
                const isTask = s.kind === "task";
                const isCurrent = s.id === currentId;
                const hit = hits.has(s.id) || isCurrent;
                const past = currentId !== null && s.id < currentId;
                const f = s.foundation?.question?.trim() ? s.foundation : undefined;
                const down = isCurrent && inFoundation;
                return (
                  <li key={s.id} className={`ladder-node ${hit ? "hit" : ""} ${past ? "past" : ""} ${down ? "down" : ""}`}>
                    <i>{isTask ? <Flag size={12} strokeWidth={1.85} aria-label="과제" /> : idx + 1}</i>
                    <div>
                      <div className="ladder-kind">
                        {isTask ? "과제" : s.concept || s.goal || `${idx + 1}단계`}
                        {isCurrent && <em>{down ? "기초 질문 중" : "현재 진행"}</em>}
                        {f && !isCurrent && <span className="ladder-has-foundation">기초 질문 있음</span>}
                      </div>
                      <p>{s.question}</p>
                      {f && isCurrent && (
                        <div className={`ladder-foundation ${down ? "active" : ""}`}>
                          <b>
                            {down && <CornerDownRight size={12} strokeWidth={1.85} aria-hidden="true" />}
                            {down ? "현재 기초 질문 진행 중" : "기초 질문 (막히면 내려가요)"}
                          </b>
                          <p>{f.concept ? `[${f.concept}] ` : ""}{f.question}</p>
                        </div>
                      )}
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
        </aside>}
      </div>
      <p className="hint mt-sm">이름·학번은 입력하지 마세요. 대화는 이 브라우저에만 저장돼요.</p>
    </section>
  );
}

const TUNING_CSS = `
.icon-btn { display: inline-flex; align-items: center; gap: 5px; }
.reply-table { white-space: normal; overflow-x: auto; margin: 8px 0 2px; }
.reply-table table { border-collapse: collapse; font-size: 12.5px; background: #fff; }
.reply-table th, .reply-table td { border: 1px solid var(--line); padding: 4px 8px; text-align: left; }
.tuning-layout { display: grid; grid-template-columns: 1.55fr 1fr; gap: 14px; margin-top: 14px; align-items: start; }
.tuning-layout.student-only { grid-template-columns: minmax(0, 1fr); }
.preview-problem { padding: 9px 16px; background: #f4f7ff; font-size: 14px; overflow: auto; max-height: 150px; flex: none; }
.preview-problem summary { color: var(--brand); cursor: pointer; font-weight: 700; }
.preview-problem p { white-space: pre-wrap; overflow-wrap: anywhere; margin: 6px 0; }
.preview-prompts { padding: 8px 12px; }
.tuning-chat .msgs { min-height: 0; }
.tuning-chat .empty { margin: auto; padding: 8px; }
.tuning-chat .tune-turn { min-width: 0; }
.tuning-chat .chathead { gap: 8px; flex-wrap: wrap; }
.tuning-chat .composer textarea { min-width: 0; }
@media (max-width: 600px) {
  .tuning-chat .composer { display: grid; grid-template-columns: minmax(0,1fr); }
  .tuning-chat .composer .row { justify-content: space-between; }
  .tuning-chat .preview-prompts { gap: 4px; }
  .tuning-chat .preview-prompts .chip { font-size: 12px; padding: 5px 8px; }
  .tuning-chat .tune-turn .bubble { max-width: 100%; }
}
@media (max-width: 960px) { .tuning-layout { grid-template-columns: 1fr; } }
.tuning-chat { border: 1px solid var(--line); border-radius: 14px; overflow: hidden; display: flex; flex-direction: column; height: 580px; background: #fff; min-width: 0; }
.chathead .tune-version, .tune-version { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; background: var(--brand); color: #fff; }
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
.tune-status { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 12px; padding: 8px 12px; border: 1px solid var(--line); border-radius: 10px; background: #fafbfd; font-size: 13px; transition: background .25s, border-color .25s; }
.tune-status-badge { flex: none; display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 700; padding: 2px 10px; border-radius: 999px; background: var(--line); color: var(--ink); }
.tune-status-text { color: var(--muted); }
.tune-status.on { border-color: #b9c8f0; background: var(--brand-soft); }
.tune-status.on .tune-status-badge { background: var(--brand); color: #fff; }
.tune-status.down { border-color: #f2d48a; background: var(--skip-soft); }
.tune-status.down .tune-status-badge { background: #d98a00; color: #fff; }
.tune-status.down .tune-status-text { color: var(--skip); }
.turn-flags { display: flex; flex-wrap: wrap; gap: 5px; padding-left: 4px; }
.turn-flags span { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 700; padding: 1px 8px; border-radius: 999px; line-height: 1.6; }
.turn-step { background: var(--brand-soft); color: var(--brand); }
.turn-down { background: var(--skip-soft); color: var(--skip); border: 1px solid #f2d48a; }
.turn-up { background: var(--pass-soft); color: var(--pass); border: 1px solid #cfe6d9; }
.tune-turn.is-foundation .bubble.assistant { box-shadow: inset 3px 0 0 #e0a100; background: #fffaf0; }
.ladder-has-foundation { font-size: 10.5px; font-weight: 600; padding: 0 6px; border-radius: 999px; border: 1px dashed #e0b44a; color: var(--skip); }
.ladder-foundation { margin-top: 6px; padding: 6px 9px; border-radius: 8px; border: 1px dashed #e0b44a; background: #fffdf6; }
.ladder-foundation b { display: flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--skip); }
.ladder-foundation p { margin: 2px 0 0; font-size: 12px; color: var(--ink); }
.ladder-foundation.active { border-style: solid; border-color: #e0a100; background: var(--skip-soft); box-shadow: 0 0 0 3px rgba(224, 161, 0, .15); animation: tune-pulse 1.6s ease-in-out infinite; }
.ladder-node.down { border-color: #e0a100; background: #fffaf0; }
.ladder-node.down i { background: #d98a00; color: #fff; }
.ladder-node.down .ladder-kind { color: var(--skip); }
.ladder-node.down .ladder-kind em { background: #d98a00; }
@keyframes tune-pulse { 50% { box-shadow: 0 0 0 5px rgba(224, 161, 0, .08); } }
@media (prefers-reduced-motion: reduce) { .ladder-foundation.active { animation: none; } }
.tune-rules { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.tune-rules li { font-size: 13px; padding: 8px 10px; border: 1px solid #cfe6d9; border-radius: 9px; background: var(--pass-soft); color: var(--ink); line-height: 1.45; }
`;
