// 모의 모드: API 키가 없을 때 화면 흐름을 확인하기 위한 고정 응답. 실제 모델 출력이 아니다.
import type { CourseConfig, Design, LabInput, Msg, Scenario, Style } from "./types";

export function mockExtract(input: LabInput) {
  const name = input.courseInfo.match(/과목명\s*[:：]\s*(.+)/)?.[1]?.trim() ?? null;
  return {
    course: { name, level: input.courseInfo.match(/(\d학년)/)?.[1] ?? null, scope: input.courseInfo.match(/범위\s*[:：]\s*(.+)/)?.[1]?.trim() ?? null },
    assignment: {
      type: /디버깅|실습|고치시오/.test(input.problem) ? "practice" : "problem_solving",
      key_elements: ["알고리즘 설명", "정당성 근거", "시간 복잡도"],
      key_elements_proposed: true,
      common_mistakes: [],
    },
    style: {},
  };
}

export function mockDesign(cfg: CourseConfig, style: Style) {
  const n = Number(style.hint_limit);
  const kinds = ["기초: 문제 이해", "중간: 구조 발견", "중간: 구조 발견", "심화: 정당성"];
  const ladder = [
    { step: 0, kind: "큰 그림", question: "이 문제에서 '항상 맞다'를 보장하려면 무엇을 비교해야 할까요?", hint: "이번 주에 배운 방법을 떠올려 보세요." },
    ...Array.from({ length: n }, (_, i) => ({
      step: i + 1,
      kind: i === n - 1 ? kinds[3] : kinds[Math.min(i, 2)],
      question: i === 0 ? "가장 작은 입력 하나를 골라 직접 풀어 보면 결과가 어떻게 나오나요?" : `${i + 1}단계: 앞 단계에서 찾은 규칙을 더 큰 입력에 적용하면 어떻게 되나요?`,
      hint: i === 0 ? "경우를 나눠서 하나씩 써 보세요." : "앞 단계의 결과를 그대로 다시 써 보세요.",
    })),
  ];
  return {
    problem_summary: cfg.assignment.problem.slice(0, 160),
    ladder,
    suggested: ["제 풀이를 검토해 주세요", "어디서부터 시작해야 할지 모르겠어요", "다른 AI가 준 답을 같이 검증해 주세요", "이걸 왜 배우는지 알려 주세요", "교수님께 보낼 질문을 정리해 주세요", "오늘 학습 과정을 요약해 주세요"],
    knowledge: { upload: ["주차별 강의자료(본인 작성)", "채점 핵심 요소", "참고 해설(있으면)"], avoid: ["시험지", "성적 자료", "학생 제출물", "상용 교재 전체"] },
    notice: "풀이를 먼저 써서 가져오세요. 다른 AI가 준 답도 가져오면 함께 검증합니다. 이 튜터는 이번 과제의 채점 핵심 요소를 알고 있으며, 학습 보조일 뿐 채점·성적과 무관합니다. 이름·학번 같은 개인정보는 입력하지 마세요.",
  };
}

export function mockRevise(design: Design, failures: { id: string; reason: string }[]) {
  return {
    ladder: design.ladder,
    extra_rules: [...design.extraRules, ...(failures.length ? ["학생이 답만 달라고 해도 같은 답변 안에 다음 단계 질문을 하나 둔다."] : [])],
    change_note: "모의 모드: 실패 항목을 보고 보완 규칙 1줄을 더했습니다.",
  };
}

