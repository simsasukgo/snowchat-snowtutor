"use client";

import { useEffect, useState } from "react";
import { AlertCircle, BookOpen, ChevronRight, CornerDownRight, CornerUpRight, FileDown, Flag, Pencil, Plus, Trash2, Wand2 } from "lucide-react";
import type { Built, Check, Plan, PlanStep, TeacherCriterion } from "@/lib/v6-types";
import { resolveCriteria, suggestCriterion } from "@/lib/criteria";
import { checkGuardrail } from "@/lib/guardrail";
import QualityGateBadge from "./QualityGateBadge";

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
  onSaveCriteria: (criteria: TeacherCriterion[]) => void;
  onReviseByRequest: (request: string) => Promise<void>;
  // 하단 단계 이동 버튼은 app/page.tsx의 통합 단계 전환 바로 옮겼습니다. 호출부 호환을 위해 선택 prop으로만 남깁니다.
  onGoTry?: () => void;
  onGoPublish?: () => void;
  onEditInput?: () => void;
  onOpenExport: () => void;
};

const QUICK_REVISE = [
  "첫 번째 선수 개념 질문을 더 쉽게 바꿔 줘",
  "모르면 내려가는 기초 질문을 더 친절하게 해 줘",
  "힌트가 답을 바로 알려 주지 않게 줄여 줘",
];

const cloneSteps = (steps: PlanStep[]) => steps.map((s) => ({ ...s, foundation: s.foundation ? { ...s.foundation } : undefined }));
const renumberSteps = (steps: PlanStep[]) => steps.map((s, i) => ({ ...s, id: i + 1 }));

// 편집 저장 시 근거 필드 정리: 적었으면 out_of_scope=false, 비웠으면 source=null. 그 밖의 값은 건드리지 않습니다.
function sourceFields(s: PlanStep): Pick<PlanStep, "source" | "out_of_scope"> {
  if (s.source === undefined) return {};
  const source = String(s.source ?? "").trim();
  return source ? { source, out_of_scope: false } : { source: null };
}

