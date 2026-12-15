"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CircleHelp,
  ChevronRight,
  Copy as CopyIcon,
  ExternalLink,
  FileCheck2,
  FileDown,
  Layers,
  Loader2,
  Printer,
  Send,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import ConceptPlanCard from "@/components/ConceptPlanCard";
import ClassReport from "@/components/ClassReport";
import ExportModal from "@/components/ExportModal";
import MaterialUploadBox from "@/components/MaterialUploadBox";
import StudioVerifyPanel from "@/components/StudioVerifyPanel";
import StudioVisualGuide from "@/components/StudioVisualGuide";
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
  buildBackup,
  parseBackup,
  mergeProjects,
} from "@/lib/v6-library";
import {
  DEFAULT_V6_EXPORT_SECTIONS,
  EMPTY_FORM,
  V6_NOTICE,
  type Built,
  type Form,
  type PlanStep,
  type StudioVerifyReport,
  type TeacherCriterion,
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
  if (data.blocked) throw new Error(`입력에 ${data.blocked.join(", ")}이(가) 포함된 것 같아요. 해당 부분을 지우고 다시 시도해 주세요.`);
  if (!res.ok) throw new Error(data.error || `요청 실패 (${res.status})`);
  return data as T;
}

function Copy({ text, label = "복사", onCopied }: { text: string; label?: string; onCopied?: () => void }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="ghost ico-btn"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        onCopied?.();
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check size={14} strokeWidth={2} /> : <CopyIcon size={14} strokeWidth={1.85} />}
      <span>{done ? "복사됨" : label}</span>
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
  const [pendingDemo, setPendingDemo] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [reply, setReply] = useState("");
  const [chat, setChat] = useState<TunedMsg[]>([]);
  const [reviseNote, setReviseNote] = useState("");
  const [toast, setToast] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [uploadedFile, setUploadedFile] = useState<{ name: string; pages: number; chars: number; answerRemoved: boolean } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  // 보관함을 불러온 뒤에만 저장합니다. ref를 쓰면 같은 렌더에서 저장 effect가 빈 목록으로 덮어씁니다.
  const [hydrated, setHydrated] = useState(false);
  // 처음 쓰는 사람에게만 사용 안내를 펼쳐 둡니다. 닫으면 이 브라우저에 기억합니다.
  const [guideOpen, setGuideOpen] = useState(false);
  const [storageError, setStorageError] = useState(false);
  // 실제 행동 기반 단계 완료 기록(프로젝트별): 탭 클릭만으로는 체크되지 않고 실제 수행 시에만 체크됩니다.
  const [completedByProject, setCompletedByProject] = useState<Record<string, Partial<Record<ResultTab, boolean>>>>({});
  const markDone = (step: ResultTab, val = true, targetId = activeId) => {
    if (!targetId) return;
    setCompletedByProject((prev) => {
      const cur = prev[targetId] ?? {};
      if (cur[step] === val) return prev;
      return { ...prev, [targetId]: { ...cur, [step]: val } };
    });
  };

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
    try {
      if (!localStorage.getItem("tutorlab-guide-closed")) setGuideOpen(true);
    } catch {
      setGuideOpen(true);
    }
  }, []);

  const closeGuide = () => {
    setGuideOpen(false);
    try {
      localStorage.setItem("tutorlab-guide-closed", "1");
    } catch {}
  };
  const loadSample = (s: (typeof SAMPLES)[number]) => {
    setUploadedFile(null);
    setForm({
      ...EMPTY_FORM,
      title: s.input.title,
      problem: s.input.problem,
      answer: s.answer ?? "",
      confusing: s.input.commonMistakes.split("\n")[0] ?? "",
    });
  };

  useEffect(() => {
    if (!hydrated) return;
    setStorageError(!saveLibrary(projects));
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
  async function runWorkflow(message: string, prevSession: unknown, overrideForm?: Form, demo = false) {
    const activeForm = overrideForm ?? form;
    setBusy("만드는 중");
    setError("");
    setReviseNote("");
    setView("progress");
    try {
      const r = await post<WfRes>("/api/workflow", {
        demo,
        message,
        problemText: prevSession ? undefined : activeForm.problem,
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
          course: (r.mock && activeForm.course.trim()) ||
            (typeof r.course === "string" ? r.course : r.course?.name) || activeForm.course.trim() || activeForm.title,
          mock: r.mock,
          extraRules: [],
          notice: V6_NOTICE,
          sourceAudit: r.sourceAudit ?? null,
          qualityReport: r.qualityReport ?? null,
        };
        const note = overrideForm && activeForm.title.includes("보강 튜터") ? "학급 막힘 보강 튜터" : r.mock ? "모의 체험" : "선수 개념 생성";
        const created = createProject({ form: activeForm, built: nextBuilt, session: r.session, note });
        setProjects((prev) => upsertProject(prev, created));
        setActiveId(created.id);
        setChat([]);
        setResultTab("plan");
        setView("result");
        window.scrollTo({ top: 0 });
      } else if (r.outcome === "confirm" || r.outcome === "asked") {
        setPendingDemo(r.mock);
        setConfirmText(r.reply);
        setReply("");
        setView("confirm");
      } else {
        throw new Error(r.reply || "과제를 읽지 못했어요. 과제 문항을 다시 확인해 주세요.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "오류가 났어요.");
      setView("input");
    } finally {
      setBusy("");
    }
  }

  const startDemo = () => {
    const sample = SAMPLES[0];
    const demoForm = {
      ...EMPTY_FORM, title: "퀵소트 첫 분할", course: "자료구조",
      problem: sample.input.problem, answer: sample.answer ?? "", confusing: sample.input.commonMistakes,
    };
    setForm(demoForm);
    setUploadedFile(null);
    void runWorkflow(professorMessage(demoForm), null, demoForm, true);
  };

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
      if (res.status === 413) throw new Error("배포 환경에서는 파일 합계 4MB까지 올릴 수 있습니다. 더 작은 파일로 나눠 올려 주세요.");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `파일 읽기 실패 (${res.status})`);
      const mats = (data.materials ?? []) as Material[];
      const skipped = (data.skipped ?? []) as string[];
      if (!mats.length) {
        throw new Error(
          skipped.length
            ? `파일을 읽지 못했습니다: ${skipped.join(", ")}`
            : "파일에서 글자를 찾지 못했어요. 스캔본이면 글자가 있는 PDF·TXT·MD로 올려 주세요.",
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
      setError(e instanceof Error ? e.message : "파일을 읽지 못했어요.");
    } finally {
      setBusy("");
    }
  }

  // 2. 보관함 조작
  const handleCreateNew = () => {
    setActiveId(null);
    setChat([]);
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

  const handleBackup = () => {
    const blob = new Blob([buildBackup(projects)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `snowtutor-백업-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setToast(`튜터 ${projects.length}개를 백업 파일로 저장했어요.`);
  };

  const handleImportBackup = async (file: File) => {
    const list = parseBackup(await file.text());
    if (!list || list.length === 0) {
      setError("백업 파일을 읽지 못했어요. SNOWTUTOR에서 저장한 .json 파일인지 확인해 주세요.");
      return;
    }
    setError("");
    setProjects((prev) => mergeProjects(prev, list));
    setToast(`백업에서 튜터 ${list.length}개를 불러왔어요.`);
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
    setReviseNote("보관함에서 튜터를 복제했어요.");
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
    setActiveId(restored.id);
    setChat([]);
    setProjects((prev) => upsertProject(prev, restored));
    setForm(restored.form);
    const snap = target.history.find((h) => h.id === snapshotId);
    setReviseNote(snap ? `${snap.version} 버전으로 되돌렸어요.` : "선택한 버전으로 되돌렸어요.");
  };

  const handleSaveCriteria = (criteria: TeacherCriterion[]) => {
    if (!active || busy) return;
    const updated = pushVersionSnapshot(active, { ...active.built, criteria }, "교수자 채점 기준 수정");
    setProjects((prev) => upsertProject(prev, updated));
    markDone("plan", true, active.id);
    setReviseNote("채점 기준을 새 버전에 반영했습니다. 학생용 지침과 대화는 그대로 유지됩니다.");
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
      setChat([]);
      setProjects((prev) => upsertProject(prev, updated));
      markDone("plan", true, active.id);
      setReviseNote("수정한 선수 개념 단계가 시스템 프롬프트와 새 버전에 반영됐어요.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "단계 저장에 실패했어요.");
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
        const wfRes = await post<WfRes>("/api/workflow", { message: feedback, session: target.session, demo: target.built.mock });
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
      setChat([]);
      markDone("plan", true, active.id);
      setReviseNote(`수정 요청을 반영해 새 버전으로 저장했습니다: "${reqText.trim()}"`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "수정 반영에 실패했어요.");
    } finally {
      setBusy("");
    }
  };

  // 5. 학생 체험 대화 전송
  const handleSendMessage = async (text: string) => {
    if (!text.trim() || !active) return;
    if (checkGuardrail(text).length) {
      setError("개인정보를 지운 후 다시 입력해 주세요.");
      return;
    }
    setBusy("튜터가 답하는 중");
    setError("");
    const nextChat: TunedMsg[] = [...chat, { role: "user", content: text.trim() }];
    setChat(nextChat);
    try {
      const apiMsgs: Msg[] = nextChat.map(({ role, content }) => ({ role, content }));
      const { answer } = await post<{ answer: string }>("/api/llm", {
        step: "tutor",
        payload: { systemPrompt: active.built.systemPrompt, messages: apiMsgs, materials: active.form.materials ?? [], referenceSolution: "",
          mockPlan: active.built.mock ? active.built.plans[0] : undefined },
      });
      setChat([...nextChat, { role: "assistant", content: answer }]);
      markDone("try", true, active.id);
    } catch (e) {
      setChat(chat);
      setError(e instanceof Error ? e.message : "오류가 났어요.");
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
        payload: { systemPrompt: updated.built.systemPrompt, messages: messagesForRetry, materials: updated.form.materials ?? [], referenceSolution: "",
          mockPlan: updated.built.mock ? updated.built.plans[0] : undefined },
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
      setError(e instanceof Error ? e.message : "답변 튜닝에 실패했어요.");
    } finally {
      setBusy("");
    }
  };

  // 7. 수업 뒤 보고서에서 막힌 개념으로 5분 보강 미니 튜터 즉시 생성
  const handleCreateFollowupTutor = async (targets: StepStat[]) => {
    if (!active || !targets.length || busy) return;
    const focusConcepts = targets.map((t) => t.concept).join(", ");
    // 개별 학생이 입력한 원문은 새 프로젝트나 모델로 넘기지 않는다.
    const summary = targets.map((t) => `${t.concept} 응답 ${t.attempted}명 중 ${t.helped + t.failed}명 지원 필요`).join(", ");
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
        summary,
        active.form.confusing.trim(),
      ]
        .filter(Boolean)
        .join(" / "),
      revealAfter: active.form.revealAfter,
    };
    setForm(followupForm);
    await runWorkflow(professorMessage(followupForm), null, followupForm, active.built.mock);
  };

  const handleStudioVerified = (chatbotId: string, report: StudioVerifyReport) => {
    if (!active) return;
    const nextBuilt: Built = { ...active.built, studioChatbotId: chatbotId, studioVerify: report };
    const updated: V6TutorProject = { ...active, built: nextBuilt, updatedAt: new Date().toISOString() };
    setProjects((prev) => upsertProject(prev, updated));
    markDone("publish", true, active.id);
  };

  const quickProfessorPdf = () => {
    if (!exportPayload) return;
    markDone("publish");
    const ok = openPrintHtml(buildProfessorDesignHtml(exportPayload, DEFAULT_V6_EXPORT_SECTIONS));
    if (!ok) setExportOpen(true);
  };

  const quickStudentPdf = () => {
    if (!exportPayload) return;
    markDone("publish");
    const ok = openPrintHtml(buildStudentGuideHtml(exportPayload));
    if (!ok) setExportOpen(true);
  };

  const plan = active?.built.plans[0];
  const lastReply = chat.at(-1);
  const previewRecord = lastReply?.role === "assistant"
    ? lastReply.content.match(/^\|[^\n]*단계[^\n]*판정[^\n]*\|(?:\r?\n\|[^\n]+\|)+/m)?.[0]
    : undefined;
  const check = active?.built.checks.find((c) => c.no === plan?.no);
  const notice = active?.built.notice?.trim() || V6_NOTICE;
  const hasBuiltTutor = Boolean(active && plan);

  type StepKey = "input" | ResultTab;
  const currentStep: StepKey = view === "result" ? resultTab : "input";

  const goStep = (key: StepKey) => {
    if (key === "input") {
      if (active) setForm(active.form);
      setView("input");
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (!hasBuiltTutor) return;
    setResultTab(key);
    setView("result");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const railSteps: { key: StepKey; label: string; short: string; meta: string; optional?: boolean }[] = [
    { key: "input", label: "과제 입력", short: "입력", meta: hasBuiltTutor ? "수정 가능" : "문항과 범위" },
    { key: "plan", label: "개념·기준 검토", short: "검토", meta: plan ? `학생 질문 ${plan.steps.length}개` : "질문과 기준" },
    { key: "try", label: "학생 미리보기", short: "체험", meta: chat.length ? `대화 ${Math.ceil(chat.length / 2)}회` : "선택 · 미리 체험", optional: true },
    { key: "publish", label: "배포 준비", short: "배포", meta: "Studio · PDF" },
    { key: "report", label: "수업 후 피드백", short: "피드백", meta: "학급 분석·보강" },
  ];
  const currentIndex = railSteps.findIndex((s) => s.key === currentStep);
  const doneMap = activeId ? (completedByProject[activeId] ?? {}) : {};
  const isStepDone = (key: StepKey) => {
    if (key === "input") return hasBuiltTutor;
    if (key === "try") return chat.length > 0 || !!doneMap.try;
    return !!doneMap[key];
  };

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
        onBackup={handleBackup}
        onImportBackup={handleImportBackup}
      />

      <main className="main-stage">
        <div className="stage-inner">
          <header className="ws-head">
            <div className="ws-head-title">
              {view === "result" && active ? (
                <>
                  <span className="ws-course">{active.courseName}</span>
                  <h1>{active.title}</h1>
                  <span className="ws-ver">{activeVersion}</span>
                  {active.built.mock && <span className="ws-mock">모의 응답</span>}
                </>
              ) : (
                <>
                  <h1>{active ? `${active.title} · 입력 수정` : "새 과제 튜터 만들기"}</h1>
                </>
              )}
            </div>
            <div className="row gap">
              {view === "input" && !guideOpen && (
                <button type="button" className="ghost ico-btn" onClick={() => setGuideOpen(true)}>
                  <CircleHelp size={15} strokeWidth={1.85} />
                  <span>사용 방법</span>
                </button>
              )}
              {view === "input" && hasBuiltTutor && (
                <button type="button" className="ghost ico-btn" onClick={() => goStep(resultTab)}>
                  <ArrowLeft size={15} strokeWidth={1.85} />
                  <span>작업 중이던 튜터로</span>
                </button>
              )}
              {view === "result" && exportPayload && (
                <button type="button" className="primary ico-btn" onClick={() => setExportOpen(true)}>
                  <FileDown size={15} strokeWidth={1.85} />
                  <span>PDF 저장 · 내보내기</span>
                </button>
              )}
            </div>
          </header>

          <div className="stage-position">
            <span>교수자 · 제작 {currentIndex + 1}/{railSteps.length}</span>
            <strong>{railSteps[currentIndex].label}</strong>
            {currentStep === "plan" && <span>학생 질문 {plan?.steps.length}개</span>}
          </div>
          <nav className="step-rail" aria-label="튜터 제작 5단계">
            {railSteps.map((s, idx) => {
              const isOn = currentStep === s.key;
              const isDisabled = !!busy || (s.key !== "input" && !hasBuiltTutor);
              // 번호는 항상 숫자로 두고, 실제 활동이 있었던 단계만 번호 옆 작은 점으로 은은하게 표시합니다.
              const isDone = !isDisabled && !isOn && s.key !== "input" && isStepDone(s.key);
              return (
                <Fragment key={s.key}>
                  {idx > 0 && (
                    <span className="step-rail-sep" aria-hidden="true">
                      <ChevronRight size={14} strokeWidth={1.85} />
                    </span>
                  )}
                  <button
                    type="button"
                    className={`step-btn${isOn ? " on" : !isDisabled ? " ready" : ""}${isDone ? " done" : ""}`}
                    disabled={isDisabled}
                    aria-label={`${idx + 1}. ${s.label}${s.optional ? " (선택)" : ""}${isDone ? " (활동 있음)" : ""}`}
                    aria-current={isOn ? "step" : undefined}
                    onClick={() => goStep(s.key)}
                  >
                    <span className="step-ico">
                      {idx + 1}
                      {isDone && <span className="step-dot" aria-hidden="true" />}
                    </span>
                    <span className="step-txt">
                      <strong className="long-label">{s.label}</strong>
                      <strong className="short-label">{s.short}</strong>
                      <small>{s.meta}</small>
                    </span>
                    {s.optional && <span className="step-opt">선택</span>}
                  </button>
                </Fragment>
              );
            })}
          </nav>

          {storageError && <p className="error" role="alert">브라우저 보관함에 저장하지 못했습니다. 새로고침하기 전에 교수자 설계서를 내려받으세요.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {toast && (
            <p className="toast" role="status">
              <span>{toast}</span>
              <button type="button" className="link" onClick={() => setToast("")}>닫기</button>
            </p>
          )}

          {view === "input" && guideOpen && (
            <section className="guide" aria-label="사용 방법">
              <div className="guide-head">
                <h2>처음이신가요? 세 단계면 돼요</h2>
                <button type="button" className="link ico-btn" onClick={closeGuide} aria-label="사용 방법 닫기">
                  <X size={15} strokeWidth={1.85} />
                  <span>닫기</span>
                </button>
              </div>
              <ol className="guide-steps">
                <li>
                  <span className="guide-no">1</span>
                  <div>
                    <b>과제를 넣어요</b>
                    <p>문항을 붙여넣거나 파일을 올려요.</p>
                  </div>
                </li>
                <li>
                  <span className="guide-no">2</span>
                  <div>
                    <b>튜터가 만들어져요</b>
                    <p>풀이를 검산하고 개념 단계를 만들어요. 1~2분 걸려요.</p>
                  </div>
                </li>
                <li>
                  <span className="guide-no">3</span>
                  <div>
                    <b>써 보고 학생에게 보내요</b>
                    <p>학생처럼 써 본 뒤 SNOWCHAT에 올려요.</p>
                  </div>
                </li>
              </ol>
            </section>
          )}

          {view === "input" && (
            <section className="card">
              <div className="demo-intro">
                <div>
                  <p className="who">가상 수업 · 퀵소트 첫 분할</p>
                  <h2>학생들이 AI로 과제를 끝냈을 때, 다음 수업에서 무엇을 다시 설명해야 할까요?</h2>
                  <p className="hint">학생 한 명의 풀이부터 가상 학급 20명의 피드백까지 체험하세요. API 크레딧을 쓰지 않습니다.</p>
                </div>
                <button className="primary ico-btn" type="button" disabled={!!busy} onClick={startDemo}>
                  퀵소트 모의 수업 시작 <ArrowRight size={16} />
                </button>
              </div>
              <div className="row between" style={{ gap: 10 }}>
                <div>
                  <p className="who">내 과제</p>
                  <h2>어떤 과제로 튜터를 만들까요?</h2>
                </div>
                <div className="row gap">
                  <span className="hint">예시 불러오기</span>
                  {SAMPLES.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      className="chip"
                      onClick={() => loadSample(s)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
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
                <div className="ico-inline">
                  <Upload size={17} strokeWidth={1.85} style={{ color: "var(--brand)", flexShrink: 0 }} />
                  <div>
                    <b>과제 안내 파일로 자동 채우기</b>
                    <p className="hint" style={{ margin: "2px 0 0" }}>
                      PDF · TXT · MD를 올리면 과제명과 문항이 채워져요.
                    </p>
                  </div>
                </div>
                <label className="chip strong ico-btn" style={{ cursor: "pointer", margin: 0 }}>
                  <Upload size={14} strokeWidth={1.85} />
                  <span>{busy === "파일에서 문항을 읽는 중" ? "읽는 중…" : "파일 고르기"}</span>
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
                  <span className="ico-inline">
                    <FileCheck2 size={15} strokeWidth={1.85} />
                    <span>
                      불러온 파일: <b>{uploadedFile.name}</b> ({uploadedFile.pages}쪽 · {uploadedFile.chars.toLocaleString()}자)
                      {uploadedFile.answerRemoved && " · 정답 줄은 문항에서 분리했어요."}
                    </span>
                  </span>
                  <button type="button" className="link ico-btn" onClick={() => setUploadedFile(null)} aria-label="업로드 알림 닫기">
                    <X size={14} strokeWidth={1.85} />
                  </button>
                </div>
              )}

              <div className="form-grid-2 mt">
                <label>
                  과제명
                  <input className="text" value={form.title} onChange={set("title")} placeholder="예: 정렬 알고리즘 과제" />
                </label>
                <label>
                  과목명 <span className="hint">선택</span>
                  <input className="text" value={form.course} onChange={set("course")} placeholder="예: 알고리즘" />
                </label>
              </div>

              <label className="mt">
                과제 문항 <span className="hint">학생에게 공지한 문항 그대로</span>
                <textarea rows={4} value={form.problem} onChange={set("problem")} />
              </label>

              <label className="mt">
                정답 <span className="hint">선택 · 알면 입력 (검산 결과와 맞춰 봐요)</span>
                <input className="text" value={form.answer} onChange={set("answer")} placeholder="예: [3, 1, 4, 5, 8]" />
              </label>

              <div className="context-box">
                <div className="context-box-head">
                  <strong className="ico-inline">
                    <SlidersHorizontal size={14} strokeWidth={1.85} />
                    <span>수업 맥락 · 강의자료 (선택)</span>
                  </strong>
                  <span className="hint">넣으면 수업 용어와 쪽수를 근거로 설계해요.</span>
                </div>
                <MaterialUploadBox
                  materials={form.materials ?? []}
                  onChange={(materials) => setForm({ ...form, materials })}
                  sampleHint={`${form.title} ${form.problem}`}
                  disabled={!!busy}
                />
                <label className="mt">
                  수업에서 다룬 내용 <span className="hint">선택</span>
                  <textarea rows={2} value={form.scope} onChange={set("scope")} placeholder="예: 3주차 분할 정복, 4주차 퀵소트(로무토 분할)까지 배움. 시간 복잡도는 아직 안 배움" />
                </label>
                <details style={{ marginTop: 10 }}>
                  <summary>지도 세부 옵션 (헷갈리는 점 · 정답 공개)</summary>
                  <label className="mt">
                    학생들이 자주 헷갈리는 점 <span className="hint">튜터가 이 부분을 꼭 짚어요</span>
                    <input className="text" value={form.confusing} onChange={set("confusing")} placeholder="예: 첫 원소를 피벗으로 잡음" />
                  </label>
                  <label className="check mt">
                    <input type="checkbox" checked={form.revealAfter} onChange={(e) => setForm({ ...form, revealAfter: e.target.checked })} />
                    학생이 모든 개념과 과제를 마치면 정답을 확인해 줘도 됩니다
                  </label>
                </details>
              </div>

              {guard.length > 0 && (
                <p className="error">입력에 {guard.join(", ")}이(가) 포함된 것 같아요. 학생 정보는 지우고 진행해 주세요.</p>
              )}

            </section>
          )}

          {view === "input" && (
            <div className="step-footer">
              <span className="step-footer-hint">
                {!form.title.trim() || !form.problem.trim()
                  ? "과제명과 문항을 입력하면 시작할 수 있어요."
                  : "누르면 튜터가 풀이를 검산하고 개념 단계를 만들어요. 1~2분 걸려요."}
              </span>
              <button
                type="button"
                className="primary big ico-btn"
                disabled={!form.title.trim() || !form.problem.trim() || guard.length > 0 || !!busy}
                onClick={() => runWorkflow(professorMessage(form), null)}
              >
                <span>선수 개념 설계하기</span>
                <ArrowRight size={16} strokeWidth={2} />
              </button>
            </div>
          )}

          {view === "progress" && (
            <section className="card">
              <p className="who">자동 생성 진행 중</p>
              <h2>풀이 검산과 선수 개념을 설계하고 있어요</h2>
              <ol className="plist">
                {[
                  ["과제 풀기", 0],
                  ["처음부터 다시 계산해 이중 검산하기", 25],
                  ["강의자료·수업 범위 기반 선수 개념 찾기", 45],
                  ["자동 품질 검증 및 튜터 지침 조립", 80],
                ].map(([l, t], i, arr) => {
                  const next = (arr[i + 1]?.[1] as number) ?? Infinity;
                  const st = elapsed >= next ? "done" : elapsed >= (t as number) ? "run" : "wait";
                  return (
                    <li key={l as string} className={st}>
                      <i>
                        {st === "done" ? (
                          <CheckCircle2 size={16} strokeWidth={2} />
                        ) : st === "run" ? (
                          <Loader2 size={16} strokeWidth={2} className="spin" />
                        ) : (
                          i + 1
                        )}
                      </i>
                      <b>{l}</b>
                    </li>
                  );
                })}
              </ol>
              <p className="hint mt">보통 1~2분 걸립니다 · {elapsed}초 경과</p>
            </section>
          )}

          {view === "confirm" && (
            <section className="card">
              <p className="who ico-inline">
                <AlertTriangle size={14} strokeWidth={2} />
                <span>교수자 확인 필요</span>
              </p>
              <h2>정답을 한 번 확인해 주세요</h2>
              <pre className="mt">{confirmText}</pre>
              <label className="mt">
                답변
                <textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="예: 맞아요 / 정답은 5/6이에요" />
              </label>
              <div className="row gap mt">
                <button type="button" className="primary ico-btn" disabled={!reply.trim() || !!busy} onClick={() => runWorkflow(reply, pendingSession, undefined, pendingDemo)}>
                  <Send size={14} strokeWidth={1.85} />
                  <span>보내기</span>
                </button>
                <button type="button" className="ghost ico-btn" onClick={() => setView("input")}>
                  <ArrowLeft size={14} strokeWidth={1.85} />
                  <span>과제 내용 고치기</span>
                </button>
              </div>
            </section>
          )}

          {view === "result" && active && plan && (
            <>
              {resultTab === "plan" && (
                <>
                  <ConceptPlanCard
                    key={active.id + activeVersion}
                    title={active.title}
                    version={activeVersion}
                    built={active.built}
                    plan={plan}
                    check={check}
                    scope={active.form.scope}
                    busy={busy}
                    reviseNote={reviseNote}
                    onSaveSteps={handleSaveSteps}
                    onSaveCriteria={handleSaveCriteria}
                    onReviseByRequest={handleReviseByRequest}
                    onGoTry={() => goTab("try")}
                    onGoPublish={() => goTab("publish")}
                    onEditInput={() => goStep("input")}
                    onOpenExport={() => setExportOpen(true)}
                  />
                  <div className="step-footer">
                    <button type="button" className="ghost ico-btn" onClick={() => goStep("input")}>
                      <ArrowLeft size={15} strokeWidth={1.85} />
                      <span>이전: 과제 입력 고치기</span>
                    </button>
                    <button
                      type="button"
                      className="primary ico-btn"
                      onClick={() => {
                        markDone("plan");
                        goTab("try");
                      }}
                    >
                      <span>다음: 학생 미리보기</span>
                      <ArrowRight size={15} strokeWidth={1.85} />
                    </button>
                  </div>
                </>
              )}

              {resultTab === "try" && (
                <>
                  <StudentTutorTuning
                    key={active.id}
                    problem={splitAnswerLines(active.form.problem).problem}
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
                  <div className="step-footer">
                    <button type="button" className="ghost ico-btn" onClick={() => goTab("plan")}>
                      <ArrowLeft size={15} strokeWidth={1.85} />
                      <span>개념·기준 검토</span>
                    </button>
                    <button type="button" className="primary ico-btn" onClick={() => goTab("publish")}>
                      <span>다음: SNOWCHAT 배포 준비</span>
                      <ArrowRight size={15} strokeWidth={1.85} />
                    </button>
                  </div>
                </>
              )}

              {resultTab === "publish" && (
                <>
                  <section className="card" id="publish">
                    <p className="who">교수자 · 배포 준비</p>
                    <h2>SNOWCHAT에 올리고 PDF로 저장하기</h2>
                    <p className="hint">
                      아래 버튼으로 새 챗봇 화면을 연 뒤 가운데 <b>+ 직접 만들기</b>를 누르고, 1·2번을 각 탭에 붙여 넣어 저장하세요.
                    </p>
                    <div className="row gap mt-sm" style={{ alignItems: "center" }}>
                      <a
                        href="https://sookmyung.factchat.bot/dashboard/studio/create"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="chip strong ico-btn studio-link"
                        onClick={() => markDone("publish")}
                      >
                        <ExternalLink size={14} strokeWidth={1.9} />
                        <span>SNOWCHAT 새 챗봇 만들기 열기 (새 탭)</span>
                      </a>
                      <span className="hint">순서: + 직접 만들기 → 동작 탭(1번) · 프로필 탭(2번) 저장 → 공유 탭 링크 복사</span>
                    </div>
                    <div className="mt">
                      <StudioVisualGuide />
                    </div>
                    <div className="field mt">
                      <div className="publish-head">
                        <span className="num-pill">1</span>
                        <b>시스템 프롬프트 → SNOWCHAT [동작] 탭의 프롬프트 칸</b>
                      </div>
                      <p className="hint" style={{ color: "#9A3412" }}>
                        주의: [프로필] 탭의 소개/설명 칸에 넣으면 학생이 &lsquo;더보기&rsquo;로 정답과 단계표를 볼 수 있어요. 반드시 <b>[동작] 탭</b>에만 붙여 넣으세요.
                      </p>
                      <div className="row between copyrow mt-sm">
                        <pre className="clip">{active.built.systemPrompt}</pre>
                        <Copy text={active.built.systemPrompt} label="프롬프트 복사" onCopied={() => markDone("publish")} />
                      </div>
                    </div>
                    <div className="field mt">
                      <div className="publish-head">
                        <span className="num-pill">2</span>
                        <b>추천 질문 → SNOWCHAT [프로필] 탭에 하나씩 추가</b>
                      </div>
                      <p className="hint">한꺼번에 붙여 넣으면 한 버튼으로 합쳐져요. 아래 질문을 <b>하나씩 복사</b>해서 각각 추가하세요.</p>
                      <div className="sugg-copy-list mt-sm">
                        {active.built.suggested.map((q, idx) => (
                          <div key={`${idx}-${q}`} className="row between copyrow" style={{ alignItems: "center" }}>
                            <span className="sugg-copy-text">{q}</span>
                            <Copy text={q} label="복사" onCopied={() => markDone("publish")} />
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="field mt">
                      <div className="publish-head">
                        <span className="num-pill">3</span>
                        <b>학생에게 공유</b>
                      </div>
                      <p className="hint">챗봇의 공개 링크와 아래 안내 문안을 과제 공지에 붙이세요.</p>
                      <pre>{notice}</pre>
                      <div className="row end"><Copy text={notice} label="학생 안내 문안 복사" onCopied={() => markDone("publish")} /></div>
                    </div>
                    <div className="field mt">
                      <div className="publish-head">
                        <span className="num-pill">4</span>
                        <b>실제 SNOWCHAT 챗봇 자동 검증 · 스토어 게시 준비</b>
                      </div>
                      <StudioVerifyPanel
                        key={active.id}
                        plan={plan}
                        initialChatbotId={active.built.studioChatbotId}
                        initialReport={active.built.studioVerify ?? null}
                        onVerified={handleStudioVerified}
                        disabled={!!busy}
                      />
                    </div>
                    <div className="field pdf-callout mt">
                      <div className="publish-head">
                        <span className="num-pill">5</span>
                        <b>PDF로 저장 · 문서 내려받기</b>
                      </div>
                      <p className="hint">교수자용 설계서와 학생용 가이드를 A4 PDF로 저장해요.</p>
                      <div className="row gap mt-sm">
                        <button
                          type="button"
                          className="primary ico-btn"
                          onClick={() => {
                            markDone("publish");
                            setExportOpen(true);
                          }}
                        >
                          <FileDown size={15} strokeWidth={1.85} />
                          <span>PDF 미리보고 저장</span>
                        </button>
                        <button type="button" className="ghost ico-btn" onClick={quickProfessorPdf}>
                          <Printer size={15} strokeWidth={1.85} />
                          <span>교수자 설계서 PDF</span>
                        </button>
                        <button type="button" className="ghost ico-btn" onClick={quickStudentPdf}>
                          <Printer size={15} strokeWidth={1.85} />
                          <span>학생 가이드 PDF</span>
                        </button>
                      </div>
                    </div>
                  </section>
                  <div className="step-footer">
                    <button type="button" className="ghost ico-btn" onClick={() => goTab("try")}>
                      <ArrowLeft size={15} strokeWidth={1.85} />
                      <span>이전: 학생 미리보기</span>
                    </button>
                    <button type="button" className="primary ico-btn" onClick={() => goTab("report")}>
                      <span>다음: 수업 후 피드백</span>
                      <ArrowRight size={15} strokeWidth={1.85} />
                    </button>
                  </div>
                </>
              )}

              <div hidden={resultTab !== "report"}>
                <ClassReport
                  key={active.id + JSON.stringify(plan.steps)}
                  previewRecord={previewRecord}
                  title={active.title}
                  courseName={active.courseName}
                  steps={plan.steps}
                  busy={busy}
                  onCreateFollowupTutor={handleCreateFollowupTutor}
                  onReportReady={(ready) => markDone("report", ready)}
                />
                <div className="step-footer">
                  <button type="button" className="ghost ico-btn" onClick={() => goTab("publish")}>
                    <ArrowLeft size={15} strokeWidth={1.85} />
                    <span>이전: SNOWCHAT에 올리기</span>
                  </button>
                  <button type="button" className="ghost ico-btn" onClick={() => goTab("plan")}>
                    <Layers size={15} strokeWidth={1.85} />
                    <span>개념·기준 검토로 돌아가기</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </main>

      {exportPayload && <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} data={exportPayload} />}
    </div>
  );
}
