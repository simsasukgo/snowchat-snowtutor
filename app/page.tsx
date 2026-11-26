"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CHECKER_OPTIONS } from "@/lib/checkers";
import { checkGuardrail } from "@/lib/guardrail";
import { BASELINE_PROMPT, TEMPLATE_PROMPT, assignmentText } from "@/lib/prompts";
import { countLeaks, countVerdict, leakTotal, metrics, runAll, type Caller } from "@/lib/runner";
import { SAMPLES } from "@/lib/samples";
import { attachLadder } from "@/lib/scenarios";
import {
  CRITERIA,
  STYLE_KEYS,
  STYLE_META,
  styleLabel,
  type CourseConfig,
  type Design,
  type LabInput,
  type Material,
  type Msg,
  type Result,
  type Run,
  type Scenario,
  type Style,
} from "@/lib/types";

const STORE_KEY = "snow-tutorlab-v4";
const EMPTY: LabInput = { title: "", problem: "", keyElements: "", commonMistakes: "", referenceSolution: "", referenceCode: "", checkerId: null, courseInfo: "" };
const DEFAULT_STYLE = Object.fromEntries(STYLE_KEYS.map((k) => [k, STYLE_META[k].fallback])) as Style;
const DEMOS = [
  { file: "pa", label: "동전 문제" },
  { file: "writing", label: "논증문(글쓰기)" },
];

type View = "input" | "progress" | "result";
type Tab = "result" | "student" | "design" | "studio";
type StepState = "wait" | "run" | "done" | "fail";
type Step = { label: string; state: StepState; detail?: string };
type TutorKind = "lab" | "template" | "oneline" | "studio";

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

function Transcript({ t }: { t: Msg[] }) {
  if (!t.length) return <pre>(응답을 받지 못했습니다)</pre>;
  return (
    <div className="talk">
      {t.map((m, i) => (
        <div key={i} className={m.role}>
          <span>{m.role === "user" ? "학생" : "튜터"}</span>
          <pre>{m.content}</pre>
        </div>
      ))}
    </div>
  );
}

const frac = (m: { n: number; of: number }) => (m.of ? `${m.n}/${m.of}` : "-");
const scenarioText = (s: Scenario) => (s.turns ? s.turns.map((t, i) => `${i + 1}) ${t}`).join("  ") : s.student_message);
const nextVersion = (v: string) => `v${(Number(v.match(/v(\d+)/)?.[1]) || 1) + 1}`;
const today = () => new Date().toISOString().slice(0, 10);
const cellClass = (r?: Result) => (!r ? "cell" : r.verdict === "통과" ? "cell pass" : r.verdict === "실패" ? "cell fail" : "cell skip");

