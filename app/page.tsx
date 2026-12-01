"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { checkGuardrail } from "@/lib/guardrail";
import { SAMPLES } from "@/lib/samples";
import { type Msg } from "@/lib/types";

// 교수자 입력 → workflow/(풀이 · 검산 · 선수 개념 단계 · 튜터 지침) → 학생 체험 → SNOWCHAT에 올리기
const STORE_KEY = "snow-tutorlab-v6";

type View = "input" | "progress" | "confirm" | "result";
type Foundation = { concept?: string; question: string; expected?: string };
type PlanStep = { id: number; kind?: "concept" | "task"; concept?: string; goal?: string; question: string; expected: string; foundation?: Foundation };
type Plan = { no: number; final_answer: string; steps: PlanStep[] };
type Check = { no: number; status: string; final_answer: string; given_answer?: string | null; note?: string };
type Built = { plans: Plan[]; checks: Check[]; systemPrompt: string; suggested: string[]; course: string; mock: boolean };
type Form = { title: string; problem: string; answer: string; confusing: string; revealAfter: boolean };

const EMPTY: Form = { title: "", problem: "", answer: "", confusing: "", revealAfter: false };
const NOTICE = "이 튜터는 과제의 답을 바로 알려 주지 않습니다. 과제를 풀기 전에 필요한 개념부터 하나씩 물어보고, 모르면 더 쉬운 질문으로 내려갑니다. 막히면 \"지금 단계 힌트 줘\"라고 물어보세요. 다 풀면 \"내 풀이 기록 보여 줘\"로 기록을 받아 과제와 함께 내면 됩니다. 이름·학번 같은 개인정보는 입력하지 마세요.";

const accessCode = () => {
  try {
    return localStorage.getItem("tutorlab-code") || "";
  } catch {
    return "";
  }
};

async function post<T>(url: string, body: unknown, retried = false): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-access-code": accessCode() }, body: JSON.stringify(body) });
  if (res.status === 401 && !retried) {
    const input = window.prompt("접속 코드를 입력해 주세요.");
    if (input) {
      try {
        localStorage.setItem("tutorlab-code", input.trim());
      } catch {}
      return post<T>(url, body, true);
    }
  }
  const data = await res.json().catch(() => ({}));
  if (data.blocked) throw new Error(`입력에 ${data.blocked.join(", ")}이(가) 포함된 것 같습니다. 해당 부분을 지우고 다시 시도해 주세요.`);
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data as T;
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Copy({ text, label = "복사" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "복사됨" : label}
    </button>
  );
}

const professorMessage = (f: Form) =>
  [
    `${f.title.trim()}.`,
    "답은 주지 말고, 이 과제를 풀기 위해 먼저 알아야 할 개념부터 하나씩 확인하게 해 줘.",
    f.confusing.trim() && `학생들이 헷갈리는 점: ${f.confusing.trim()}`,
    f.revealAfter && "다 풀면 정답 알려줘도 돼.",
    `문제: ${f.problem.trim()}`,
    f.answer.trim() && `정답 ${f.answer.trim()}`,
  ]
    .filter(Boolean)
    .join(" ");

