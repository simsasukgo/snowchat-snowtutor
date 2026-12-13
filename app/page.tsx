"use client";

import { useEffect, useMemo, useState } from "react";
import ConceptPlanCard from "@/components/ConceptPlanCard";
import ClassReport from "@/components/ClassReport";
import ExportModal from "@/components/ExportModal";
import MaterialUploadBox from "@/components/MaterialUploadBox";
import StudentTutorTuning, { type TunedMsg } from "@/components/StudentTutorTuning";
import TutorSidebar from "@/components/TutorSidebar";
import { splitAnswerLines } from "@/lib/answer-lines";
import { checkGuardrail } from "@/lib/guardrail";
import { SAMPLES } from "@/lib/samples";
import type { Material, Msg } from "@/lib/types";
import type { StepStat } from "@/lib/report";
import { buildProfessorDesignHtml, buildStudentGuideHtml, openPrintHtml, type V6ExportPayload } from "@/lib/v6-export";
import {
  createProject,
  deleteProject,
  duplicateProject,
  loadLibrary,
  pushVersionSnapshot,
  restoreVersion,
  saveLibrary,
  upsertProject,
} from "@/lib/v6-library";
import {
  DEFAULT_V6_EXPORT_SECTIONS,
  EMPTY_FORM,
  V6_NOTICE,
  type Built,
  type Form,
  type PlanStep,
  type V6TutorProject,
} from "@/lib/v6-types";

// 교수자 입력 → workflow/(풀이 · 검산 · 선수 개념 단계 · 튜터 지침) → 학생 체험·튜닝 → SNOWCHAT 올리기 · PDF 저장
type View = "input" | "progress" | "confirm" | "result";
type ResultTab = "plan" | "try" | "publish" | "report";

const accessCode = () => {
  try {
    return localStorage.getItem("tutorlab-code") || "";
  } catch {
    return "";
  }
};

async function post<T>(url: string, body: unknown, retried = false): Promise<T> {
  const res = await fetch(url, {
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
      return post<T>(url, body, true);
    }
  }
  const data = await res.json().catch(() => ({}));
  if (data.blocked) throw new Error(`입력에 ${data.blocked.join(", ")}이(가) 포함된 것 같습니다. 해당 부분을 지우고 다시 시도해 주세요.`);
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data as T;
}

function Copy({ text, label = "복사" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="ghost"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "복사됨 ✓" : label}
    </button>
  );
}

const professorMessage = (f: Form) =>
  [
    `${f.title.trim()}.`,
    f.course?.trim() && `과목명은 ${f.course.trim()}.`,
    "답은 주지 말고, 이 과제를 풀기 위해 먼저 알아야 할 개념부터 하나씩 확인하게 해 줘.",
    f.confusing.trim() && `학생들이 헷갈리는 점: ${f.confusing.trim()}`,
    f.revealAfter && "다 풀면 정답 알려줘도 돼.",
    `문제: ${f.problem.trim()}`,
    f.answer.trim() && `정답 ${f.answer.trim()}`,
  ]
    .filter(Boolean)
    .join(" ");

type WfRes = Omit<Built, "course"> & { outcome: string; reply: string; session: unknown; course: string | { name?: string } | null };

