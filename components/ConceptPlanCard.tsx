"use client";

import { useEffect, useState } from "react";
import type { Built, Check, Plan, PlanStep } from "@/lib/v6-types";

export type ConceptPlanCardProps = {
  title: string;
  version: string;
  built: Built;
  plan: Plan;
  check?: Check;
  scope?: string;
  busy: string;
  reviseNote: string;
  onSaveSteps: (nextSteps: PlanStep[]) => Promise<void>;
  onReviseByRequest: (request: string) => Promise<void>;
  onGoTry: () => void;
  onGoPublish: () => void;
  onEditInput: () => void;
  onOpenExport: () => void;
};

const QUICK_REVISE = [
  "첫 번째 선수 개념 질문을 더 쉽게 바꿔 줘",
  "모르면 내려가는 기초 질문을 더 친절하게 해 줘",
  "힌트가 답을 바로 알려 주지 않게 줄여 줘",
];

const cloneSteps = (steps: PlanStep[]) => steps.map((s) => ({ ...s, foundation: s.foundation ? { ...s.foundation } : undefined }));
const renumberSteps = (steps: PlanStep[]) => steps.map((s, i) => ({ ...s, id: i + 1 }));

export default function ConceptPlanCard({
  title,
  version,
  built,
  plan,
  check,
  scope,
  busy,
  reviseNote,
  onSaveSteps,
  onReviseByRequest,
  onGoTry,
  onGoPublish,
  onEditInput,
  onOpenExport,
}: ConceptPlanCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<PlanStep[]>(() => cloneSteps(plan.steps));
  const [reviseInput, setReviseInput] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!editing) setDraft(cloneSteps(plan.steps));
  }, [plan, editing]);

  const hasConcepts = plan.steps.some((s) => s.kind || s.concept);
  const concepts = hasConcepts ? plan.steps.filter((s) => s.kind !== "task") : plan.steps.slice(0, -1);
  const tasks = hasConcepts ? plan.steps.filter((s) => s.kind === "task") : plan.steps.slice(-1);

  const handleSave = async () => {
    const cleaned = renumberSteps(
      draft
        .filter((s) => s.question.trim())
        .map((s) => ({
          ...s,
          concept: s.concept?.trim() || undefined,
          question: s.question.trim(),
          expected: String(s.expected ?? "").trim(),
          common_mistakes: s.common_mistakes?.filter((m) => String(m.wrong ?? "").trim() !== String(s.expected ?? "").trim()),
          foundation: s.foundation?.question.trim()
            ? { ...s.foundation, question: s.foundation.question.trim(), expected: String(s.foundation.expected ?? "").trim() }
            : undefined,
        })),
    );
    if (!cleaned.length) return;
    // 튜터는 기대 답과 비교해 판정하므로, 비어 있으면 저장하지 않습니다.
    const missing = cleaned.filter((s) => !s.expected || (s.foundation && !s.foundation.expected));
    if (missing.length) {
      setSaveError(`${missing.map((s) => s.id).join(", ")}단계의 기대 답(또는 기초 질문의 답)을 적어 주세요.`);
      return;
    }
    setSaveError("");
    await onSaveSteps(cleaned);
    setEditing(false);
  };

  const addConceptStep = () => {
    const insertAt = Math.max(0, draft.findIndex((s) => s.kind === "task"));
    const newStep: PlanStep = {
      id: draft.length + 1,
      kind: "concept",
      concept: "새 선수 개념",
      goal: "선수 개념 확인",
      question: "",
      expected: "",
      foundation: { question: "" },
    };
    const next = [...draft];
    if (draft.some((s) => s.kind === "task")) next.splice(insertAt, 0, newStep);
    else next.push(newStep);
    setDraft(renumberSteps(next));
  };

  const submitRevise = async () => {
    if (!reviseInput.trim() || busy) return;
    const text = reviseInput.trim();
    setReviseInput("");
    await onReviseByRequest(text);
  };

  return (
    <section className="card" id="plan">
      <div className="row between">
        <div>
          <p className="who">교수님이 확인할 것 · {version}</p>
          <h2>이 과제를 풀려면 먼저 알아야 할 개념</h2>
        </div>
        <div className="row gap">
          {!editing ? (
            <>
              <button type="button" className="ghost" disabled={!!busy} onClick={() => { setDraft(cloneSteps(plan.steps)); setEditing(true); }}>
                단계 편집
              </button>
              <button type="button" className="primary" onClick={onOpenExport}>
                PDF 미리보기 · 저장
              </button>
            </>
          ) : (
            <>
              <button type="button" className="ghost" disabled={!!busy} onClick={() => setEditing(false)}>
                취소
              </button>
              <button type="button" className="primary" disabled={!!busy} onClick={handleSave}>
                {busy ? "저장 중…" : "저장 (새 버전)"}
              </button>
            </>
          )}
        </div>
      </div>

      <p className="hint mt-sm">
        {title} · 학생은 아래 개념을 위에서부터 하나씩 확인받은 뒤 과제를 풉니다. 모르는 개념이 나오면 더 쉬운 질문으로 내려갑니다.
        {built.mock && " (모의 응답)"}
      </p>

      {scope?.trim() && <p className="hint">반영한 수업 범위: {scope}</p>}
      {reviseNote && <p className="ok mt-sm">{reviseNote}</p>}
      {editing && saveError && <p className="error" role="alert">{saveError}</p>}

      {!editing ? (
        <ol className="ladder">
          {concepts.map((s, i) => (
            <li key={s.id}>
              <span className="n">{i + 1}</span>
              <div>
                <p className="c">{s.concept || s.goal || `${s.id}단계`}</p>
                <p className="q"><span>학생에게 이렇게 물어봅니다</span>{s.question}</p>
                {s.foundation?.question && <p className="h"><span>모르면 더 쉬운 질문으로</span>{s.foundation.question}</p>}
              </div>
            </li>
          ))}
          {tasks.map((s) => (
            <li key={s.id} className="task">
              <span className="n">★</span>
              <div>
                <p className="c">과제</p>
                <p className="q"><span>마지막으로 학생이 직접 풉니다</span>{s.question}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <div className="mt">
          <div className="row between">
            <span className="hint">개념명·질문·기대 답을 고치면 SNOWCHAT 시스템 프롬프트가 자동으로 다시 조립됩니다.</span>
            <button type="button" className="chip strong" onClick={addConceptStep}>
              + 선수 개념 추가
            </button>
          </div>
          <ol className="ladder">
            {draft.map((s, idx) => {
              const isTask = s.kind === "task";
              return (
                <li key={idx} className={isTask ? "task" : ""}>
                  <span className="n">{isTask ? "★" : idx + 1}</span>
                  <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 8 }}>
                    <div className="row between">
                      <input
                        className="text"
                        style={{ marginTop: 0, maxWidth: 260 }}
                        value={isTask ? "과제" : (s.concept ?? s.goal ?? "")}
                        disabled={isTask}
                        placeholder="선수 개념 이름"
                        onChange={(e) =>
                          setDraft((list) =>
                            list.map((x, j) => (j === idx ? { ...x, concept: e.target.value, goal: e.target.value } : x)),
                          )
                        }
                      />
                      {!isTask && (
                        <button
                          type="button"
                          className="ghost"
                          disabled={draft.length <= 1}
                          onClick={() => setDraft((list) => renumberSteps(list.filter((_, j) => j !== idx)))}
                        >
                          삭제
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      style={{ marginTop: 0 }}
                      value={s.question}
                      placeholder="학생에게 할 질문"
                      onChange={(e) =>
                        setDraft((list) => list.map((x, j) => (j === idx ? { ...x, question: e.target.value } : x)))
                      }
                    />
                    {isTask ? (
                      <span className="hint">기대 답: {s.expected} (검산한 정답이라 여기서는 바꾸지 않아요)</span>
                    ) : (
                      <input
                        className="text"
                        style={{ marginTop: 0 }}
                        value={s.expected ?? ""}
                        aria-label={`${idx + 1}단계 기대 답`}
                        placeholder="기대 답 (필수) — 튜터가 이 값과 비교해 판정합니다"
                        onChange={(e) =>
                          // 기대 답이 바뀌면 이전 답의 다른 표기(허용 답)는 더 이상 맞지 않습니다.
                          setDraft((list) => list.map((x, j) => (j === idx ? { ...x, expected: e.target.value, accept: [] } : x)))
                        }
                      />
                    )}
                    {!isTask && (
                      <input
                        className="text"
                        style={{ marginTop: 0 }}
                        value={s.foundation?.question ?? ""}
                        placeholder="모르면 내려갈 더 쉬운 기초 질문 (선택)"
                        onChange={(e) =>
                          setDraft((list) =>
                            list.map((x, j) =>
                              j === idx ? { ...x, foundation: { ...(x.foundation ?? {}), question: e.target.value } } : x,
                            ),
                          )
                        }
                      />
                    )}
                    {!isTask && s.foundation?.question?.trim() && (
                      <input
                        className="text"
                        style={{ marginTop: 0 }}
                        value={s.foundation.expected ?? ""}
                        aria-label={`${idx + 1}단계 기초 질문의 답`}
                        placeholder="기초 질문의 답 (필수)"
                        onChange={(e) =>
                          setDraft((list) =>
                            list.map((x, j) =>
                              j === idx && x.foundation ? { ...x, foundation: { ...x.foundation, expected: e.target.value, accept: [] } } : x,
                            ),
                          )
                        }
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {check && (
        <p className={check.status === "ok" ? "ok" : "status"}>
          정답 {check.final_answer} ·{" "}
          {check.status === "ok"
            ? check.given_answer
              ? "교수님 정답과 일치"
              : "튜터랩이 두 번 계산해 확인"
            : check.note}
        </p>
      )}

      {!editing && (
        <details>
          <summary>
            AI에게 수정 요청하기{" "}
            <span className="hint">
              {built.extraRules?.length ? `보완 규칙 ${built.extraRules.length}개 반영됨` : "원하는 수정 방향을 적어 새 버전 만들기"}
            </span>
          </summary>
          {built.extraRules && built.extraRules.length > 0 && (
            <ul className="qs" style={{ marginBottom: 10 }}>
              {built.extraRules.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
          <div className="row gap">
            {QUICK_REVISE.map((ex) => (
              <button key={ex} type="button" className="chip" onClick={() => setReviseInput(ex)}>
                {ex}
              </button>
            ))}
          </div>
          <div className="row gap mt-sm" style={{ alignItems: "flex-end" }}>
            <textarea
              rows={2}
              style={{ flex: 1, marginTop: 0 }}
              value={reviseInput}
              onChange={(e) => setReviseInput(e.target.value)}
              placeholder="예: 1단계 개념 질문을 더 쉽게 바꿔 줘"
            />
            <button type="button" className="primary" disabled={!!busy || !reviseInput.trim()} onClick={submitRevise}>
              {busy ? "반영 중…" : "수정 반영"}
            </button>
          </div>
        </details>
      )}

      <div className="row gap mt">
        <button type="button" className="primary" onClick={onGoTry}>학생 입장에서 써 보기 ↓</button>
        <button type="button" className="ghost" onClick={onGoPublish}>SNOWCHAT에 올리기 · PDF ↓</button>
        <button type="button" className="ghost" onClick={onEditInput}>← 과제 내용 고치기</button>
      </div>
    </section>
  );
}