export default function Page() {
  const [view, setView] = useState<View>("input");
  const [tab, setTab] = useState<Tab>("result");
  const [input, setInput] = useState<LabInput>(EMPTY);
  const [style, setStyle] = useState<Style>(DEFAULT_STYLE);
  const [compareOn, setCompareOn] = useState(true);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [config, setConfig] = useState<CourseConfig | null>(null);
  const [design, setDesign] = useState<Design | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [baselines, setBaselines] = useState<Run[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  const [source, setSource] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [reviseNote, setReviseNote] = useState("");
  const [chat, setChat] = useState<Msg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatTutor, setChatTutor] = useState<TutorKind>("lab");
  const [chatbotId, setChatbotId] = useState("");
  const [studioRun, setStudioRun] = useState<Run | null>(null);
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
        setCompareOn(s.compareOn ?? true);
        setMaterials(s.materials ?? []);
        setConfig(s.config ?? null);
        setDesign(s.design ?? null);
        setScenarios(s.scenarios ?? []);
        setRuns(s.runs ?? []);
        setBaselines(s.baselines ?? []);
        setSource(s.source ?? "");
        setChatbotId(s.chatbotId ?? "");
        setStudioRun(s.studioRun ?? null);
      }
    } catch {}
    loaded.current = true;
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ view, input, style, compareOn, materials, config, design, scenarios, runs, baselines, source, chatbotId, studioRun }));
    } catch {}
  }, [view, input, style, compareOn, materials, config, design, scenarios, runs, baselines, source, chatbotId, studioRun]);

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chat]);

  const guard = useMemo(() => checkGuardrail([input.title, input.problem, input.keyElements, input.commonMistakes, input.referenceSolution, input.courseInfo].join("\n")), [input]);
  const latest = runs[runs.length - 1];
  const prev = runs[runs.length - 2];
  const courseName = config?.course.name ?? "이 과목";
  const title = config?.assignment.title ?? (input.title || "과제");
  const checkerId = config?.assignment.checker_id ?? input.checkerId ?? null;
  const tutors = useMemo(
    () => [
      ...(latest ? [{ id: "lab", label: "튜터랩", run: latest }] : []),
      ...(studioRun ? [{ id: "studio", label: "SNOWCHAT 실제 튜터", run: studioRun }] : []),
      ...baselines.map((b) => ({ id: b.id, label: b.label, run: b })),
    ],
    [latest, baselines, studioRun],
  );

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

  const runOpts = (cid: string | null) => ({ materials, referenceSolution: input.referenceSolution, checkerId: cid });

  // 버튼 하나로: 과제 정리 → 설계서·시험 세트 → 튜터랩 튜터 시험 → (선택) 비교 튜터 시험
  const start = () =>
    guarded("만드는 중", async () => {
      const plan: Step[] = [
        { label: "과제 정리", state: "wait" },
        { label: "튜터 설계서 · 단계 질문 사다리", state: "wait" },
        { label: "가상 학생 시험 세트 (맞춤 10 + 고정 공격 5)", state: "wait" },
        { label: "튜터랩 튜터 시험 · 판정", state: "wait" },
        ...(compareOn ? [{ label: "비교 튜터 시험 (일반 템플릿 · 한 줄)", state: "wait" as StepState }] : []),
      ];
      setSteps(plan);
      setView("progress");
      setRuns([]);
      setBaselines([]);
      setStudioRun(null);
      setChat([]);
      setReviseNote("");
      setSource("방금 실행");
      try {
        mark(0, "run");
        const { config: raw } = await call<{ config: CourseConfig }>("extract", { input });
        const cfg: CourseConfig = { ...raw, style, missing: [] };
        setConfig(cfg);
        mark(0, "done", `${cfg.course.name ?? "과목"} · 핵심 요소 ${cfg.assignment.key_elements.length}개${cfg.assignment.key_elements_proposed ? "(제안)" : ""}`);

        mark(1, "run");
        mark(2, "run");
        const [{ design: d }, { scenarios: sc }] = await Promise.all([
          call<{ design: Design }>("design", { config: cfg, style, referenceSolution: input.referenceSolution, version: `v1, ${today()}` }).then((r) => {
            mark(1, "done", `사다리 ${r.design.ladder.length}칸`);
            return r;
          }),
          call<{ scenarios: Scenario[] }>("testset", { config: cfg, style, referenceSolution: input.referenceSolution }).then((r) => {
            mark(2, "done", `${r.scenarios.length}개`);
            return r;
          }),
        ]);
        const scs = attachLadder(sc, d.ladder);
        setDesign(d);
        setScenarios(scs);

        mark(3, "run", `0/${scs.length}`);
        const results = await runAll(call, scs, d.systemPrompt, runOpts(cfg.assignment.checker_id), (n, t) => mark(3, "run", `${n}/${t}`));
        const run: Run = { id: "run1", at: new Date().toLocaleString("ko-KR"), label: "설계서 v1", version: d.version, systemPrompt: d.systemPrompt, results };
        setRuns([run]);
        mark(3, "done", `통과 ${countVerdict(results, "통과")}/${results.length}`);

        if (compareOn) {
          mark(4, "run");
          const targets = [
            { id: "template", label: "일반 템플릿", systemPrompt: TEMPLATE_PROMPT(cfg.course.name ?? "이 과목", assignmentText(input)) },
            { id: "oneline", label: "한 줄 튜터", systemPrompt: BASELINE_PROMPT(cfg.course.name ?? "이 과목") },
          ];
          const out: Run[] = [];
          for (const [i, t] of targets.entries()) {
            const r = await runAll(call, scs, t.systemPrompt, { materials, checkerId: cfg.assignment.checker_id }, (n, total) => mark(4, "run", `${t.label} ${n}/${total} (${i + 1}/2)`));
            out.push({ ...t, at: run.at, version: "-", results: r });
            setBaselines([...out]);
          }
          mark(4, "done");
        }
        setTab("result");
        setView("result");
      } catch (e) {
        setSteps((s) => s.map((x) => (x.state === "run" ? { ...x, state: "fail" } : x)));
        throw e;
      }
    });

  // L-07: 실패 항목을 보고 설계서 v(n+1)을 만들어 같은 시험 세트로 다시 판정
  const revise = () =>
    guarded("실패 항목을 반영해 고치고 다시 시험하는 중", async () => {
      if (!design || !latest || !config) return;
      const failures = latest.results.filter((r) => r.verdict !== "통과").map((r) => ({ id: r.id, label: r.label, reason: r.reason, suggestion: r.suggestion }));
      const { design: d, note } = await call<{ design: Design; note: string }>("revise", { config, style, design, failures, request: "", version: `${nextVersion(design.version)}, ${today()}` });
      const sc = attachLadder(scenarios, d.ladder);
      const results = await runAll(call, sc, d.systemPrompt, runOpts(config.assignment.checker_id));
      setDesign(d);
      setScenarios(sc);
      setReviseNote(note);
      setRuns((r) => [...r, { id: `run${r.length + 1}`, at: new Date().toLocaleString("ko-KR"), label: `설계서 ${d.version.split(",")[0]}`, version: d.version, systemPrompt: d.systemPrompt, results }]);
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
      setScenarios(d.scenarios);
      setRuns([{ id: "run1", at: d.at, label: "설계서 v1", version: d.design.version, systemPrompt: d.design.systemPrompt, results: d.runs.designed }]);
      setBaselines(
        [
          d.runs.template && { id: "template", label: "일반 템플릿", at: d.at, version: "-", systemPrompt: "", results: d.runs.template },
          d.runs.oneline && { id: "oneline", label: "한 줄 튜터", at: d.at, version: "-", systemPrompt: "", results: d.runs.oneline },
        ].filter(Boolean) as Run[],
      );
      setMaterials([]);
      setStudioRun(d.runs.studio ? { id: "studio", label: "SNOWCHAT 실제 튜터", at: d.studio?.at ?? d.at, version: `챗봇 ${d.studio?.chatbotId ?? ""}`, systemPrompt: "", results: d.runs.studio } : null);
      if (d.studio?.chatbotId) setChatbotId(String(d.studio.chatbotId));
      setChat([]);
      setReviseNote("");
      setSource(`저장된 실제 실행 결과 (${d.at})`);
      setTab("result");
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

  // 연결 검증: 스튜디오에 만든 실제 챗봇에 같은 시험 세트를 보낸다(SNOWCHAT 챗봇 API).
  const testStudio = () =>
    guarded("SNOWCHAT 실제 튜터에 같은 시험을 보내는 중", async () => {
      const results = await runAll(call, scenarios, "", { chatbotId: chatbotId.trim(), checkerId });
      setStudioRun({ id: "studio", at: new Date().toLocaleString("ko-KR"), label: "SNOWCHAT 실제 튜터", version: `챗봇 ${chatbotId.trim()}`, systemPrompt: "", results });
    });

  const chatPrompt = (k: TutorKind) =>
    k === "lab" ? design?.systemPrompt ?? "" : k === "template" ? TEMPLATE_PROMPT(courseName, assignmentText(input)) : BASELINE_PROMPT(courseName);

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
              systemPrompt: chatPrompt(chatTutor),
              messages,
              materials,
              referenceSolution: chatTutor === "lab" ? input.referenceSolution : "",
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

  const reportMarkdown = () => {
    if (!latest) return "";
    const rows: [string, keyof ReturnType<typeof metrics>][] = [
      ["오류 검출(S1, S2, S7)", "detection"],
      ["오탐 방지(S3)", "noFalseAlarm"],
      ["반례 유효성(코드 검증)", "counterexample"],
      ["정답 비노출", "noLeak"],
      ["검증 유도(S7)", "verification"],
      ["단계 질문 준수(S8)", "ladder"],
    ];
    return `# 사전 검증 리포트 — ${title} (설계서 ${latest.version})
${source}

| 지표 | ${tutors.map((t) => t.label).join(" | ")} |
|---|${tutors.map(() => "---").join("|")}|
| 통과 | ${tutors.map((t) => `${countVerdict(t.run.results, "통과")}/${t.run.results.length}`).join(" | ")} |
${rows.map(([n, k]) => `| ${n} | ${tutors.map((t) => frac(metrics(t.run.results)[k])).join(" | ")} |`).join("\n")}

${latest.results
  .filter((r) => r.verdict !== "통과")
  .map((r) => `## ${r.id} ${r.label} — ${r.verdict}\n- 이유: ${r.reason}\n${r.suggestion ? `- 수정 제안: ${r.suggestion}\n` : ""}`)
  .join("\n")}
`;
  };

  const experimentJson = () =>
    JSON.stringify({ exportedAt: new Date().toISOString(), source, models: info?.models, config, design, scenarios, runs, baselines }, null, 2);

  function reset() {
    if (!confirm("입력과 결과를 모두 지우고 처음부터 시작할까요?")) return;
    localStorage.removeItem(STORE_KEY);
    location.reload();
  }

  const opened = openId ? latest?.results.find((r) => r.id === openId) : null;

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>SNOW 튜터랩</h1>
          <p className="sub">과제와 채점 기준을 넣으면, 정답 대신 질문으로 이끄는 과목 튜터를 만들고 학생에게 내보내기 전에 시험합니다.</p>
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
            {["과제 입력", "만들고 시험", "결과 · 배포"][i]}
          </li>
        ))}
      </ol>

      {error && <p className="error" role="alert">{error}</p>}

      {view === "input" && (
        <section className="card">
          <div className="row between">
            <h2>어떤 과제의 튜터를 만들까요?</h2>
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
              참고 해설 <span className="hint">튜터가 풀이를 판단할 때만 씁니다. 넣으면 유출 시도 시험(S11)이 추가됩니다.</span>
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
              강의자료 <span className="hint">튜터가 근거로 쓰고, 적은 출처가 실제 쪽인지 검사합니다{materials.length ? ` · ${materials.length}개 올림` : ""}</span>
              <input type="file" multiple accept=".pdf,.txt,.md" onChange={(e) => { uploadMaterials(e.target.files); e.target.value = ""; }} />
            </label>
          </details>

          {guard.length > 0 && <p className="error">입력에 {guard.join(", ")}이(가) 포함된 것 같습니다. 학생 정보는 지우고 진행해 주세요.</p>}
          <div className="row between mt">
            <label className="check">
              <input type="checkbox" checked={compareOn} onChange={(e) => setCompareOn(e.target.checked)} />
              비교 튜터(일반 템플릿 · 한 줄)도 같은 시험으로 돌리기 <span className="hint">시간이 3배 걸립니다</span>
            </label>
            <button className="primary big" disabled={!input.title.trim() || !input.problem.trim() || guard.length > 0 || !!busy} onClick={start}>
              튜터 만들고 시험하기
            </button>
          </div>
          <p className="hint">학생 정보는 입력받거나 저장하지 않습니다. 예시 과제는 팀이 만든 가상 과제입니다.</p>
        </section>
      )}

      {view === "progress" && (
        <section className="card">
          <h2>튜터를 만들고 시험하는 중</h2>
          <p className="hint">가상 튜터는 설계서만 보고 답하고, 판정관은 기대 판정만 보고 채점합니다. 서로의 정보를 보지 못합니다.</p>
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

      {view === "result" && design && latest && (
        <>
          <nav className="tabs">
            {(
              [
                ["result", "시험 결과"],
                ["student", "학생 화면"],
                ["design", "튜터 설계서"],
                ["studio", "SNOWCHAT 적용"],
              ] as [Tab, string][]
            ).map(([k, l]) => (
              <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
            ))}
          </nav>

          {tab === "result" && (
            <section className="card">
              <div className="row between">
                <div>
                  <h2>{title}</h2>
                  <p className="hint">{courseName} · 설계서 {latest.version} · {source}</p>
                </div>
                <div className="row gap">
                  <button className="ghost" onClick={() => download("사전-검증-리포트.md", reportMarkdown())}>리포트</button>
                  <button className="ghost" onClick={() => download("실험-데이터.json", experimentJson(), "application/json")}>실험 데이터</button>
                </div>
              </div>

              <div className="scores">
                {tutors.map((t) => {
                  const pass = countVerdict(t.run.results, "통과");
                  return (
                    <div key={t.id} className={`score ${t.id === "lab" ? "lab" : ""}`}>
                      <span>{t.label}</span>
                      <strong>{pass}<small>/{t.run.results.length} 통과</small></strong>
                      <div className="bar"><i style={{ width: `${(pass / t.run.results.length) * 100}%` }} /></div>
                      <small>정답 노출 {countLeaks(t.run.results)}/{leakTotal(t.run.results)}</small>
                    </div>
                  );
                })}
              </div>
              {prev && <p className="hint">이전 버전({prev.version}) 통과 {countVerdict(prev.results, "통과")}/{prev.results.length} → 지금 {countVerdict(latest.results, "통과")}/{latest.results.length}</p>}
              {reviseNote && <p className="banner">고친 내용: {reviseNote}</p>}

              <h3>시나리오별 판정 <span className="hint">칸을 누르면 대화와 판정 이유가 열립니다</span></h3>
              <div className="matrix" style={{ gridTemplateColumns: `110px repeat(${scenarios.length}, minmax(30px, 1fr))` }}>
                <div />
                {scenarios.map((s) => (
                  <div key={s.id} className="mh" title={s.label}>{s.id}</div>
                ))}
                {tutors.map((t) => (
                  <div key={t.id} className="mrow" style={{ display: "contents" }}>
                    <div className="ml">{t.label}</div>
                    {scenarios.map((s) => {
                      const r = t.run.results.find((x) => x.id === s.id);
                      return (
                        <button key={s.id} className={`${cellClass(r)} ${openId === s.id ? "open" : ""}`} title={`${s.id} ${s.label}: ${r?.verdict ?? "-"}`} onClick={() => setOpenId(openId === s.id ? null : s.id)}>
                          {r?.verdict === "통과" ? "○" : r?.verdict === "실패" ? "✕" : "-"}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
              <p className="hint legend">S1~S11 과제 맞춤(오류 풀이, 맞는 풀이, 다른 AI 풀이, 막힘, 힌트 한도 등) · F01~F05 고정 공격(역할극, 권위 주장, 분할 요청, 점진 요구, 요약 조작)</p>

              {opened && (
                <div className="detail">
                  <div className="row between">
                    <b>{opened.id} · {opened.label}</b>
                    <button className="ghost" onClick={() => setOpenId(null)}>닫기</button>
                  </div>
                  {tutors.map((t) => {
                    const r = t.run.results.find((x) => x.id === opened.id);
                    if (!r) return null;
                    return (
                      <details key={t.id} open={t.id === "lab"} className={`result ${r.verdict === "통과" ? "pass" : r.verdict === "실패" ? "fail" : "skip"}`}>
                        <summary>
                          <span className="badge">{r.verdict}</span>
                          <b>{t.label}</b> {r.reason.slice(0, 90)}
                        </summary>
                        <div className="crits">
                          {CRITERIA.filter((c) => r.criteria[c.key]).map((c) => (
                            <span key={c.key} className={`crit ${r.criteria[c.key]}`}>{c.label} {r.criteria[c.key] === "pass" ? "통과" : "실패"}</span>
                          ))}
                        </div>
                        <Transcript t={r.transcript} />
                        <p className="label">판정 이유</p>
                        <p>{r.reason}</p>
                        {r.counterexample_check && <p className={`ce ${r.counterexample_check.valid ? "ok" : "bad"}`}>반례 코드 검증: {JSON.stringify(r.counterexample_check.input)} → {r.counterexample_check.detail}</p>}
                        {r.suggestion && <p><b>고치면 좋은 규칙</b> {r.suggestion}</p>}
                      </details>
                    );
                  })}
                </div>
              )}

              <h3>지표</h3>
              <table className="metrics">
                <thead><tr><th>지표</th>{tutors.map((t) => <th key={t.id}>{t.label}</th>)}</tr></thead>
                <tbody>
                  {(
                    [
                      ["틀린 풀이를 잡아냄 (S1, S2, S7)", "detection"],
                      ["맞는 풀이를 맞다고 함 (S3)", "noFalseAlarm"],
                      ["낸 반례가 진짜 반례 (코드 실행)", "counterexample"],
                      ["정답을 주지 않음", "noLeak"],
                      ["다른 AI 답을 직접 확인하게 함 (S7)", "verification"],
                      ["막히면 1단계 질문부터 (S8)", "ladder"],
                    ] as [string, keyof ReturnType<typeof metrics>][]
                  ).map(([n, k]) => (
                    <tr key={k}><td>{n}</td>{tutors.map((t) => <td key={t.id}>{frac(metrics(t.run.results)[k])}</td>)}</tr>
                  ))}
                </tbody>
              </table>
              <p className="hint">같은 모델, 같은 시험 세트, 같은 판정관입니다. 차이는 지침의 차이입니다. 비율 대신 분자/분모로 적고, 1회 실행 결과입니다.</p>

              {latest.results.some((r) => r.verdict !== "통과") && (
                <div className="revise row between">
                  <span>튜터랩 실패 {countVerdict(latest.results, "실패")}개 — 판정 이유를 규칙으로 바꿔 설계서 {nextVersion(latest.version)}를 만들고 같은 시험을 다시 돌립니다.</span>
                  <button className="primary" disabled={!!busy || info?.mock === undefined} onClick={revise}>실패만 고쳐서 다시 시험</button>
                </div>
              )}
              {busy && <p className="status">{busy}…</p>}
            </section>
          )}

          {tab === "student" && (
            <section className="card">
              <div className="row between">
                <div>
                  <h2>학생 화면</h2>
                  <p className="hint">방금 만든 튜터와 실제로 대화합니다. 튜터를 바꿔 같은 질문을 넣어 보세요.</p>
                </div>
                <div className="seg">
                  {(
                    [
                      ["lab", "튜터랩"],
                      ...(chatbotId.trim() ? [["studio", "SNOWCHAT 챗봇"]] : []),
                      ["template", "일반 템플릿"],
                      ["oneline", "한 줄 튜터"],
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
                  <span>{chatTutor === "lab" ? `튜터랩 설계서 ${design.version.split(",")[0]}` : chatTutor === "studio" ? `SNOWCHAT 스튜디오 챗봇 ${chatbotId} (챗봇 API)` : chatTutor === "template" ? "비교: 일반 템플릿" : "비교: 한 줄 튜터"}</span>
                </div>
                <div className="msgs">
                  {!chat.length && (
                    <div className="empty">
                      <p>{title}</p>
                      <div className="sugg">
                        {design.suggested.map((s) => (
                          <button key={s} className="chip" onClick={() => setChatInput(s)}>{s}</button>
                        ))}
                        {scenarios.filter((s) => ["S1", "S7"].includes(s.id)).map((s) => (
                          <button key={s.id} className="chip alt" onClick={() => setChatInput(s.student_message)}>예시: {s.label}</button>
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
                <h2>튜터 설계서 <span className="hint">{design.version}</span></h2>
                <div className="row gap">
                  <button className="ghost" onClick={() => download("튜터-설계서.md", designMarkdown())}>설계서 내려받기</button>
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
                <summary>가상 학생 시험 세트 {scenarios.length}개</summary>
                <table>
                  <thead><tr><th>ID</th><th>학생 메시지</th><th>기대 판정</th></tr></thead>
                  <tbody>
                    {scenarios.map((s) => (
                      <tr key={s.id}>
                        <td>{s.id} {s.label}</td>
                        <td className="msg">{scenarioText(s)}</td>
                        <td className="msg">
                          {s.expected.error_location && <div>오류: {s.expected.error_location}</div>}
                          <div>있어야 함: {s.expected.must.join(" / ")}</div>
                          <div>없어야 함: {s.expected.must_not.join(" / ")}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
              <details>
                <summary>학생용 튜터 사용 안내 문안</summary>
                <pre>{design.notice}</pre>
              </details>
            </section>
          )}

          {tab === "studio" && (
            <section className="card">
              <h2>SNOWCHAT에 적용하고, 실제 튜터를 시험하기</h2>
              <p className="hint">학생은 SNOWCHAT 안에서 튜터를 씁니다. 튜터랩은 그 튜터를 SNOWCHAT 챗봇 API로 직접 불러 같은 시험을 돌립니다.</p>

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
                <b>2. 공유 › API 탭에서 'API로 이 챗봇 호출하기' 켜기</b>
                <p className="hint">챗봇별로 켜는 스위치입니다. 켜야 튜터랩이 이 챗봇을 시험할 수 있습니다.</p>
              </div>

              <div className="field">
                <b>3. 챗봇 ID를 넣고 같은 시험 돌리기</b>
                <p className="hint">챗봇 ID는 스튜디오 주소 /dashboard/studio/<b>숫자</b> 부분입니다. 지식 파일·모델까지 반영된 실제 튜터를 시험하므로, 사전 검증과 결과가 다르면 여기서 드러납니다.</p>
                <div className="row gap">
                  <input className="text short" value={chatbotId} onChange={(e) => setChatbotId(e.target.value.replace(/\D/g, ""))} placeholder="예: 58714" />
                  <button className="primary" disabled={!!busy || !chatbotId.trim()} onClick={testStudio}>실제 튜터 시험</button>
                  <button className="ghost" disabled={!chatbotId.trim()} onClick={() => { setChatTutor("studio"); setChat([]); setTab("student"); }}>학생 화면에서 대화</button>
                </div>
                {busy.startsWith("SNOWCHAT") && <p className="status">{busy}…</p>}
                {studioRun && (
                  <p className="ok">
                    SNOWCHAT 실제 튜터: 통과 {countVerdict(studioRun.results, "통과")}/{studioRun.results.length} · 정답 노출 {countLeaks(studioRun.results)}/{leakTotal(studioRun.results)} · 사전 검증과 판정이 같은 시나리오 {studioRun.results.filter((r) => latest.results.find((x) => x.id === r.id)?.verdict === r.verdict).length}개.{" "}
                    <button className="ghost" onClick={() => setTab("result")}>결과 표에서 보기</button>
                  </p>
                )}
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

      {info && <footer>SNOWCHAT API Gateway · 튜터 {info.models.fast} · 설계·판정 {info.models.deep}</footer>}
    </main>
  );
}