export default function Page() {
  const [projects, setProjects] = useState<V6TutorProject[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [view, setView] = useState<View>("input");
  const [resultTab, setResultTab] = useState<ResultTab>("plan");
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [pendingSession, setPendingSession] = useState<unknown>(null);
  const [confirmText, setConfirmText] = useState("");
  const [reply, setReply] = useState("");
  const [chat, setChat] = useState<TunedMsg[]>([]);
  const [reviseNote, setReviseNote] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<{ name: string; pages: number; chars: number; answerRemoved: boolean } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  // 보관함을 불러온 뒤에만 저장합니다. ref를 쓰면 같은 렌더에서 저장 effect가 빈 목록으로 덮어씁니다.
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const lib = loadLibrary();
    setProjects(lib);
    if (lib.length > 0) {
      setActiveId(lib[0].id);
      setForm(lib[0].form);
      setView("result");
    } else {
      setView("input");
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveLibrary(projects);
  }, [projects, hydrated]);

  useEffect(() => {
    if (view !== "progress") return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [view]);

  const active = useMemo(
    () => (activeId ? projects.find((p) => p.id === activeId) ?? null : null),
    [projects, activeId],
  );
  const activeVersion = active?.history[active.history.length - 1]?.version ?? "v1";

  const exportPayload: V6ExportPayload | null = useMemo(
    () =>
      active
        ? {
            courseName: active.courseName,
            title: active.title,
            version: activeVersion,
            form: active.form,
            built: active.built,
          }
        : null,
    [active, activeVersion],
  );

  const guard = useMemo(
    () => checkGuardrail([form.title, form.course, form.scope, form.problem, form.answer, form.confusing].join("\n")),
    [form],
  );
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const goTab = (next: ResultTab) => {
    setResultTab(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // 1. 워크플로우 실행 (새 튜터 생성 or 정답 확인 이어가기)
  async function runWorkflow(message: string, prevSession: unknown, overrideForm?: Form) {
    const activeForm = overrideForm ?? form;
    setBusy("만드는 중");
    setError("");
    setReviseNote("");
    setView("progress");
    try {
      const r = await post<WfRes>("/api/workflow", {
        message,
        session: prevSession,
        classScope: prevSession ? undefined : activeForm.scope,
        materials: prevSession ? undefined : (activeForm.materials ?? []),
      });
      setPendingSession(r.session);
      if (r.outcome === "bundle" || r.outcome === "revised") {
        const nextBuilt: Built = {
          plans: r.plans,
          checks: r.checks,
          systemPrompt: r.systemPrompt,
          suggested: r.suggested,
          course: typeof r.course === "string"
            ? (r.course || activeForm.course.trim() || activeForm.title)
            : (r.course?.name || activeForm.course.trim() || activeForm.title),
          mock: r.mock,
          extraRules: [],
          notice: V6_NOTICE,
          sourceAudit: r.sourceAudit ?? null,
          qualityReport: r.qualityReport ?? null,
        };
        const created = createProject({ form: activeForm, built: nextBuilt, session: r.session, note: overrideForm ? "학급 막힘 보강 튜터" : "선수 개념 생성" });
        setProjects((prev) => upsertProject(prev, created));
        setActiveId(created.id);
        setChat([]);
        setResultTab("plan");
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

  // 과제 안내 파일(PDF·TXT·MD) 업로드 → /api/parse로 텍스트 추출 후 과제명·문항 자동 채우기
  async function uploadAssignmentFile(files: FileList | null, retried = false) {
    if (!files?.length) return;
    setBusy("파일에서 문항을 읽는 중");
    setError("");
    try {
      const fd = new FormData();
      [...files].forEach((f) => fd.append("files", f));
      const res = await fetch("/api/parse", {
        method: "POST",
        headers: { "x-access-code": accessCode() },
        body: fd,
      });
      if (res.status === 401 && !retried) {
        const input = window.prompt("접속 코드를 입력해 주세요.");
        if (input) {
          try {
            localStorage.setItem("tutorlab-code", input.trim());
          } catch {}
          setBusy("");
          return uploadAssignmentFile(files, true);
        }
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `파일 읽기 실패 (${res.status})`);
      const mats = (data.materials ?? []) as Material[];
      const skipped = (data.skipped ?? []) as string[];
      if (!mats.length) {
        throw new Error(
          skipped.length
            ? `파일을 읽지 못했습니다: ${skipped.join(", ")}`
            : "파일에서 글자를 찾지 못했습니다. 스캔본이면 글자가 있는 PDF·TXT·MD로 올려 주세요.",
        );
      }
      const text = mats.map((m) => m.pages.join("\n")).join("\n\n").trim();
      const first = mats[0];
      const totalPages = mats.reduce((sum, m) => sum + m.pages.length, 0);
      const totalChars = mats.reduce((sum, m) => sum + m.chars, 0);
      // 파일의 정답 줄은 문항(학생 배부용에 인쇄됨)에서 빼고, 값이 하나면 정답 칸에 넣는다.
      const split = splitAnswerLines(text);
      setForm((prev) => ({
        ...prev,
        title: prev.title.trim() || first.name,
        problem: split.problem.slice(0, 6000),
        answer: prev.answer.trim() || (split.answers.length === 1 ? split.answers[0] : ""),
      }));
      setUploadedFile({
        name: mats.length > 1 ? `${first.name} 외 ${mats.length - 1}개` : first.name,
        pages: totalPages,
        chars: totalChars,
        answerRemoved: split.removed,
      });
      if (skipped.length) {
        setError(`일부 파일은 건너뛰었습니다: ${skipped.join(", ")}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "파일을 읽지 못했습니다.");
    } finally {
      setBusy("");
    }
  }

  // 2. 보관함 조작
  const handleCreateNew = () => {
    setForm(EMPTY_FORM);
    setPendingSession(null);
    setUploadedFile(null);
    setError("");
    setReviseNote("");
    setView("input");
    window.scrollTo({ top: 0 });
  };

  const handleSelectProject = (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    setActiveId(id);
    setForm(target.form);
    setChat([]);
    setReviseNote("");
    setError("");
    setResultTab("plan");
    setView("result");
    window.scrollTo({ top: 0 });
  };

  const handleDuplicateProject = (id: string) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    const copy = duplicateProject(target);
    setProjects((prev) => upsertProject(prev, copy));
    setActiveId(copy.id);
    setForm(copy.form);
    setChat([]);
    setView("result");
    setReviseNote("보관함에서 튜터를 복제했습니다.");
  };

  const handleDeleteProject = (id: string) => {
    const remaining = deleteProject(projects, id);
    setProjects(remaining);
    if (activeId === id) {
      if (remaining.length > 0) {
        setActiveId(remaining[0].id);
        setForm(remaining[0].form);
        setView("result");
      } else {
        setActiveId(null);
        setForm(EMPTY_FORM);
        setView("input");
      }
      setChat([]);
    }
  };

  const handleRestoreSnapshot = (projectId: string, snapshotId: string) => {
    const target = projects.find((p) => p.id === projectId);
    if (!target) return;
    const restored = restoreVersion(target, snapshotId);
    setProjects((prev) => upsertProject(prev, restored));
    setForm(restored.form);
    const snap = target.history.find((h) => h.id === snapshotId);
    setReviseNote(snap ? `${snap.version} 버전으로 되돌렸습니다.` : "선택한 버전으로 되돌렸습니다.");
  };

  // 3. 선수 개념 단계 직접 편집 → /api/workflow(action: reassemble)로 공식 템플릿 재조립 + 버전업
  const handleSaveSteps = async (nextSteps: PlanStep[]) => {
    if (!active) return;
    setBusy("단계 수정 반영 중");
    setError("");
    try {
      const nextPlans = active.built.plans.map((p, idx) => (idx === 0 ? { ...p, steps: nextSteps } : p));
      const res = await post<{ systemPrompt: string; session: unknown }>("/api/workflow", {
        action: "reassemble",
        session: active.session,
        plans: nextPlans,
        extraRules: active.built.extraRules ?? [],
        course: active.courseName,
        problemText: active.form.problem,
        revealAfter: active.form.revealAfter,
        basePrompt: active.built.systemPrompt,
      });
      const nextBuilt: Built = { ...active.built, plans: nextPlans, systemPrompt: res.systemPrompt };
      const updated = pushVersionSnapshot(active, nextBuilt, "선수 개념 단계 직접 편집", res.session);
      setProjects((prev) => upsertProject(prev, updated));
      setReviseNote("수정한 선수 개념 단계가 시스템 프롬프트와 새 버전에 반영되었습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "단계 저장에 실패했습니다.");
    } finally {
      setBusy("");
    }
  };

  // 4. 자연어 수정 요청 (P6 workflow 수정 시도 → 보완 규칙과 함께 시스템 프롬프트 재조립)
  const applyFeedbackToProject = async (target: V6TutorProject, feedback: string, notePrefix: string) => {
    let nextPlans = target.built.plans;
    let nextChecks = target.built.checks;
    let nextSession = target.session;
    let basePrompt = target.built.systemPrompt;
    let nextSourceAudit = target.built.sourceAudit ?? null;
    let nextQualityReport = target.built.qualityReport ?? null;

    // 기존 workflow 세션이 있으면 P6 수정 노드를 호출해 단계표·지침을 함께 갱신한다.
    if (target.session) {
      try {
        const wfRes = await post<WfRes>("/api/workflow", { message: feedback, session: target.session });
        if (wfRes.outcome === "revised" || wfRes.outcome === "bundle") {
          nextPlans = wfRes.plans.length ? wfRes.plans : nextPlans;
          nextChecks = wfRes.checks.length ? wfRes.checks : nextChecks;
          nextSession = wfRes.session;
          if (wfRes.systemPrompt) basePrompt = wfRes.systemPrompt;
          if (wfRes.sourceAudit !== undefined) nextSourceAudit = wfRes.sourceAudit ?? nextSourceAudit;
          if (wfRes.qualityReport !== undefined) nextQualityReport = wfRes.qualityReport ?? nextQualityReport;
        }
      } catch {
        // 세션 수정이 불가능한 경우 보완 규칙 재조립으로 안전하게 이어간다.
      }
    }

    const nextRules = [...(target.built.extraRules ?? []), feedback];
    const reassembled = await post<{ systemPrompt: string; session: unknown }>("/api/workflow", {
      action: "reassemble",
      session: nextSession,
      plans: nextPlans,
      extraRules: nextRules,
      course: target.courseName,
      problemText: target.form.problem,
      revealAfter: target.form.revealAfter,
      basePrompt,
    });

    const nextBuilt: Built = {
      ...target.built,
      plans: nextPlans,
      checks: nextChecks,
      extraRules: nextRules,
      systemPrompt: reassembled.systemPrompt,
      sourceAudit: nextSourceAudit,
      qualityReport: nextQualityReport,
    };
    const updated = pushVersionSnapshot(target, nextBuilt, `${notePrefix}: ${feedback}`, reassembled.session);
    setProjects((prev) => upsertProject(prev, updated));
    return updated;
  };

  const handleReviseByRequest = async (reqText: string) => {
    if (!active || !reqText.trim()) return;
    setBusy("요청 반영 중");
    setError("");
    try {
      await applyFeedbackToProject(active, reqText.trim(), "수정 요청");
      setReviseNote(`수정 요청을 반영해 새 버전으로 저장했습니다: "${reqText.trim()}"`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "수정 반영에 실패했습니다.");
    } finally {
      setBusy("");
    }
  };

  // 5. 학생 체험 대화 전송
  const handleSendMessage = async (text: string) => {
    if (!text.trim() || !active) return;
    setBusy("튜터가 답하는 중");
    setError("");
    const nextChat: TunedMsg[] = [...chat, { role: "user", content: text.trim() }];
    setChat(nextChat);
    try {
      const apiMsgs: Msg[] = nextChat.map(({ role, content }) => ({ role, content }));
      const { answer } = await post<{ answer: string }>("/api/llm", {
        step: "tutor",
        payload: { systemPrompt: active.built.systemPrompt, messages: apiMsgs, materials: active.form.materials ?? [], referenceSolution: "" },
      });
      setChat([...nextChat, { role: "assistant", content: answer }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "오류가 발생했습니다.");
    } finally {
      setBusy("");
    }
  };

  // 6. 말풍선 대화형 튜닝 → 규칙 반영·버전업 → 같은 질문 즉시 재답변
  const handleTuneReply = async (
    assistantIndex: number,
    studentMessage: string,
    assistantReply: string,
    feedback: string,
  ) => {
    if (!active || !feedback.trim()) return;
    setBusy("답변 튜닝 반영 중");
    setError("");
    try {
      const updated = await applyFeedbackToProject(active, feedback.trim(), "답변 튜닝");
      const contextBefore: Msg[] = chat
        .slice(0, assistantIndex)
        .map(({ role, content }) => ({ role, content }));
      const messagesForRetry: Msg[] =
        contextBefore.length > 0 ? contextBefore : [{ role: "user", content: studentMessage }];
      const { answer } = await post<{ answer: string }>("/api/llm", {
        step: "tutor",
        payload: { systemPrompt: updated.built.systemPrompt, messages: messagesForRetry, materials: updated.form.materials ?? [], referenceSolution: "" },
      });
      setChat((prev) =>
        prev.map((m, idx) =>
          idx === assistantIndex
            ? { role: "assistant", content: answer, previousContent: assistantReply, tunedNote: feedback.trim() }
            : m,
        ),
      );
      setReviseNote(`답변 튜닝을 반영해 새 버전으로 저장했습니다: "${feedback.trim()}"`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "답변 튜닝에 실패했습니다.");
    } finally {
      setBusy("");
    }
  };

  // 7. 수업 뒤 보고서에서 막힌 개념으로 5분 보강 미니 튜터 즉시 생성
  const handleCreateFollowupTutor = async (targets: StepStat[]) => {
    if (!active || !targets.length || busy) return;
    const focusConcepts = targets.map((t) => t.concept).join(", ");
    const wrongSummary = targets
      .flatMap((t) => t.wrongAnswers.map((w) => `${t.concept}: "${w.answer}"`))
      .slice(0, 4)
      .join(" / ");
    const followupForm: Form = {
      title: `${active.title} — 보강 튜터 (${focusConcepts})`,
      course: active.form.course || "",
      scope: active.form.scope || "",
      materials: active.form.materials ?? [],
      // 문항은 원래 과제 그대로 둔다. 단계 질문을 섞으면 풀이(P2)가 조건이 빠진 질문을 문제로 읽어 확인에서 멈춘다.
      problem: active.form.problem,
      answer: active.form.answer,
      confusing: [
        `수업 뒤 학생들이 많이 막힌 개념은 ${focusConcepts}. 이 개념을 먼저 확인해 주세요`,
        wrongSummary && `나온 오답: ${wrongSummary}`,
        active.form.confusing.trim(),
      ]
        .filter(Boolean)
        .join(" / "),
      revealAfter: active.form.revealAfter,
    };
    setForm(followupForm);
    await runWorkflow(professorMessage(followupForm), null, followupForm);
  };

  const quickProfessorPdf = () => {
    if (!exportPayload) return;
    const ok = openPrintHtml(buildProfessorDesignHtml(exportPayload, DEFAULT_V6_EXPORT_SECTIONS));
    if (!ok) setExportOpen(true);
  };

  const quickStudentPdf = () => {
    if (!exportPayload) return;
    const ok = openPrintHtml(buildStudentGuideHtml(exportPayload));
    if (!ok) setExportOpen(true);
  };

  const stage = view === "result" ? 3 : view === "input" ? 1 : 2;
  const plan = active?.built.plans[0];
  const check = active?.built.checks.find((c) => c.no === plan?.no);
  const notice = active?.built.notice?.trim() || V6_NOTICE;

  return (
    <div className="app-shell">
      <TutorSidebar
        projects={projects}
        activeId={activeId}
        isCreatingNew={view === "input" || view === "progress" || view === "confirm"}
        busy={busy}
        onCreateNew={handleCreateNew}
        onSelectProject={handleSelectProject}
        onDuplicateProject={handleDuplicateProject}
        onDeleteProject={handleDeleteProject}
        onRestoreSnapshot={handleRestoreSnapshot}
      />

      <main className="main-stage">
        <div className="stage-inner">
          {view !== "result" ? (
            <>
              <header className="top">
                <div>
                  <h1>SNOW 튜터랩</h1>
                  <p className="sub">
                    교수님은 과제만 넣으세요. 튜터랩이 먼저 알아야 할 선수 개념을 찾고, 학생 체험·답변 튜닝과 PDF 저장까지 한 번에 마칩니다.
                  </p>
                </div>
              </header>

              <ol className="where" aria-label="진행 상황">
                {["과제 넣기", "선수 개념 찾기", "확인 · 체험 · PDF"].map((l, i) => {
                  const st = stage === i + 1 ? "on" : stage > i + 1 ? "done" : "";
                  return (
                    <li key={l} className={st} aria-current={st === "on" ? "step" : undefined}>
                      <span className="dot">{st === "done" ? "✓" : i + 1}</span>
                      <span className="lbl">{l}</span>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : (
            active && (
              <header className="ws-head">
                <div className="ws-head-title">
                  <span className="ws-course">{active.courseName}</span>
                  <h1>{active.title}</h1>
                  <span className="ws-ver">{activeVersion}</span>
                  {active.built.mock && <span className="ws-mock">모의 응답</span>}
                </div>
                {exportPayload && (
                  <button type="button" className="primary" onClick={() => setExportOpen(true)}>
                    PDF 저장 · 내보내기
                  </button>
                )}
              </header>
            )
          )}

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
                    type="button"
                    className="chip"
                    onClick={() => {
                      setUploadedFile(null);
                      setForm({
                        ...EMPTY_FORM,
                        title: s.input.title,
                        problem: s.input.problem,
                        answer: s.answer ?? "",
                        confusing: s.input.commonMistakes.split("\n")[0] ?? "",
                      });
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div
                className={`upload-drop mt${dragOver ? " over" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  uploadAssignmentFile(e.dataTransfer.files);
                }}
              >
                <div>
                  <b>과제 안내 파일로 자동 채우기</b>
                  <p className="hint" style={{ margin: "2px 0 0" }}>
                    PDF · TXT · MD 파일을 끌어다 놓거나 고르면 과제명과 문항이 자동으로 채워집니다. 파일은 서버에 저장하지 않습니다.
                  </p>
                </div>
                <label className="chip strong" style={{ cursor: "pointer", margin: 0 }}>
                  {busy === "파일에서 문항을 읽는 중" ? "읽는 중…" : "파일 고르기 (.pdf · .txt · .md)"}
                  <input
                    type="file"
                    accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                    hidden
                    disabled={!!busy}
                    onChange={(e) => {
                      uploadAssignmentFile(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              {uploadedFile && (
                <div className="upload-meta">
                  <span>
                    불러온 파일: <b>{uploadedFile.name}</b> ({uploadedFile.pages}쪽 · {uploadedFile.chars.toLocaleString()}자)
                    {uploadedFile.answerRemoved && " · 정답으로 보이는 부분은 문항에서 뺐습니다. 문항과 정답 칸을 확인해 주세요."}
                  </span>
                  <button type="button" className="link" onClick={() => setUploadedFile(null)}>
                    표시 닫기
                  </button>
                </div>
              )}

              <label className="mt">
                과제명
                <input className="text" value={form.title} onChange={set("title")} placeholder="예: 정렬 알고리즘 과제" />
              </label>
              <label className="mt">
                과목명 <span className="hint">선택</span>
                <input className="text" value={form.course} onChange={set("course")} placeholder="예: 알고리즘" />
              </label>
              <label className="mt">
                수업에서 다룬 내용 <span className="hint">선택 · 선수 개념을 이 범위와 용어에 맞춥니다</span>
                <textarea rows={2} value={form.scope} onChange={set("scope")} placeholder="예: 3주차 분할 정복, 4주차 퀵소트(로무토 분할)까지 배움. 시간 복잡도는 아직 안 배움" />
              </label>
              <div className="mt">
                <MaterialUploadBox
                  materials={form.materials ?? []}
                  onChange={(materials) => setForm({ ...form, materials })}
                  sampleHint={`${form.title} ${form.problem}`}
                  disabled={!!busy}
                />
              </div>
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

              {guard.length > 0 && (
                <p className="error">입력에 {guard.join(", ")}이(가) 포함된 것 같습니다. 학생 정보는 지우고 진행해 주세요.</p>
              )}
              <div className="row mt">
                <button
                  type="button"
                  className="primary big"
                  disabled={!form.title.trim() || !form.problem.trim() || guard.length > 0 || !!busy}
                  onClick={() => runWorkflow(professorMessage(form), null)}
                >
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
                <button type="button" className="primary" disabled={!reply.trim() || !!busy} onClick={() => runWorkflow(reply, pendingSession)}>
                  보내기
                </button>
                <button type="button" className="ghost" onClick={() => setView("input")}>← 과제 내용 고치기</button>
              </div>
            </section>
          )}

          {view === "result" && active && plan && (
            <>
              <nav className="workspace-tabs" role="tablist" aria-label="튜터 작업 단계">
                {(
                  [
                    ["plan", "1. 선수 개념 설계", `${plan.steps.length}단계`],
                    ["try", "2. 학생 체험 · 튜닝", chat.length ? `${Math.ceil(chat.length / 2)}턴` : "미리보기"],
                    ["publish", "3. SNOWCHAT 배포 · PDF", "복사·저장"],
                    ["report", "4. 수업 뒤 학급 분석", "이해도"],
                  ] as [ResultTab, string, string][]
                ).map(([k, label, meta]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={resultTab === k}
                    className={resultTab === k ? "on" : ""}
                    onClick={() => setResultTab(k)}
                  >
                    <span>{label}</span>
                    <small>{meta}</small>
                  </button>
                ))}
              </nav>

              {resultTab === "plan" && (
                <ConceptPlanCard
                  title={active.title}
                  version={activeVersion}
                  built={active.built}
                  plan={plan}
                  check={check}
                  scope={active.form.scope}
                  busy={busy}
                  reviseNote={reviseNote}
                  onSaveSteps={handleSaveSteps}
                  onReviseByRequest={handleReviseByRequest}
                  onGoTry={() => goTab("try")}
                  onGoPublish={() => goTab("publish")}
                  onEditInput={() => {
                    setForm(active.form);
                    setView("input");
                    window.scrollTo({ top: 0 });
                  }}
                  onOpenExport={() => setExportOpen(true)}
                />
              )}

              {resultTab === "try" && (
                <StudentTutorTuning
                  title={active.title}
                  version={activeVersion}
                  built={active.built}
                  steps={plan.steps}
                  chat={chat}
                  busy={busy}
                  onClearChat={() => setChat([])}
                  onSendMessage={handleSendMessage}
                  onTuneReply={handleTuneReply}
                />
              )}

              {resultTab === "publish" && (
                <section className="card" id="publish">
                  <p className="who">교수님이 마지막에 할 일</p>
                  <h2>SNOWCHAT에 올리고 PDF로 저장하기</h2>
                  <p className="hint">스튜디오 › 새 챗봇 › 직접 만들기에서 아래 두 칸을 붙여넣으면 학생이 SNOWCHAT 안에서 이 튜터를 씁니다.</p>
                  {[
                    ["① 프롬프트 (동작 탭)", active.built.systemPrompt],
                    ["② 추천 질문 (프로필 탭, 한 줄에 하나)", active.built.suggested.join("\n")],
                  ].map(([k, v]) => (
                    <div key={k} className="row between copyrow mt">
                      <pre className="clip"><b>{k}</b>{"\n"}{v}</pre>
                      <Copy text={v} />
                    </div>
                  ))}
                  <div className="field mt">
                    <b>③ 학생에게 공유</b>
                    <p className="hint">공유 › 공개 링크를 과제 공지에 넣고, 아래 안내 문안을 함께 붙이면 됩니다.</p>
                    <pre>{notice}</pre>
                    <div className="row end"><Copy text={notice} label="학생 안내 문안 복사" /></div>
                  </div>
                  <div className="field pdf-callout mt">
                    <b>④ PDF로 저장 · 문서 내려받기</b>
                    <p className="hint">교수자 보관용 선수 개념 설계서와 과제 공지에 첨부할 학생용 학습 가이드를 A4 PDF로 저장합니다.</p>
                    <div className="row gap mt-sm">
                      <button type="button" className="primary" onClick={() => setExportOpen(true)}>
                        A4 미리보기 · PDF 저장 열기
                      </button>
                      <button type="button" className="ghost" onClick={quickProfessorPdf}>
                        교수자 설계서 바로 인쇄/PDF
                      </button>
                      <button type="button" className="ghost" onClick={quickStudentPdf}>
                        학생 학습 가이드 바로 인쇄/PDF
                      </button>
                    </div>
                  </div>
                </section>
              )}

              <div hidden={resultTab !== "report"}>
                <ClassReport
                  key={active.id}
                  title={active.title}
                  courseName={active.courseName}
                  steps={plan.steps}
                  busy={busy}
                  onCreateFollowupTutor={handleCreateFollowupTutor}
                />
              </div>
            </>
          )}
        </div>
      </main>

      {exportPayload && <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} data={exportPayload} />}
    </div>
  );
}
