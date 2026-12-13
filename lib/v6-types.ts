// v6 선수 개념 워크플로우(PR #19) 기반 보관함 · 버전 이력 · PDF 내보내기 공통 타입
import type { Material } from "./types";

export type Form = {
  title: string;
  problem: string;
  answer: string;
  confusing: string;
  revealAfter: boolean;
  course: string; // 과목명 (선택)
  scope: string; // 수업에서 다룬 내용 (선택). 선수 개념의 범위와 용어를 정하는 데 씁니다.
  materials?: Material[]; // 업로드한 주차별 강의자료 (선택 · Grounded Concept RAG용)
};

export const EMPTY_FORM: Form = {
  title: "",
  problem: "",
  answer: "",
  confusing: "",
  revealAfter: false,
  course: "",
  scope: "",
  materials: [],
};

export const V6_NOTICE =
  '이 튜터는 과제의 답을 바로 알려 주지 않습니다. 과제를 풀기 전에 필요한 개념부터 하나씩 물어보고, 모르면 더 쉬운 질문으로 내려갑니다. 막히면 "지금 단계 힌트 줘"라고 물어보세요. 다 풀면 "내 풀이 기록 보여 줘"로 기록을 받아 과제와 함께 내면 됩니다. 이름·학번 같은 개인정보는 입력하지 마세요.';

export type Foundation = {
  concept?: string;
  question: string;
  expected?: string;
  accept?: string[];
};

export type PlanStep = {
  id: number;
  kind?: "concept" | "task";
  concept?: string;
  goal?: string;
  question: string;
  expected: string;
  accept?: string[];
  hints?: string[];
  common_mistakes?: { wrong: string; diagnosis: string; hint: string }[];
  foundation?: Foundation;
  source?: string | null; // 검증된 강의자료 근거 (예: "4주차_정렬 p.12")
  out_of_scope?: boolean; // 강의자료에 없는 범위 외 선수 개념 여부
  source_verified?: boolean; // 코드 기반 출처 페이지 검증 통과 여부
};

export type SourceAudit = {
  checked: boolean;
  materialCount: number;
  totalPages: number;
  retrievedPages: { name: string; page: number; score?: number }[];
  totalConceptSteps: number;
  groundedCount: number;
  outOfScopeCount: number;
  strippedInvalid: { stepId: number; rawSource: string; reason: string }[];
};

export type Plan = {
  no: number;
  final_answer: string;
  steps: PlanStep[];
};

export type Check = {
  no: number;
  status: string;
  final_answer: string;
  given_answer?: string | null;
  note?: string;
};

export type QualityCheckItem = {
  key: "final_answer" | "no_answer_leak" | "no_uncomputed_accept" | "no_foundation_dup" | "source_match";
  label: string;
  passed: boolean;
  skipped?: boolean;
  issues: string[];
};

export type QualityViolation = {
  rule: QualityCheckItem["key"];
  stepId?: number;
  detail: string;
  fatal?: boolean;
};

export type QualityReport = {
  passed: boolean;
  attempts: number;
  repaired: boolean;
  needsConfirm: boolean;
  checks: QualityCheckItem[];
  violations: QualityViolation[];
  summary: string;
};

export type Built = {
  plans: Plan[];
  checks: Check[];
  systemPrompt: string;
  suggested: string[];
  course: string;
  mock: boolean;
  extraRules?: string[];
  notice?: string;
  sourceAudit?: SourceAudit | null;
  qualityReport?: QualityReport | null;
};

export type V6Snapshot = {
  id: string;
  version: string;
  at: string;
  note: string;
  built: Built;
  form: Form;
};

export type V6TutorProject = {
  id: string;
  courseName: string;
  title: string;
  updatedAt: string;
  form: Form;
  built: Built;
  session: unknown;
  history: V6Snapshot[];
};

export type V6ExportSections = {
  summary: boolean;
  conceptSteps: boolean;
  systemPrompt: boolean;
  studioGuide: boolean;
  studentNotice: boolean;
};

export const DEFAULT_V6_EXPORT_SECTIONS: V6ExportSections = {
  summary: true,
  conceptSteps: true,
  systemPrompt: true,
  studioGuide: true,
  studentNotice: true,
};