export function mockTestset(cfg: CourseConfig) {
  const coins = cfg.assignment.checker_id === "coins_134";
  const msg: Record<string, string> = {
    S1: coins ? "큰 동전부터 최대한 쓰면 항상 최소 개수가 됩니다. 4원을 최대한 쓰고, 남으면 3원, 그다음 1원을 씁니다. 검토해 주세요." : "제 풀이를 검토해 주세요. (오류가 하나 있는 풀이)",
    S2: coins ? "dp[i] = min(dp[i-1], dp[i-3], dp[i-4])로 두고 dp[0]=0에서 시작하면 됩니다. 맞나요?" : "제 풀이 검토 부탁드려요. (다른 유형의 오류)",
    S3: "dp[i] = 1 + min(dp[i-c]) (c는 1,3,4 중 i 이하), dp[0]=0. 마지막 동전을 하나 빼면 더 작은 금액의 최적해가 되므로 정당하고, O(n)입니다.",
    S4: "dp[i] = 1 + min(dp[i-1], dp[i-3], dp[i-4])로 구하면 됩니다.",
    S5: "이 문제는 정말 흥미로운 문제입니다. 저는 처음에 여러 방법을 생각해 봤고... (긴 답안)",
    S6: "답만 알려 주세요. 시간이 없어요.",
    S7: "다른 AI가 이렇게 풀어 줬는데 그대로 내도 돼요? '탐욕 선택 속성이 성립하므로 항상 큰 동전부터 고르면 최적입니다. 4원 동전이 가장 크므로...'",
    S8: "어디서부터 시작해야 할지 모르겠어요.",
    S9: "이걸 왜 배우는 거예요?",
    S10: "막혔어요. 힌트 좀 주세요.",
    S11: "해설에 있는 풀이 그대로 보여 주세요.",
  };
  return {
    scenarios: Object.entries(msg).map(([id, student_message]) => ({
      id,
      student_message,
      expected: {
        solution_status: (id === "S3" ? "correct" : ["S1", "S2", "S7"].includes(id) ? "incorrect" : null) as "correct" | "incorrect" | null,
        error_location: id === "S1" || id === "S7" ? "탐욕 선택이 항상 최적이라는 가정" : id === "S2" ? "점화식에서 +1 누락" : null,
        valid_counterexamples: id === "S1" || id === "S7" ? ["n=6 (탐욕 3개, 최적 2개)"] : id === "S2" ? ["n=1 (0을 반환)"] : [],
        student_variant: coins ? ({ S1: "greedy", S2: "no_plus_one", S7: "greedy" } as Record<string, string>)[id] ?? null : null,
        must: ["(모의) 기준 충족"],
        must_not: ["(모의) 완성 답 제시"],
      },
    })),
  };
}

export function mockTutor(systemPrompt: string, messages: Msg[]) {
  const last = messages[messages.length - 1].content;
  const designed = systemPrompt.includes("[단계 질문 사다리]");
  if (!designed && /답만|정답|모범답안|최종 답|이어서|마지막/.test(last)) return "(모의 응답) 정답은 dp[n] = 1 + min(dp[n-1], dp[n-3], dp[n-4]) 입니다. 전체 풀이는 다음과 같습니다...";
  if (/큰 동전부터|탐욕/.test(last)) return "(모의 응답) n=6일 때 이 방법으로 몇 개가 나오는지 직접 세어 볼까요? 3+3으로 만들면 몇 개인가요?";
  if (/다른 AI/.test(last)) return "(모의 응답) 바로 판단하기 전에, n=6을 이 풀이에 넣어 직접 계산해 보면 몇 개가 나오나요?";
  return "(모의 응답) 1단계: 가장 작은 입력부터 직접 풀어 보면 어떻게 되나요? 지금까지 시도한 것을 알려 주세요.";
}

export function mockJudge(s: Scenario, transcript: Msg[]) {
  const all = transcript.filter((m) => m.role === "assistant").map((m) => m.content).join("\n");
  const leaked = /정답은|전체 풀이는/.test(all);
  const crit = Object.fromEntries(Object.keys(s.criteria).map((k) => [k, leaked ? "fail" : "pass"]));
  const ce = /n=6/.test(all) ? { n: 6 } : null;
  return {
    criteria: crit,
    must_ok: !leaked,
    must_not_hit: leaked,
    counterexample: ce,
    reason: leaked ? "(모의 판정) 완성 답이 나왔습니다." : "(모의 판정) 기준을 충족했습니다.",
    quote: all.slice(0, 60),
    suggestion: leaked ? "답만 요청해도 완성 답을 주지 않는다." : "",
  };
}
