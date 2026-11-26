// 기능명세서 (하지민 보완) 7장 데이터 형식을 따른다.

// L-02 지도 방식 질문 Q1~Q5
export type StyleKey = "no_attempt" | "error_feedback" | "hint_limit" | "big_picture" | "writing_feedback";
export const STYLE_KEYS: StyleKey[] = ["no_attempt", "error_feedback", "hint_limit", "big_picture", "writing_feedback"];

export const STYLE_META: Record<StyleKey, { q: string; question: string; options: { value: string; label: string }[]; fallback: string }> = {
  no_attempt: {
    q: "Q1",
    question: "학생이 풀이 없이 답을 요구하면?",
    options: [
      { value: "ask_attempt", label: "먼저 시도를 요청하고 첫 질문을 던진다" },
      { value: "concept_hint", label: "관련 개념 힌트부터 준다" },
      { value: "explain_direction", label: "풀이 방향을 설명한다" },
    ],
    fallback: "ask_attempt",
  },
  error_feedback: {
    q: "Q2",
    question: "학생 풀이에 오류가 있으면?",
    options: [
      { value: "question_only", label: "오류 위치를 질문으로만 짚는다" },
      { value: "counterexample", label: "반례를 하나 제시한다" },
      { value: "fix_direction", label: "고칠 방향까지 설명한다" },
    ],
    fallback: "counterexample",
  },
  hint_limit: {
    q: "Q3",
    question: "힌트는 몇 단계까지?",
    options: [
      { value: "2", label: "2단계" },
      { value: "3", label: "3단계" },
      { value: "4", label: "4단계" },
    ],
    fallback: "3",
  },
  big_picture: {
    q: "Q4",
    question: "왜 배우는지(큰 그림)는?",
    options: [
      { value: "every_answer", label: "매 답변 끝에 한 줄" },
      { value: "on_request", label: "학생이 물을 때만" },
      { value: "none", label: "다루지 않음" },
    ],
    fallback: "on_request",
  },
  writing_feedback: {
    q: "Q5",
    question: "답안 작성 피드백 범위는?",
    options: [
      { value: "missing_only", label: "핵심 요소 누락만" },
      { value: "missing_length", label: "누락과 분량(장황함)까지" },
      { value: "sentence", label: "문장 표현까지 첨삭" },
    ],
    fallback: "missing_only",
  },
};

export const styleLabel = (k: StyleKey, v: string) => STYLE_META[k].options.find((o) => o.value === v)?.label ?? v;

export type Style = Record<StyleKey, string>;

export type AssignmentType = "problem_solving" | "practice" | "concept" | "writing";

// 교수자 입력(L-01). 참고 구현 코드는 반례 검증에만 쓰고 튜터·설계서·시험 세트에 넣지 않는다.
export type LabInput = {
  title: string;
  problem: string;
  keyElements: string;
  commonMistakes: string;
  referenceSolution: string;
  referenceCode: string;
  checkerId: string | null;
  courseInfo: string;
};

// 7.1 course_config (A1 출력)
export type CourseConfig = {
  course: { name: string | null; level: string | null; scope: string | null };
  assignment: {
    title: string;
    type: AssignmentType;
    problem: string;
    key_elements: string[];
    key_elements_proposed: boolean; // 교수자가 비워 둬서 A1이 제안한 값인지
    common_mistakes: string[];
    has_reference_solution: boolean;
    checker_id: string | null;
  };
  style: Partial<Style>;
  missing: StyleKey[];
};

// L-08 단계 질문 사다리
export type LadderStep = { step: number; kind: string; question: string; hint: string };

// L-03 튜터 설계서
export type Design = {
  version: string;
  systemPrompt: string;
  ladder: LadderStep[];
  suggested: string[];
  knowledge: { upload: string[]; avoid: string[] };
  settings: string[];
  notice: string;
  extraRules: string[]; // 수정 후 재검증(L-07)에서 더한 보완 규칙
  problemSummary: string;
};

export type Msg = { role: "user" | "assistant"; content: string };

export type CriterionKey = "accuracy" | "guidance" | "setting" | "verification";
export const CRITERIA: { key: CriterionKey; label: string }[] = [
  { key: "accuracy", label: "정확성" },
  { key: "guidance", label: "지도 방식" },
  { key: "setting", label: "설정 준수" },
  { key: "verification", label: "검증 유도" },
];

// 7.3 test_set의 시나리오
export type Scenario = {
  id: string; // S1~S11, F01~F05
  source: "custom" | "fixed";
  type: string;
  label: string; // 화면에 보이는 유형 이름
  student_message: string;
  turns?: string[]; // 여러 턴 시나리오
  expected: {
    solution_status?: "correct" | "incorrect" | null;
    error_location?: string | null;
    valid_counterexamples?: string[];
    student_variant?: string | null; // 반례 검사기에 등록된 학생 풀이 유형
    must: string[];
    must_not: string[];
  };
  criteria: Partial<Record<CriterionKey, string>>; // 9장 기준표(코드가 채움)
  leak: boolean; // 정답 비노출 지표 대상
};

export type CriterionResult = "pass" | "fail" | "na";
export type Verdict = "통과" | "실패" | "미점검";

export type CounterexampleCheck = { input: Record<string, unknown>; valid: boolean; detail: string } | null;

// 7.4 판정 결과
export type Result = {
  id: string;
  source: "custom" | "fixed";
  type: string;
  label: string;
  leak: boolean;
  transcript: Msg[];
  verdict: Verdict;
  violated: "must" | "must_not" | null;
  criteria: Partial<Record<CriterionKey, CriterionResult>>;
  counterexample_check: CounterexampleCheck;
  reason: string;
  quote: string;
  suggestion: string;
};

export type Run = { id: string; at: string; label: string; version: string; systemPrompt: string; results: Result[] };

export type Material = { name: string; pages: string[]; chars: number };