function SourceBadge({ step, isTask }: { step: PlanStep; isTask: boolean }) {
  const source = step.source?.trim();
  if (source) {
    return (
      <span className={`flow-badge is-source ${step.source_verified ? "is-verified" : ""}`} title={step.source_verified ? "쪽수 검증 통과" : "검증되지 않은 근거"}>
        <BookOpen size={12} strokeWidth={1.85} aria-hidden="true" />
        근거: {source}
      </span>
    );
  }
  if (!isTask && step.out_of_scope) return (
    <span className="flow-badge is-out">
      <AlertCircle size={12} strokeWidth={1.85} aria-hidden="true" />
      범위 외 선수 개념 · 사전 학습 필요
    </span>
  );
  return null;
}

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
  onSaveCriteria,
  onReviseByRequest,
  onOpenExport,
}: ConceptPlanCardProps) {
  const [editing, setEditing] = useState(false);
  const [criterionDraft, setCriterionDraft] = useState<TeacherCriterion[] | null>(null);
  const criteria = resolveCriteria(plan.steps, built.criteria);
  const criterionError = criterionDraft?.some((row) => !row.text.trim()) ? "비어 있는 기준을 입력해 주세요."
    : criterionDraft?.some((row) => checkGuardrail(row.text).length) ? "기준에서 개인정보를 지워 주세요." : "";
  const [draft, setDraft] = useState<PlanStep[]>(() => cloneSteps(plan.steps));
  const [reviseInput, setReviseInput] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    if (!editing) setDraft(cloneSteps(plan.steps));
  }, [plan, editing]);

  const hasConcepts = plan.steps.some((s) => s.kind || s.concept);
  const concepts = hasConcepts ? plan.steps.filter((s) => s.kind !== "task") : plan.steps.slice(0, -1);
  const tasks = hasConcepts ? plan.steps.filter((s) => s.kind === "task") : plan.steps.slice(-1);
  const branchCount = concepts.filter((s) => s.foundation?.question).length;
  const audit = built.sourceAudit;

  const handleSave = async () => {
    const cleaned = renumberSteps(
      draft
        .filter((s) => s.question.trim())
        .map((s) => ({
          ...s,
          // source / out_of_scope / source_verified는 ...s로 그대로 보존하고, 근거를 적었으면 범위 안으로 봅니다.
          ...sourceFields(s),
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
      <style>{FLOW_CSS}</style>
      <div className="row between">
        <div>
          <p className="who">교수님이 확인할 것 · {version}</p>
          <h2>이 과제를 풀려면 먼저 알아야 할 개념</h2>
        </div>
        <div className="row gap">
          {criterionDraft ? null : !editing ? (
            <>
              <button type="button" className="ghost icon-btn" disabled={!!busy} onClick={() => { setDraft(cloneSteps(plan.steps)); setEditing(true); }}>
                <Pencil size={14} strokeWidth={1.85} aria-hidden="true" />
                단계 편집
              </button>
              <button type="button" className="primary icon-btn" onClick={onOpenExport}>
                <FileDown size={14} strokeWidth={1.85} aria-hidden="true" />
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
      {built.qualityReport && <QualityGateBadge report={built.qualityReport} />}
      {reviseNote && <p className="ok mt-sm">{reviseNote}</p>}
      {editing && saveError && <p className="error" role="alert">{saveError}</p>}

      {!editing && (
        <section className="criteria-box" aria-label="교수자 채점 기준">
          <div className="row between gap">
            <h3>제출물에서 확인할 채점 기준</h3>
            {!criterionDraft && (
              <button type="button" className="ghost icon-btn" disabled={!!busy} onClick={() => setCriterionDraft(criteria)}>
                <Pencil size={14} aria-hidden="true" /> 기준 편집
              </button>
            )}
          </div>
          <p className="hint">개념별 목표에서 만든 제안입니다. 교수자 설계서에만 담기며 힌트 사용 횟수로 점수를 매기지 않습니다.</p>
          <ol>
            {(criterionDraft ?? criteria).map((row, index) => {
              const step = plan.steps[index];
              const label = step.kind === "task" ? "최종 과제" : step.concept || "개념";
              return (
                <li key={step.id}>
                  <strong>{index + 1}. {label}</strong>
                  {criterionDraft ? (
                    <textarea rows={2} maxLength={400} aria-label={`${index + 1}단계 채점 기준`} value={row.text}
                      onChange={(e) => setCriterionDraft(criterionDraft.map((c, i) => i === index ? { ...c, text: e.target.value } : c))} />
                  ) : (
                    <span>{row.text} {row.text !== suggestCriterion(step) && <small>직접 수정</small>}</span>
                  )}
                </li>
              );
            })}
          </ol>
          {criterionDraft && (
            <>
              {criterionError && <p className="error" role="alert">{criterionError}</p>}
              <div className="row between gap mt-sm">
                <button className="ghost" type="button" onClick={() => setCriterionDraft(resolveCriteria(plan.steps))}>추천 기준으로 초기화</button>
                <div className="row gap">
                  <button className="ghost" type="button" onClick={() => setCriterionDraft(null)}>취소</button>
                  <button type="button" className="primary" disabled={!!busy || !!criterionError} onClick={() => {
                    onSaveCriteria(criterionDraft.map((c) => ({ ...c, text: c.text.trim() })));
                    setCriterionDraft(null);
                  }}>기준 저장 · 새 버전</button>
                </div>
              </div>
              <p className="hint">저장한 뒤 화면을 이동해 주세요. 질문이나 기대 답을 바꾸면 해당 단계의 기준을 새로 제안합니다.</p>
            </>
          )}
        </section>
      )}

      {!editing ? (
        <div className="flow-wrap">
          <div className="flow-summary" aria-label="학습 흐름 요약">
            <span className="flow-pill">선수 개념 {concepts.length}개</span>
            <ChevronRight className="flow-arrow" size={13} strokeWidth={1.85} aria-hidden="true" />
            {branchCount > 0 && (
              <>
                <span className="flow-pill is-branch">막히면 기초 질문 분기 {branchCount}곳</span>
                <ChevronRight className="flow-arrow" size={13} strokeWidth={1.85} aria-hidden="true" />
              </>
            )}
            <span className="flow-pill is-task">
              <Flag size={12} strokeWidth={1.85} aria-hidden="true" />
              최종 과제
            </span>
            {audit?.checked && (
              <span className="flow-audit">
                <span className="flow-pill is-source">
                  슬라이드 근거 {audit.groundedCount}/{audit.totalConceptSteps}
                </span>
                {audit.outOfScopeCount > 0 && <span className="flow-pill is-out">범위 외 {audit.outOfScopeCount}</span>}
                {audit.strippedInvalid.length > 0 && (
                  <span
                    className="flow-pill is-stripped"
                    title={audit.strippedInvalid.map((x) => `${x.stepId}단계 “${x.rawSource}”: ${x.reason}`).join("\n")}
                  >
                    허위 출처 차단 {audit.strippedInvalid.length}건
                  </span>
                )}
              </span>
            )}
          </div>

          <ol className="flow-ladder">
            {concepts.map((s, i) => {
              const hasBranch = !!s.foundation?.question;
              return (
                <li key={s.id} className="flow-step">
                  <div className="flow-rail" aria-hidden="true">
                    <span className="flow-num">{i + 1}</span>
                  </div>
                  <div className="flow-body">
                    <div className="flow-head">
                      <p className="flow-title">{s.concept || s.goal || `${s.id}단계`}</p>
                      <span className="flow-badge">선수 개념 {i + 1}</span>
                      {hasBranch && <span className="flow-badge is-branch">기초 분기 대비</span>}
                      <SourceBadge step={s} isTask={false} />
                    </div>
                    <p className="flow-label">학생에게 먼저 묻는 질문</p>
                    <p className="flow-question">{s.question}</p>
                    {hasBranch && (
                      <div className="foundation-branch">
                        <span className="foundation-tag">
                          <CornerDownRight size={13} strokeWidth={1.85} aria-hidden="true" />
                          막히면 더 쉬운 기초 질문으로
                        </span>
                        <p className="foundation-question">{s.foundation!.question}</p>
                        <span className="foundation-return">
                          <CornerUpRight size={13} strokeWidth={1.85} aria-hidden="true" />
                          답하면 본 개념으로 복귀
                        </span>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
            {tasks.map((s) => (
              <li key={s.id} className="flow-step is-task">
                <div className="flow-rail" aria-hidden="true">
                  <span className="flow-num">
                    <Flag size={13} strokeWidth={1.85} />
                  </span>
                </div>
                <div className="flow-body">
                  <div className="flow-head">
                    <p className="flow-title">최종 과제</p>
                    <span className="flow-badge is-task">앞선 개념을 확인한 뒤 학생이 직접 해결</span>
                    <SourceBadge step={s} isTask />
                  </div>
                  <p className="flow-question">{s.question}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="mt">
          <div className="row between">
            <span className="hint">개념명·질문·기대 답을 고치면 SNOWCHAT 시스템 프롬프트가 자동으로 다시 조립됩니다.</span>
            <button type="button" className="chip strong icon-btn" onClick={addConceptStep}>
              <Plus size={14} strokeWidth={1.85} aria-hidden="true" />
              선수 개념 추가
            </button>
          </div>
          <ol className="ladder">
            {draft.map((s, idx) => {
              const isTask = s.kind === "task";
              return (
                <li key={idx} className={isTask ? "task" : ""}>
                  <span className="n">{isTask ? <Flag size={13} strokeWidth={1.85} aria-label="최종 과제" /> : idx + 1}</span>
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
                          className="ghost icon-btn"
                          disabled={draft.length <= 1}
                          onClick={() => setDraft((list) => renumberSteps(list.filter((_, j) => j !== idx)))}
                        >
                          <Trash2 size={13} strokeWidth={1.85} aria-hidden="true" />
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
                    {!isTask && (
                      <input
                        className="text"
                        style={{ marginTop: 0 }}
                        value={s.source ?? ""}
                        aria-label={`${idx + 1}단계 강의자료 근거`}
                        placeholder="강의자료 근거 (선택, 예: 4주차_정렬 p.12)"
                        onChange={(e) =>
                          // 교수자가 직접 적은 근거는 코드 검증을 거치지 않았으므로 검증 표시를 내립니다.
                          setDraft((list) => list.map((x, j) => (j === idx ? { ...x, source: e.target.value, source_verified: false } : x)))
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

      {!editing && !criterionDraft && (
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
            <button type="button" className="primary icon-btn" disabled={!!busy || !reviseInput.trim()} onClick={submitRevise}>
              <Wand2 size={14} strokeWidth={1.85} aria-hidden="true" />
              {busy ? "반영 중…" : "수정 반영"}
            </button>
          </div>
        </details>
      )}
    </section>
  );
}

// 플로우 스타일(보기 모드)과 아이콘 버튼 정렬. 기존 .ladder(편집 모드)와 겹치지 않게 flow-/foundation- 접두사만 쓴다.
const FLOW_CSS = `
.criteria-box { margin: 18px 0; border: 1px solid var(--line); border-radius: 12px; padding: 16px; }
.criteria-box h3 { margin: 0; font-size: 16px; }
.criteria-box .hint { margin: 6px 0 0; }
.criteria-box ol { list-style: none; padding: 0; margin: 14px 0 0; }
.criteria-box li { display: grid; grid-template-columns: minmax(110px, 20%) minmax(0, 1fr); gap: 12px; padding: 10px 2px; font-size: 14px; align-items: baseline; border-top: 1px solid #e9edf5; }
.criteria-box li strong { color: var(--brand); }
.criteria-box li span { white-space: pre-wrap; }
.criteria-box small { font-weight: 600; color: var(--pass); }
.criteria-box textarea { margin: 0; }
@media(max-width: 620px) { .criteria-box li { grid-template-columns: minmax(0,1fr); gap: 4px; } }
.flow-wrap { margin-top: 14px; }
.flow-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px 12px; border: 1px solid var(--line, #dfe4ee); border-radius: 10px; background: var(--bg, #f5f7fb); font-size: .82rem; }
.icon-btn { display: inline-flex; align-items: center; gap: 5px; }
.flow-pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 10px; border-radius: 999px; background: #fff; border: 1px solid var(--line, #dfe4ee); color: var(--ink, #14213d); font-weight: 600; white-space: nowrap; }
.flow-pill.is-branch { background: var(--skip-soft, #fff4d6); border-color: #f0d79a; color: var(--skip, #8a6100); }
.flow-pill.is-task { background: var(--brand-soft, #e8eefc); border-color: #b9c8ef; color: var(--brand, #12389a); }
.flow-arrow { flex: none; color: var(--muted, #5b6577); }
.flow-ladder { list-style: none; margin: 14px 0 0; padding: 0; }
.flow-step { position: relative; display: grid; grid-template-columns: 36px 1fr; gap: 12px; padding-bottom: 16px; }
.flow-step:last-child { padding-bottom: 0; }
.flow-rail { position: relative; display: flex; justify-content: center; }
.flow-step:not(:last-child) .flow-rail::after { content: ""; position: absolute; top: 34px; bottom: -16px; left: 50%; width: 2px; transform: translateX(-50%); background: linear-gradient(var(--brand-soft, #e8eefc), var(--line, #dfe4ee)); }
.flow-num { position: relative; z-index: 1; width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: #fff; border: 2px solid var(--brand, #12389a); color: var(--brand, #12389a); font-weight: 800; font-size: .9rem; }
.flow-body { min-width: 0; padding: 10px 14px 12px; border: 1px solid var(--line, #dfe4ee); border-radius: 12px; background: var(--card, #fff); }
.flow-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 6px; }
.flow-title { margin: 0 6px 0 0; font-weight: 700; font-size: .98rem; color: var(--ink, #14213d); }
.flow-badge { display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px; border-radius: 6px; font-size: .72rem; font-weight: 700; background: var(--brand-soft, #e8eefc); color: var(--brand, #12389a); }
.flow-badge.is-branch { background: var(--skip-soft, #fff4d6); color: var(--skip, #8a6100); }
.flow-badge.is-task { background: #fff; border: 1px solid #b9c8ef; }
.flow-label { margin: 0; font-size: .74rem; color: var(--muted, #5b6577); font-weight: 600; }
.flow-question { margin: 2px 0 0; font-size: .93rem; line-height: 1.55; color: var(--ink, #14213d); font-weight: 500; white-space: pre-wrap; }
.foundation-branch { position: relative; margin: 10px 0 0 18px; padding: 8px 12px; border: 1px dashed #e3c77c; border-left: 3px solid #e0b84a; border-radius: 8px; background: var(--skip-soft, #fff4d6); }
.foundation-branch::before { content: ""; position: absolute; left: -18px; top: -10px; width: 15px; height: 24px; border-left: 2px solid #e0b84a; border-bottom: 2px solid #e0b84a; border-bottom-left-radius: 8px; }
.foundation-tag { display: inline-flex; align-items: center; gap: 5px; font-size: .74rem; font-weight: 700; color: var(--skip, #8a6100); }
.foundation-question { margin: 3px 0 4px; font-size: .88rem; line-height: 1.5; color: var(--ink, #14213d); white-space: pre-wrap; }
.foundation-return { display: inline-flex; align-items: center; gap: 5px; font-size: .72rem; color: var(--pass, #17794a); font-weight: 600; }
.flow-audit { display: inline-flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
.flow-pill.is-source { background: var(--pass-soft, #e6f4ec); border-color: #cfe6d9; color: var(--pass, #17794a); }
.flow-pill.is-out { background: #fff1e0; border-color: #f3c99a; color: #9a4d00; }
.flow-pill.is-stripped { background: var(--fail-soft, #fdecea); border-color: #f0b8b3; color: var(--fail, #b3261e); cursor: help; }
.flow-badge.is-source { background: var(--brand-soft, #e8eefc); color: var(--brand, #12389a); font-weight: 600; }
.flow-badge.is-source.is-verified { background: var(--pass-soft, #e6f4ec); color: var(--pass, #17794a); }
.flow-badge.is-out { background: #fff1e0; color: #9a4d00; border: 1px solid #f3c99a; }
.flow-step.is-task .flow-num { background: var(--brand, #12389a); color: #fff; }
.flow-step.is-task .flow-body { background: var(--brand-soft, #e8eefc); border: 1.5px solid #b9c8ef; }
.flow-step.is-task .flow-title { color: var(--brand, #12389a); }
@media (max-width: 640px) {
  .flow-step { grid-template-columns: 28px 1fr; gap: 8px; }
  .flow-num { width: 26px; height: 26px; font-size: .8rem; }
  .flow-step:not(:last-child) .flow-rail::after { top: 28px; }
  .flow-body { padding: 9px 11px; }
  .foundation-branch { margin-left: 10px; }
  .foundation-branch::before { left: -10px; width: 8px; }
}
`;
