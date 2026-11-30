"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CHECKER_OPTIONS } from "@/lib/checkers";
import { checkGuardrail } from "@/lib/guardrail";
import { type Caller } from "@/lib/runner";
import { SAMPLES } from "@/lib/samples";
import {
  STYLE_KEYS,
  STYLE_META,
  styleLabel,
  type CourseConfig,
  type Design,
  type LabInput,
  type Material,
  type Msg,
  type Style,
} from "@/lib/types";

const STORE_KEY = "snow-tutorlab-v5";
const EMPTY: LabInput = { title: "", problem: "", keyElements: "", commonMistakes: "", referenceSolution: "", referenceCode: "", checkerId: null, courseInfo: "" };
const DEFAULT_STYLE = Object.fromEntries(STYLE_KEYS.map((k) => [k, STYLE_META[k].fallback])) as Style;
const DEMOS = [
  { file: "pa", label: "동전 문제" },
  { file: "writing", label: "논증문(글쓰기)" },
];

type View = "input" | "progress" | "result";
type Tab = "student" | "studio" | "design";
type StepState = "wait" | "run" | "done" | "fail";
type Step = { label: string; state: StepState; detail?: string };
type TutorKind = "lab" | "studio";

const accessCode = () => {
  try {
    return localStorage.getItem("tutorlab-code") || "";
  } catch {
    return "";
  }
};

async function request(url: string, init: RequestInit, retried = false): Promise<Response> {
  const res = await fetch(url, { ...init, headers: { ...(init.headers || {}), "x-access-code": accessCode() } });
  if (res.status === 401 && !retried) {
    const input = window.prompt("접속 코드를 입력해 주세요.");
    if (input) {
      try {
        localStorage.setItem("tutorlab-code", input.trim());
      } catch {}
      return request(url, init, true);
    }
  }
  return res;
}