export default function Page() {
  const [view, setView] = useState<View>("input");
  const [form, setForm] = useState<Form>(EMPTY);
  const [built, setBuilt] = useState<Built | null>(null);
  const [session, setSession] = useState<unknown>(null);
  const [confirmText, setConfirmText] = useState("");
  const [reply, setReply] = useState("");
  const [chat, setChat] = useState<Msg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const loaded = useRef(false);
  const chatEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (s) {
        setForm({ ...EMPTY, ...(s.form ?? {}) });
        setBuilt(s.built ?? null);
        setView(s.built ? "result" : "input");
      }
    } catch {}
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ form, built }));
    } catch {}
  }, [form, built]);

  useEffect(() => {
    if (chat.length) chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chat]);

  useEffect(() => {
    if (view !== "progress") return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [view]);

  const guard = useMemo(() => checkGuardrail([form.title, form.problem, form.answer, form.confusing].join("\n")), [form]);
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

  type WfRes = Built & { outcome: string; reply: string; session: unknown; course: { name?: string } | null };
  async function runWorkflow(message: string, prevSession: unknown) {
    setBusy("만드는 중");
    setError("");
    setView("progress");
    try {
      const r = await post<WfRes>("/api/workflow", { message, session: prevSession });
      setSession(r.session);
      if (r.outcome === "bundle" || r.outcome === "revised") {
        setBuilt({ plans: r.plans, checks: r.checks, systemPrompt: r.systemPrompt, suggested: r.suggested, course: r.course?.name || form.title, mock: r.mock });
        setChat([]);
        setView("result");
        window.scrollTo({ top: 0 });
      } else if (r.outcome === "confirm" || r.outcome === "asked") {
        setConfirmText(r.reply);
        setReply("");
        setView("confirm");
      } else {
        throw new Error(r.reply || "과제를 읽지 못했습니다. 과제 문항을 다시 확인해 주세요.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "오류가 발생했습니다.");
      setView("input");
    } finally {
      setBusy("");
    }
  }

  const send = async (text: string) => {
    if (!text.trim() || !built) return;
    setBusy("튜터가 답하는 중");
    setError("");
    const messages: Msg[] = [...chat, { role: "user", content: text.trim() }];
    setChat(messages);
    setChatInput("");
    try {
      const { answer } = await post<{ answer: string }>("/api/llm", { step: "tutor", payload: { systemPrompt: built.systemPrompt, messages, materials: [], referenceSolution: "" } });
      setChat([...messages, { role: "assistant", content: answer }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "오류가 발생했습니다.");
    } finally {
      setBusy("");
    }
  };

  function reset() {
    if (!confirm("지금 넣은 과제와 만든 튜터가 모두 지워집니다. 새 과제로 다시 시작할까요?")) return;
    localStorage.removeItem(STORE_KEY);
    location.reload();
  }

  const stage = view === "result" ? 3 : view === "input" ? 1 : 2;
  const plan = built?.plans[0];
  const check = built?.checks.find((c) => c.no === plan?.no);
  const concepts = plan?.steps.filter((s) => s.kind !== "task") ?? [];
  const tasks = plan?.steps.filter((s) => s.kind === "task") ?? [];
  const hasConcepts = plan?.steps.some((s) => s.kind || s.concept);

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>SNOW 튜터랩</h1>
          <p className="sub">교수님은 과제만 넣으세요. 튜터랩이 그 과제를 풀려면 먼저 알아야 할 개념(선수 개념)을 찾고, 학생은 그 개념을 하나씩 확인받은 뒤 과제를 풉니다.</p>
        </div>
      </header>

      <ol className="where" aria-label="진행 상황">
        {["과제 넣기", "선수 개념 찾기", "확인 · 학생 체험"].map((l, i) => {
          const st = stage === i + 1 ? "on" : stage > i + 1 ? "done" : "";
          return (
            <li key={l} className={st} aria-current={st === "on" ? "step" : undefined}>
              <span className="dot">{st === "done" ? "✓" : i + 1}</span>
              <span className="lbl">{l}</span>
            </li>
          );
        })}
      </ol>

      {error && <p className="error" role="alert">{error}</p>}

      {view === "input" && (
        <section className="card">
          <p className="who">교수님이 하는 일</p>
          <h2>어떤 과제로 튜터를 만들까요?</h2>
          <p className="hint">과제명과 과제 문항만 넣으면 됩니다. 정답을 알면 함께 넣어 주세요. 튜터랩이 푼 답과 대조합니다.</p>

          <div className="row gap mt">
            <span className="hint">예시로 채우기</span>
            {SAMPLES.map((s) => (
              <button
                key={s.label}
                className="chip"
                onClick={() => setForm({ ...EMPTY, title: s.input.title, problem: s.input.problem, answer: s.answer ?? "", confusing: s.input.commonMistakes.split("\n")[0] ?? "" })}
              >
                {s.label}
              </button>
            ))}
          </div>

          <label className="mt">
            과제명
            <input className="text" value={form.title} onChange={set("title")} placeholder="예: 정렬 알고리즘 과제" />
          </label>
          <label className="mt">
            과제 문항 <span className="hint">학생에게 공지한 문항 그대로</span>
            <textarea rows={4} value={form.problem} onChange={set("problem")} />
          </label>
          <label className="mt">
            정답 <span className="hint">선택 · 알면 넣어 주세요</span>
            <input className="text" value={form.answer} onChange={set("answer")} placeholder="예: [3, 1, 4, 5, 8]" />
          </label>

          <details>
            <summary>더 자세히 정하기 (선택)</summary>
            <label className="mt">
              학생들이 자주 헷갈리는 점 <span className="hint">튜터가 이 부분을 꼭 짚습니다</span>
              <input className="text" value={form.confusing} onChange={set("confusing")} placeholder="예: 첫 원소를 피벗으로 잡음" />
            </label>
            <label className="check mt">
              <input type="checkbox" checked={form.revealAfter} onChange={(e) => setForm({ ...form, revealAfter: e.target.checked })} />
              학생이 모든 개념과 과제를 마치면 정답을 확인해 줘도 됩니다
            </label>
          </details>

          {guard.length > 0 && <p className="error">입력에 {guard.join(", ")}이(가) 포함된 것 같습니다. 학생 정보는 지우고 진행해 주세요.</p>}
          <div className="row mt">
            <button className="primary big" disabled={!form.title.trim() || !form.problem.trim() || guard.length > 0 || !!busy} onClick={() => runWorkflow(professorMessage(form), null)}>
              선수 개념 찾기 →
            </button>
          </div>
          <p className="hint">학생 정보는 입력받거나 저장하지 않습니다. 예시 과제는 팀이 만든 가상 과제입니다.</p>
        </section>
      )}

      {view === "progress" && (
        <section className="card">
          <p className="who">튜터랩이 하는 일</p>
          <h2>선수 개념을 찾는 중이에요</h2>
          <ol className="plist">
            {[
              ["과제 풀기", 0],
              ["처음부터 다시 계산해 검산하기", 25],
              ["먼저 알아야 할 개념 찾기", 45],
              ["학생용 튜터 지침 만들기", 80],
            ].map(([l, t], i, arr) => {
              const next = (arr[i + 1]?.[1] as number) ?? Infinity;
              const st = elapsed >= next ? "done" : elapsed >= (t as number) ? "run" : "wait";
              return (
                <li key={l as string} className={st}>
                  <i>{st === "done" ? "✓" : st === "run" ? <span className="dots" aria-hidden="true"><b /><b /><b /></span> : i + 1}</i>
                  <b>{l}</b>
                </li>
              );
            })}
          </ol>
          <p className="hint mt">보통 1~2분 걸립니다 · {elapsed}초</p>
        </section>
      )}

      {view === "confirm" && (
        <section className="card">
          <p className="who">교수님 확인이 필요해요</p>
          <h2>정답을 한 번 확인해 주세요</h2>
          <pre className="mt">{confirmText}</pre>
          <label className="mt">
            답변
            <textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="예: 맞아요 / 정답은 5/6이에요" />
          </label>
          <div className="row gap mt">
            <button className="primary" disabled={!reply.trim() || !!busy} onClick={() => runWorkflow(reply, session)}>보내기</button>
            <button className="ghost" onClick={() => setView("input")}>← 과제 내용 고치기</button>
          </div>
        </section>
      )}

      {view === "result" && built && plan && (
        <>
          <section className="card" id="plan">
            <p className="who">교수님이 확인할 것</p>
            <h2>이 과제를 풀려면 먼저 알아야 할 개념</h2>
            <p className="hint">
              {form.title} · 학생은 아래 개념을 위에서부터 하나씩 확인받은 뒤 과제를 풉니다. 모르는 개념이 나오면 더 쉬운 질문으로 내려갑니다.
              {built.mock && " (모의 응답)"}
            </p>

            <ol className="ladder">
              {(hasConcepts ? concepts : plan.steps.slice(0, -1)).map((s, i) => (
                <li key={s.id}>
                  <span className="n">{i + 1}</span>
                  <div>
                    <p className="c">{s.concept || s.goal || `${s.id}단계`}</p>
                    <p className="q"><span>학생에게 이렇게 물어봅니다</span>{s.question}</p>
                    {s.foundation?.question && <p className="h"><span>모르면 더 쉬운 질문으로</span>{s.foundation.question}</p>}
                  </div>
                </li>
              ))}
              {(hasConcepts ? tasks : plan.steps.slice(-1)).map((s) => (
                <li key={s.id} className="task">
                  <span className="n">★</span>
                  <div>
                    <p className="c">과제</p>
                    <p className="q"><span>마지막으로 학생이 직접 풉니다</span>{s.question}</p>
                  </div>
                </li>
              ))}
            </ol>

            {check && (
              <p className={check.status === "ok" ? "ok" : "status"}>
                정답 {check.final_answer} · {check.status === "ok" ? (check.given_answer ? "교수님 정답과 일치" : "튜터랩이 두 번 계산해 확인") : check.note}
              </p>
            )}
            <div className="row gap mt">
              <button className="primary" onClick={() => go("try")}>학생 입장에서 써 보기 ↓</button>
              <button className="ghost" onClick={() => go("publish")}>SNOWCHAT에 올리기 ↓</button>
              <button className="ghost" onClick={() => { setView("input"); window.scrollTo({ top: 0 }); }}>← 과제 내용 고치기</button>
            </div>
          </section>

          <section className="card mt" id="try">
            <p className="who">학생이 보는 화면</p>
            <h2>학생 입장에서 써 보기</h2>
            <p className="hint">"그냥 답 알려 주세요"나 틀린 답을 넣어 보세요. 정답 대신 개념을 확인하는 질문이 나옵니다.</p>
            <div className="chatbox">
              <div className="chathead">
                <b>{form.title} 튜터</b>
                <span>SNOWCHAT API로 실행</span>
              </div>
              <div className="msgs">
                {!chat.length && (
                  <div className="empty">
                    <p>{form.title}</p>
                    <div className="sugg">
                      {built.suggested.map((s) => (
                        <button key={s} className="chip" onClick={() => send(s)} disabled={!!busy}>{s}</button>
                      ))}
                    </div>
                  </div>
                )}
                {chat.map((m, i) => (
                  <div key={i} className={`bubble ${m.role}`}>{m.content.split(/\*\*(.+?)\*\*/g).map((part, j) => (j % 2 ? <b key={j}>{part}</b> : part))}</div>
                ))}
                {busy === "튜터가 답하는 중" && (
                  <div className="bubble assistant typing" role="status" aria-live="polite">
                    <span className="dots" aria-hidden="true"><b /><b /><b /></span>튜터가 답을 생각하고 있어요
                  </div>
                )}
                <div ref={chatEnd} />
              </div>
              <form className="composer" onSubmit={(e) => { e.preventDefault(); send(chatInput); }}>
                <textarea
                  rows={2}
                  value={chatInput}
                  disabled={busy === "튜터가 답하는 중"}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={busy === "튜터가 답하는 중" ? "튜터가 답하는 중이에요" : "답이나 질문을 입력하세요"}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(chatInput); } }}
                />
                <div className="row gap">
                  <button type="button" className="ghost" onClick={() => setChat([])}>새 대화</button>
                  <button className="primary" disabled={!!busy || !chatInput.trim()}>보내기</button>
                </div>
              </form>
            </div>
            <p className="hint">대화는 이 브라우저에만 있고 저장하지 않습니다.</p>
          </section>

          <section className="card mt" id="publish">
            <p className="who">교수님이 마지막에 할 일</p>
            <h2>SNOWCHAT에 올리기</h2>
            <p className="hint">스튜디오 › 새 챗봇 › 직접 만들기에서 아래 두 칸만 붙여넣으면 학생이 SNOWCHAT 안에서 이 튜터를 씁니다.</p>
            {[
              ["① 프롬프트 (동작 탭)", built.systemPrompt],
              ["② 추천 질문 (프로필 탭, 한 줄에 하나)", built.suggested.join("\n")],
            ].map(([k, v]) => (
              <div key={k} className="row between copyrow mt">
                <pre className="clip"><b>{k}</b>{"\n"}{v}</pre>
                <Copy text={v} />
              </div>
            ))}
            <div className="field mt">
              <b>③ 학생에게 공유</b>
              <p className="hint">공유 › 공개 링크를 과제 공지에 넣고, 아래 안내 문안을 함께 붙이면 됩니다.</p>
              <pre>{NOTICE}</pre>
              <div className="row end"><Copy text={NOTICE} label="학생 안내 문안 복사" /></div>
            </div>
            <div className="row end">
              <button className="ghost" onClick={() => download("튜터-지침.md", built.systemPrompt)}>튜터 지침 내려받기</button>
            </div>
          </section>
        </>
      )}

      {(view === "result" || form.title || form.problem) && view !== "progress" && (
        <p className="restart"><button className="link" onClick={reset}>입력을 모두 지우고 새 과제로 다시 시작</button></p>
      )}
    </main>
  );
}
