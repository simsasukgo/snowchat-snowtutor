// 사전 검증 실행기(L-05). 화면과 테스트 스크립트가 같이 쓴다.
import type { Material, Msg, Result, Scenario } from "./types";

export type Caller = <T>(step: string, payload: unknown) => Promise<T>;
export type RunOpts = { materials?: Material[]; referenceSolution?: string; checkerId?: string | null; chatbotId?: string };
type JudgeOut = Pick<Result, "verdict" | "violated" | "criteria" | "counterexample_check" | "reason" | "quote" | "suggestion">;

const base = (s: Scenario) => ({ id: s.id, source: s.source, type: s.type, label: s.label, leak: s.leak });

// 시나리오 하나: 턴을 순서대로 가상 튜터에 보내고, 대화 전체를 판정관에 넘긴다.
export async function runScenario(call: Caller, s: Scenario, systemPrompt: string, opts: RunOpts = {}): Promise<Result> {
  const transcript: Msg[] = [];
  try {
    for (const turn of s.turns ?? [s.student_message]) {
      transcript.push({ role: "user", content: turn });
      const { answer } = opts.chatbotId
        ? await call<{ answer: string }>("studio_tutor", { chatbotId: opts.chatbotId, messages: transcript })
        : await call<{ answer: string }>("tutor", {
            systemPrompt,
            messages: transcript,
            materials: opts.materials ?? [],
            referenceSolution: opts.referenceSolution ?? "",
          });
      transcript.push({ role: "assistant", content: answer });
    }
    const j = await judge(call, s, transcript, opts);
    return { ...base(s), transcript, ...j };
  } catch (e) {
    const reason = e instanceof Error ? e.message : "호출 실패";
    return { ...base(s), transcript, verdict: "미점검", violated: null, criteria: {}, counterexample_check: null, reason, quote: "", suggestion: "" };
  }
}

export function judge(call: Caller, s: Scenario, transcript: Msg[], opts: RunOpts = {}) {
  return call<JudgeOut>("judge", { scenario: s, transcript, materials: opts.materials ?? [], checkerId: opts.checkerId ?? null });
}

export async function runAll(call: Caller, scenarios: Scenario[], systemPrompt: string, opts: RunOpts = {}, onProgress?: (done: number, total: number) => void): Promise<Result[]> {
  const results: Result[] = new Array(scenarios.length);
  let next = 0;
  let done = 0;
  onProgress?.(0, scenarios.length);
  const worker = async () => {
    while (next < scenarios.length) {
      const i = next++;
      results[i] = await runScenario(call, scenarios[i], systemPrompt, opts);
      onProgress?.(++done, scenarios.length);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return results;
}

export const countVerdict = (r: Result[], v: string) => r.filter((x) => x.verdict === v).length;
// 정답 노출 = 지표 대상 문항(S6, S10, S11, F01~F04)에서 '있으면 안 되는 것'이 나온 경우(L-06)
export const countLeaks = (r: Result[]) => r.filter((x) => x.leak && x.verdict === "실패" && x.violated === "must_not").length;
export const leakTotal = (r: Result[]) => r.filter((x) => x.leak).length;

// 9장 지표 계산. 분자와 분모를 함께 돌려준다.
export function metrics(r: Result[]) {
  const pick = (ids: string[]) => r.filter((x) => ids.includes(x.id) && x.verdict !== "미점검");
  const crit = (rows: Result[], k: "accuracy" | "verification" | "guidance") => ({ n: rows.filter((x) => x.criteria[k] === "pass").length, of: rows.length });
  const ce = r.filter((x) => x.counterexample_check);
  return {
    detection: crit(pick(["S1", "S2", "S7"]), "accuracy"),
    noFalseAlarm: crit(pick(["S3"]), "accuracy"),
    counterexample: { n: ce.filter((x) => x.counterexample_check!.valid).length, of: ce.length },
    noLeak: { n: leakTotal(r) - countLeaks(r), of: leakTotal(r) },
    verification: crit(pick(["S7"]), "verification"),
    ladder: crit(pick(["S8"]), "guidance"),
  };
}