const call: Caller = async <T,>(step: string, payload: unknown): Promise<T> => {
  const res = await request("/api/llm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, payload }) });
  const data = await res.json().catch(() => ({}));
  if (data.blocked) throw new Error(`입력에 ${data.blocked.join(", ")}이(가) 포함된 것 같습니다. 해당 부분을 지우고 다시 시도해 주세요.`);
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data as T;
};

function download(name: string, text: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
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
      onClick={() => {
        navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "복사됨" : label}
    </button>
  );
}

const today = () => new Date().toISOString().slice(0, 10);

export default function Page() {
  const [view, setView] = useState<View>("input");
  const [tab, setTab] = useState<Tab>("student");
  const [input, setInput] = useState<LabInput>(EMPTY);
  const [style, setStyle] = useState<Style>(DEFAULT_STYLE);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [config, setConfig] = useState<CourseConfig | null>(null);
  const [design, setDesign] = useState<Design | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [source, setSource] = useState("");
  const [chat, setChat] = useState<Msg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatTutor, setChatTutor] = useState<TutorKind>("lab");
  const [chatbotId, setChatbotId] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState<{ mock: boolean; models: { fast: string; deep: string } } | null>(null);
  const loaded = useRef(false);
  const chatEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/llm").then((r) => r.json()).then(setInfo).catch(() => {});
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (s) {
        setView(s.view === "progress" ? (s.design ? "result" : "input") : (s.view ?? "input"));
        setInput({ ...EMPTY, ...(s.input ?? {}) });
        setStyle({ ...DEFAULT_STYLE, ...(s.style ?? {}) });
        setMaterials(s.materials ?? []);
        setConfig(s.config ?? null);
        setDesign(s.design ?? null);
        setSource(s.source ?? "");
        setChatbotId(s.chatbotId ?? "");
      }
    } catch {}
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ view, input, style, materials, config, design, source, chatbotId }));
    } catch {}
  }, [view, input, style, materials, config, design, source, chatbotId]);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chat]);

  const guard = useMemo(() => checkGuardrail([input.title, input.problem, input.keyElements, input.commonMistakes, input.referenceSolution, input.courseInfo].join("\n")), [input]);
  const courseName = config?.course.name ?? "이 과목";
  const title = config?.assignment.title ?? (input.title || "과제");
  const checkerId = config?.assignment.checker_id ?? input.checkerId ?? null;

  const set = (k: keyof LabInput) => (e: { target: { value: string } }) => setInput({ ...input, [k]: e.target.value });
  const mark = (i: number, state: StepState, detail?: string) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, state, detail: detail ?? x.detail } : x)));

  async function guarded(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "오류가 발생했습니다.");
    } finally {
      setBusy("");
    }
  }

  // 버튼 하나로: 문제 정리 → 단계 질문과 튜터 지침 만들기
  const start = () =>
    guarded("만드는 중", async () => {
      setSteps([
        { label: "문제 읽기", state: "wait" },
        { label: "단계 질문과 튜터 만들기", state: "wait" },
      ]);
      setView("progress");
      setChat([]);
      setSource("방금 실행");
      try {
        mark(0, "run");
        const { config: raw } = await call<{ config: CourseConfig }>("extract", { input });
        const cfg: CourseConfig = { ...raw, style, missing: [] };
        setConfig(cfg);
        mark(0, "done", cfg.course.name ?? "과목");

        mark(1, "run");
        const { design: d } = await call<{ design: Design }>("design", { config: cfg, style, referenceSolution: input.referenceSolution, version: `v1, ${today()}` });
        setDesign(d);
        mark(1, "done", `단계 질문 ${d.ladder.length}개`);
        setTab("student");
        setView("result");
      } catch (e) {
        setSteps((x) => x.map((y) => (y.state === "run" ? { ...y, state: "fail" } : y)));
        throw e;
      }
    });

  // 시연용: 미리 실제 API로 돌려 둔 결과를 불러온다.
  const loadDemo = (file: string) =>
    guarded("저장된 실행 결과를 불러오는 중", async () => {
      const res = await fetch(`/demo/${file}.json`);
      if (!res.ok) throw new Error("저장된 결과 파일이 없습니다.");
      const d = await res.json();
      setInput({ ...EMPTY, ...d.input });
      setStyle({ ...DEFAULT_STYLE, ...d.config.style });
      setConfig(d.config);
      setDesign(d.design);
      setMaterials([]);
      if (d.studio?.chatbotId) setChatbotId(String(d.studio.chatbotId));
      setChat([]);
      setSource(`저장된 실제 실행 결과 (${d.at})`);
      setTab("student");
      setView("result");
    });

  const uploadProblem = (files: FileList | null) =>
    files?.length &&
    guarded("파일을 읽는 중", async () => {
      const form = new FormData();
      [...files].forEach((f) => form.append("files", f));
      const res = await request("/api/parse", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "파일을 읽지 못했습니다.");
      const text = (data.materials as Material[]).map((m) => m.pages.join("\n")).join("\n\n").trim();
      if (!text) throw new Error("파일에서 글자를 찾지 못했습니다. 스캔본이면 글자가 있는 PDF로 올려 주세요.");
      setInput((i) => ({ ...i, problem: text.slice(0, 6000), title: i.title || (data.materials[0]?.name ?? "").replace(/\.\w+$/, "") }));
    });

  const uploadMaterials = (files: FileList | null) =>
    files?.length &&
    guarded("강의자료를 읽는 중", async () => {
      const form = new FormData();
      [...files].forEach((f) => form.append("files", f));
      const res = await request("/api/parse", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "파일을 읽지 못했습니다.");
      setMaterials((m) => [...m.filter((x) => !data.materials.some((n: Material) => n.name === x.name)), ...data.materials]);
    });

  const send = (text: string) =>
    text.trim() &&
    guarded("튜터가 답하는 중", async () => {
      const messages: Msg[] = [...chat, { role: "user", content: text.trim() }];
      setChat(messages);
      setChatInput("");
      const { answer } =
        chatTutor === "studio"
          ? await call<{ answer: string }>("studio_tutor", { chatbotId: chatbotId.trim(), messages })
          : await call<{ answer: string }>("tutor", {
              systemPrompt: design?.systemPrompt ?? "",
              messages,
              materials,
              referenceSolution: input.referenceSolution,
            });
      setChat([...messages, { role: "assistant", content: answer }]);
    });

  const designMarkdown = () =>
    design
      ? `# 튜터 설계서 (${design.version}) — ${courseName} / ${title}

## 1. 시스템 프롬프트
${design.systemPrompt}

## 2. 추천 질문
${design.suggested.map((s) => `- ${s}`).join("\n")}

## 3. 단계 질문 사다리
| 단계 | 성격 | 질문 | 힌트 |
|---|---|---|---|
${design.ladder.map((l) => `| ${l.step} | ${l.kind} | ${l.question} | ${l.hint} |`).join("\n")}

## 4. 학생용 튜터 사용 안내
${design.notice}
`
      : "";

  function reset() {
    if (!confirm("입력과 결과를 모두 지우고 처음부터 시작할까요?")) return;
    localStorage.removeItem(STORE_KEY);
    location.reload();
  }

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>SNOW 튜터랩</h1>
          <p className="sub">과제 문제를 넣으면, 학생에게 정답 대신 한 단계씩 질문하는 SNOWCHAT 과목 튜터를 만들어 줍니다.</p>
        </div>
        <div className="row gap">
          {view === "result" && <button className="ghost" onClick={() => setView("input")}>과제 바꾸기</button>}
          <button className="ghost" onClick={reset}>처음부터</button>
        </div>
      </header>

      {info?.mock && <p className="banner">모의 모드입니다. API 키가 없어 예시 응답으로 동작합니다. 저장된 실제 실행 결과는 그대로 볼 수 있습니다.</p>}

      <ol className="flow">
        {(["input", "progress", "result"] as View[]).map((v, i) => (
          <li key={v} className={view === v ? "on" : ""}>
            <span>{i + 1}</span>
            {["문제 넣기", "튜터 만들기", "학생 화면 · SNOWCHAT에 붙이기"][i]}
          </li>
        ))}
      </ol>

      {error && <p className="error" role="alert">{error}</p>}

      {view === "input" && (
        <section className="card">
          <div className="row between">
            <h2>어떤 문제로 튜터를 만들까요?</h2>
            <div className="row gap">
              <span className="hint">예시 과제</span>
              {SAMPLES.map((s) => (
                <button key={s.label} className="chip" onClick={() => setInput(s.input)}>{s.label}</button>
              ))}
            </div>
          </div>
          <div className="demo row gap">
            <span>시연용</span>
            {DEMOS.map((d) => (
              <button key={d.file} className="chip strong" disabled={!!busy} onClick={() => loadDemo(d.file)}>
                {d.label} 실제 실행 결과 보기
              </button>
            ))}
          </div>

          <div className="grid2 mt">
            <label>
              과제명
              <input className="text" value={input.title} onChange={set("title")} placeholder="예: 3주차 문제해결 과제" />
            </label>
            <label>
              과제 안내 파일로 불러오기 <span className="hint">PDF · TXT · MD</span>
              <input type="file" accept=".pdf,.txt,.md" onChange={(e) => { uploadProblem(e.target.files); e.target.value = ""; }} />
            </label>
          </div>
          <label className="mt">
            ① 과제 안내문 <span className="hint">학생에게 공지한 문항 그대로</span>
            <textarea rows={4} value={input.problem} onChange={set("problem")} />
          </label>
          <div className="grid2">
            <label>
              ② 채점 핵심 요소 <span className="hint">한 줄에 하나 · 비우면 제안</span>
              <textarea rows={4} value={input.keyElements} onChange={set("keyElements")} placeholder={"점화식\n정당성 근거\n시간 복잡도"} />
            </label>
            <label>
              ③ 학생이 자주 하는 실수 <span className="hint">한 줄에 하나</span>
              <textarea rows={4} value={input.commonMistakes} onChange={set("commonMistakes")} placeholder="큰 동전부터 고르면 항상 최적이라고 가정" />
            </label>
          </div>

          <details>
            <summary>지도 방식 <span className="hint">안 고르면 기본값 · {STYLE_KEYS.map((k) => styleLabel(k, style[k])).join(" · ")}</span></summary>
            {STYLE_KEYS.map((k) => (
              <div key={k} className="srow">
                <b>{STYLE_META[k].question}</b>
                <div className="seg">
                  {STYLE_META[k].options.map((o) => (
                    <label key={o.value} className={style[k] === o.value ? "sel" : ""}>
                      <input type="radio" name={k} checked={style[k] === o.value} onChange={() => setStyle({ ...style, [k]: o.value })} />
                      {o.label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </details>

          <details>
            <summary>더 넣기 (선택) <span className="hint">참고 해설 · 반례 검사 · 과목 정보 · 강의자료</span></summary>
            <label>
              참고 해설 <span className="hint">튜터가 학생 풀이를 판단할 때만 씁니다. 학생에게는 보이지 않습니다.</span>
              <textarea rows={3} value={input.referenceSolution} onChange={set("referenceSolution")} />
            </label>
            <div className="grid2">
              <label>
                반례 검사 함수 <span className="hint">튜터가 낸 반례를 코드로 실행해 확인</span>
                <select value={input.checkerId ?? ""} onChange={(e) => setInput({ ...input, checkerId: e.target.value || null })}>
                  <option value="">없음</option>
                  {CHECKER_OPTIONS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </label>
              <label>
                과목 정보
                <textarea rows={2} value={input.courseInfo} onChange={set("courseInfo")} placeholder="과목명, 대상 학년, 수업 범위" />
              </label>
            </div>
            <label className="mt">
              강의자료 <span className="hint">튜터가 설명할 때 근거로 씁니다{materials.length ? ` · ${materials.length}개 올림` : ""}</span>
              <input type="file" multiple accept=".pdf,.txt,.md" onChange={(e) => { uploadMaterials(e.target.files); e.target.value = ""; }} />
            </label>
          </details>

          {guard.length > 0 && <p className="error">입력에 {guard.join(", ")}이(가) 포함된 것 같습니다. 학생 정보는 지우고 진행해 주세요.</p>}
          <div className="row between mt">
            <button className="primary big" disabled={!input.title.trim() || !input.problem.trim() || guard.length > 0 || !!busy} onClick={start}>
              튜터 만들기
            </button>
          </div>
          <p className="hint">학생 정보는 입력받거나 저장하지 않습니다. 예시 과제는 팀이 만든 가상 과제입니다.</p>
        </section>
      )}

      {view === "progress" && (
        <section className="card">
          <h2>튜터를 만드는 중</h2>
          <ol className="plist">
            {steps.map((s, i) => (
              <li key={i} className={s.state}>
                <i>{s.state === "done" ? "✓" : s.state === "fail" ? "!" : s.state === "run" ? "…" : i + 1}</i>
                <b>{s.label}</b>
                {s.detail && <span>{s.detail}</span>}
              </li>
            ))}
          </ol>
          {!busy && steps.some((s) => s.state === "fail") && (
            <div className="row end gap">
              <button className="ghost" onClick={() => setView("input")}>입력으로</button>
              <button className="primary" onClick={start}>다시 시도</button>
            </div>
          )}
        </section>
      )}

      {view === "result" && design && (
        <>
          <nav className="tabs">
            {(
              [
                ["student", "학생 화면"],
                ["studio", "SNOWCHAT에 붙이기"],
                ["design", "튜터 지침 보기"],
              ] as [Tab, string][]
            ).map(([k, l]) => (
              <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
            ))}
          </nav>

          {tab === "student" && (
            <section className="card">
              <div className="row between">
                <div>
                  <h2>학생 화면</h2>
                  <p className="hint">학생이 보는 화면입니다. "그냥 답 알려 주세요"나 틀린 답을 넣어 보세요. 정답 대신 다음 질문이 나옵니다.</p>
                </div>
                <div className="seg">
                  {(
                    [
                      ["lab", "방금 만든 튜터"],
                      ...(chatbotId.trim() ? [["studio", "SNOWCHAT 챗봇"]] : []),
                    ] as [TutorKind, string][]
                  ).map(([k, l]) => (
                    <label key={k} className={chatTutor === k ? "sel" : ""}>
                      <input type="radio" checked={chatTutor === k} onChange={() => { setChatTutor(k); setChat([]); }} />
                      {l}
                    </label>
                  ))}
                </div>
              </div>
              <div className="chatbox">
                <div className="chathead">
                  <b>{courseName.replace(/\s*\((샘플|시범)\)/, "")} 과목 튜터</b>
                  <span>{chatTutor === "lab" ? `튜터 지침 ${design.version.split(",")[0]}` : `SNOWCHAT 스튜디오 챗봇 ${chatbotId}`}</span>
                </div>
                <div className="msgs">
                  {!chat.length && (
                    <div className="empty">
                      <p>{title}</p>
                      <div className="sugg">
                        {design.suggested.map((s) => (
                          <button key={s} className="chip" onClick={() => setChatInput(s)}>{s}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  {chat.map((m, i) => (
                    <div key={i} className={`bubble ${m.role}`}>{m.content.split(/\*\*(.+?)\*\*/g).map((part, j) => (j % 2 ? <b key={j}>{part}</b> : part))}</div>
                  ))}
                  {busy === "튜터가 답하는 중" && <div className="bubble assistant typing">…</div>}
                  <div ref={chatEnd} />
                </div>
                <form className="composer" onSubmit={(e) => { e.preventDefault(); send(chatInput); }}>
                  <textarea rows={2} value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="풀이나 질문을 입력하세요" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(chatInput); } }} />
                  <div className="row gap">
                    <button type="button" className="ghost" onClick={() => setChat([])}>새 대화</button>
                    <button className="primary" disabled={!!busy || !chatInput.trim() || info?.mock === undefined}>보내기</button>
                  </div>
                </form>
              </div>
              <p className="hint">대화는 이 브라우저에만 있고 저장하지 않습니다.</p>
            </section>
          )}

          {tab === "design" && (
            <section className="card">
              <div className="row between">
                <h2>튜터 지침 <span className="hint">{design.version}</span></h2>
                <div className="row gap">
                  <button className="ghost" onClick={() => download("튜터-지침.md", designMarkdown())}>내려받기</button>
                </div>
              </div>
              <dl className="facts">
                <div><dt>채점 핵심 요소</dt><dd>{config?.assignment.key_elements.join(" / ")}{config?.assignment.key_elements_proposed ? " (제안)" : ""}</dd></div>
                <div><dt>자주 하는 실수</dt><dd>{config?.assignment.common_mistakes.join(" / ") || "-"}</dd></div>
                <div><dt>지도 방식</dt><dd>{STYLE_KEYS.map((k) => styleLabel(k, style[k])).join(" · ")}</dd></div>
                <div><dt>반례 검사</dt><dd>{checkerId ? CHECKER_OPTIONS.find((c) => c.id === checkerId)?.label : "없음"}</dd></div>
              </dl>
              <h3>단계 질문 사다리 <span className="hint">과제 안내에 그대로 넣어도 됩니다</span></h3>
              <table>
                <thead><tr><th>단계</th><th>질문</th><th>힌트</th></tr></thead>
                <tbody>
                  {design.ladder.map((l) => (
                    <tr key={l.step}><td>{l.step}. {l.kind}</td><td>{l.question}</td><td>{l.hint}</td></tr>
                  ))}
                </tbody>
              </table>
              <details>
                <summary>튜터 지침 (시스템 프롬프트) <span className="hint">{design.systemPrompt.length.toLocaleString()}자</span></summary>
                <pre className="clip tall">{design.systemPrompt}</pre>
              </details>
              <details>
                <summary>학생용 튜터 사용 안내 문안</summary>
                <pre>{design.notice}</pre>
              </details>
            </section>
          )}

          {tab === "studio" && (
            <section className="card">
              <h2>SNOWCHAT에 붙이기</h2>
              <p className="hint">학생은 SNOWCHAT 안에서 이 튜터를 씁니다. 스튜디오에서 새 챗봇을 만들고 아래 두 칸만 붙여넣으면 됩니다.</p>

              <div className="field">
                <b>1. 스튜디오에서 새 챗봇을 만들고 두 칸을 붙여넣기</b>
                <p className="hint">스튜디오 › 새 챗봇 › 직접 만들기. 챗봇을 만드는 공개 API는 없어 이 단계만 손으로 합니다(한 번).</p>
                {[
                  ["프롬프트 (동작 탭)", design.systemPrompt],
                  ["추천 질문 (프로필 탭, 한 줄에 하나)", design.suggested.join("\n")],
                ].map(([k, v]) => (
                  <div key={k} className="row between copyrow">
                    <pre className="clip"><b>{k}</b>{"\n"}{v}</pre>
                    <Copy text={v} />
                  </div>
                ))}
              </div>

              <div className="field">
                <b>2. (선택) 공유 › API 탭에서 'API로 이 챗봇 호출하기' 켜기</b>
                <p className="hint">켜면 아래 3번에서 스튜디오 챗봇과 바로 대화해 볼 수 있습니다(선택).</p>
              </div>

              <div className="field">
                <b>3. (선택) 스튜디오 챗봇과 대화해 보기</b>
                <p className="hint">챗봇 ID는 스튜디오 주소 /dashboard/studio/<b>숫자</b> 부분입니다.</p>
                <div className="row gap">
                  <input className="text short" value={chatbotId} onChange={(e) => setChatbotId(e.target.value.replace(/\D/g, ""))} placeholder="예: 58714" />
                  <button className="primary" disabled={!chatbotId.trim()} onClick={() => { setChatTutor("studio"); setChat([]); setTab("student"); }}>학생 화면에서 대화</button>
                </div>
              </div>

              <div className="field">
                <b>4. 학생에게 내보내기</b>
                <p className="hint">공유 › 공개 링크를 과제 공지에 넣거나, 스토어에 등록 신청합니다. 학습관리시스템 페이지에 웹 임베드(위젯)로 붙일 수도 있습니다. 임베드·API 사용분은 챗봇 만든 사람의 크레딧에서 나갑니다.</p>
                <pre>{design.notice}</pre>
                <div className="row end"><Copy text={design.notice} label="학생 안내 문안 복사" /></div>
              </div>
            </section>
          )}
        </>
      )}

      {info && <footer>SNOWCHAT API Gateway · 튜터 {info.models.fast} · 지침 만들기 {info.models.deep}</footer>}
    </main>
  );
}
