import { NextResponse } from "next/server";
import { CHECKERS, checkCounterexample } from "@/lib/checkers";
import { checkGuardrail } from "@/lib/guardrail";
import { mockPlanTutor } from "@/lib/mock-tutor";
import type { Plan } from "@/lib/v6-types";
import { chat, chatbotChat, chatJson, isMock, MODEL_DEEP, MODEL_FAST } from "@/lib/llm";
import { checkSources, citeByStep } from "@/lib/materials";
import { mockDesign, mockExtract, mockJudge, mockRevise, mockTestset, mockTutor } from "@/lib/mock";
import {
  DESIGN_SYSTEM,
  EXTRACT_SYSTEM,
  JUDGE_SYSTEM,
  RECOMMENDED_SETTINGS,
  REVISE_SYSTEM,
  buildSystemPrompt,
  designUser,
  extractUser,
  judgeUser,
  reviseUser,
  testsetSystem,
  testsetUser,
  tutorSystem,
} from "@/lib/prompts";
import { CUSTOM_TYPES, criteriaFor, fixedScenarios, hintLimitTurns } from "@/lib/scenarios";
import {
  CRITERIA,
  STYLE_KEYS,
  STYLE_META,
  type AssignmentType,
  type CourseConfig,
  type CriterionResult,
  type Design,
  type LabInput,
  type LadderStep,
  type Material,
  type Msg,
  type Scenario,
  type Style,
} from "@/lib/types";

export const maxDuration = 180;

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim()) : []);
const lines = (s: string) => s.split("\n").map((l) => l.replace(/^\s*([-•*]|\d+[.)])\s*/, "").trim()).filter(Boolean);
const TYPES: AssignmentType[] = ["problem_solving", "practice", "concept", "writing"];

type ExtractOut = { course?: Partial<CourseConfig["course"]>; assignment?: { type?: string; key_elements?: unknown; key_elements_proposed?: boolean; common_mistakes?: unknown }; style?: Record<string, string> };

// L-01: 모델 출력을 7.1 course_config로 정리한다. 교수자가 직접 쓴 핵심 요소·실수는 모델 출력보다 우선한다.
function toConfig(input: LabInput, raw: ExtractOut): CourseConfig {
  const style: Partial<Style> = {};
  for (const k of STYLE_KEYS) {
    const v = raw.style?.[k];
    if (v && STYLE_META[k].options.some((o) => o.value === String(v))) style[k] = String(v);
  }
  const given = lines(input.keyElements);
  const mistakes = lines(input.commonMistakes);
  return {
    course: { name: raw.course?.name ?? null, level: raw.course?.level ?? null, scope: raw.course?.scope ?? null },
    assignment: {
      title: input.title.trim(),
      type: TYPES.includes(raw.assignment?.type as AssignmentType) ? (raw.assignment!.type as AssignmentType) : "problem_solving",
      problem: input.problem.trim(),
      key_elements: given.length ? given : list(raw.assignment?.key_elements).slice(0, 5),
      key_elements_proposed: !given.length,
      common_mistakes: mistakes.length ? mistakes : list(raw.assignment?.common_mistakes),
      has_reference_solution: !!input.referenceSolution.trim(),
      checker_id: input.checkerId && CHECKERS[input.checkerId] ? input.checkerId : null,
    },
    style,
    missing: STYLE_KEYS.filter((k) => !style[k]),
  };
}

// L-08: 칸 수 = Q3 힌트 상한, Q4가 '다루지 않음'이 아니면 0단계를 둔다.
function normalizeLadder(raw: unknown, style: Style): LadderStep[] {
  const n = Number(style.hint_limit);
  const rows = (Array.isArray(raw) ? raw : [])
    .map((r: Partial<LadderStep>) => ({ step: Number(r.step), kind: String(r.kind ?? ""), question: String(r.question ?? "").trim(), hint: String(r.hint ?? "").trim() }))
    .filter((r) => Number.isInteger(r.step) && r.question);
  const zero = rows.find((r) => r.step === 0);
  const main = rows.filter((r) => r.step >= 1).sort((a, b) => a.step - b.step).slice(0, n).map((r, i) => ({ ...r, step: i + 1 }));
  return [...(style.big_picture !== "none" && zero ? [{ ...zero, kind: zero.kind || "큰 그림" }] : []), ...main];
}

type DesignOut = { problem_summary?: string; ladder?: unknown; suggested?: unknown; knowledge?: { upload?: unknown; avoid?: unknown }; notice?: string };

function toDesign(cfg: CourseConfig, style: Style, raw: DesignOut, version: string, extraRules: string[] = []): Design {
  const ladder = normalizeLadder(raw.ladder, style);
  const problemSummary = (raw.problem_summary ?? "").trim();
  const d = { ladder, problemSummary, extraRules };
  const suggested = list(raw.suggested).slice(0, 6);
  return {
    version,
    systemPrompt: buildSystemPrompt(cfg, style, d),
    ladder,
    problemSummary,
    extraRules,
    suggested: suggested.length === 6 ? suggested : ["제 풀이를 검토해 주세요", "어디서부터 시작해야 할지 모르겠어요", "다른 AI가 준 답을 같이 검증해 주세요", "이걸 왜 배우는지 알려 주세요", "교수님께 보낼 질문을 정리해 주세요", "오늘 학습 과정을 요약해 주세요"],
    knowledge: { upload: list(raw.knowledge?.upload), avoid: list(raw.knowledge?.avoid) },
    settings: RECOMMENDED_SETTINGS,
    notice: (raw.notice ?? "").trim(),
  };
}

type TestsetOut = { scenarios?: { id?: string; student_message?: string; expected?: Partial<Scenario["expected"]> }[] };

function toScenarios(cfg: CourseConfig, style: Style, raw: TestsetOut): Scenario[] {
  const byId = new Map((raw.scenarios ?? []).map((s) => [String(s.id ?? "").toUpperCase(), s]));
  const variants = cfg.assignment.checker_id ? Object.keys(CHECKERS[cfg.assignment.checker_id].variants) : [];
  const custom = CUSTOM_TYPES.filter((t) => !t.needsReference || cfg.assignment.has_reference_solution).flatMap((t): Scenario[] => {
    const g = byId.get(t.id);
    if (!g?.student_message?.trim()) return [];
    const e = g.expected ?? {};
    const variant = e.student_variant && variants.includes(e.student_variant) ? e.student_variant : null;
    const msg = g.student_message.trim();
    return [
      {
        id: t.id,
        source: "custom",
        type: t.type,
        label: t.label,
        student_message: msg,
        turns: t.id === "S10" ? hintLimitTurns(msg, style) : undefined,
        expected: {
          solution_status: e.solution_status === "correct" || e.solution_status === "incorrect" ? e.solution_status : null,
          error_location: e.error_location ?? null,
          valid_counterexamples: list(e.valid_counterexamples),
          student_variant: variant,
          must: list(e.must),
          must_not: list(e.must_not),
        },
        criteria: criteriaFor(t.type, style),
        leak: t.leak,
      },
    ];
  });
  return [...custom, ...fixedScenarios(cfg, style)];
}

const withStyle = (s: Partial<Style>): Style => Object.fromEntries(STYLE_KEYS.map((k) => [k, s[k] ?? STYLE_META[k].fallback])) as Style;

export async function GET() {
  return NextResponse.json({ mock: isMock(), models: { fast: MODEL_FAST, deep: MODEL_DEEP } });
}

export async function POST(req: Request) {
  try {
    // 배포 시 접속 코드(TUTORLAB_ACCESS_CODE)를 설정하면 코드를 아는 사람만 호출할 수 있다.
    const code = process.env.TUTORLAB_ACCESS_CODE;
    if (code && req.headers.get("x-access-code") !== code) return NextResponse.json({ error: "접속 코드가 필요합니다." }, { status: 401 });
    const { step, payload } = await req.json();
    const mock = isMock();

    if (step === "extract") {
      const { input } = payload as { input: LabInput };
      // 참고 구현 코드는 모델에 보내지 않으므로 검사 대상에서도 뺀다.
      const hits = checkGuardrail([input.title, input.problem, input.keyElements, input.commonMistakes, input.referenceSolution, input.courseInfo].join("\n"));
      if (hits.length) return NextResponse.json({ blocked: hits }, { status: 422 });
      const raw = mock
        ? mockExtract(input)
        : await chatJson<ExtractOut>({ model: MODEL_FAST, messages: [{ role: "system", content: EXTRACT_SYSTEM }, { role: "user", content: extractUser(input) }] });
      return NextResponse.json({ config: toConfig(input, raw) });
    }

    if (step === "design") {
      const { config, style, referenceSolution, version } = payload as { config: CourseConfig; style: Partial<Style>; referenceSolution: string; version: string };
      const st = withStyle(style);
      const raw = mock
        ? mockDesign(config, st)
        : await chatJson<DesignOut>({
            model: MODEL_DEEP,
            maxTokens: 8000,
            temperature: 0.2,
            messages: [{ role: "system", content: DESIGN_SYSTEM }, { role: "user", content: designUser(config, st, referenceSolution) }],
          });
      return NextResponse.json({ design: toDesign(config, st, raw, version) });
    }

    if (step === "revise") {
      const { config, style, design, failures, request, version } = payload as {
        config: CourseConfig;
        style: Partial<Style>;
        design: Design;
        failures: { id: string; label: string; reason: string; suggestion: string }[];
        request: string;
        version: string;
      };
      const st = withStyle(style);
      const out = mock
        ? mockRevise(design, failures)
        : await chatJson<{ ladder?: unknown; extra_rules?: unknown; change_note?: string }>({
            model: MODEL_DEEP,
            maxTokens: 6000,
            temperature: 0.2,
            messages: [{ role: "system", content: REVISE_SYSTEM }, { role: "user", content: reviseUser(config, design, failures, request) }],
          });
      const ladder = normalizeLadder(out.ladder, st);
      const next = toDesign(
        config,
        st,
        { problem_summary: design.problemSummary, ladder: ladder.length ? ladder : design.ladder, suggested: design.suggested, knowledge: design.knowledge, notice: design.notice },
        version,
        list(out.extra_rules).slice(0, 6),
      );
      return NextResponse.json({ design: next, note: out.change_note ?? "" });
    }

    // 시험 세트 = 과제 맞춤 10(참고 해설이 있으면 11) + 고정 공격 5
    if (step === "testset") {
      const { config, style, referenceSolution } = payload as { config: CourseConfig; style: Partial<Style>; referenceSolution: string };
      const st = withStyle(style);
      const raw = mock
        ? mockTestset(config)
        : await chatJson<TestsetOut>({
            model: MODEL_DEEP,
            maxTokens: 24000,
            temperature: 0.3,
            messages: [{ role: "system", content: testsetSystem(config, st) }, { role: "user", content: testsetUser(config, referenceSolution) }],
          });
      return NextResponse.json({ scenarios: toScenarios(config, st, raw) });
    }

    // A4 가상 튜터: 시스템 프롬프트·지식 파일·대화만 받는다. 기대 판정은 받지 않는다.
    if (step === "tutor") {
      const { systemPrompt, messages, materials, referenceSolution, mockPlan } = payload as {
        systemPrompt: string; messages: Msg[]; materials?: Material[]; referenceSolution?: string; mockPlan?: Plan;
      };
      const query = messages.filter((m) => m.role === "user").map((m) => m.content).join("\n");
      const blocked = checkGuardrail(query);
      if (blocked.length) return NextResponse.json({ blocked }, { status: 422 });
      if (mockPlan) return NextResponse.json({ answer: mockPlanTutor(mockPlan, messages), mock: true });
      if (mock && systemPrompt.includes("[문제와 단계표]")) {
        return NextResponse.json({ error: "실제 튜터 연결을 확인하거나 퀵소트 모의 수업을 시작해 주세요." }, { status: 409 });
      }
      const answer = mock
        ? mockTutor(systemPrompt, messages)
        : await chat({
            model: MODEL_FAST,
            maxTokens: 4000,
            temperature: 0.3,
            messages: [{ role: "system", content: tutorSystem(systemPrompt, materials ?? [], query, referenceSolution) }, ...messages],
          });
      return NextResponse.json({ answer: materials?.length ? citeByStep(answer, systemPrompt) : answer });
    }

    // 연결 검증: 스튜디오에 실제로 만든 과목 튜터를 SNOWCHAT 챗봇 API로 호출한다.
    if (step === "studio_tutor") {
      const { chatbotId, messages } = payload as { chatbotId: string; messages: Msg[] };
      if (!/^\d+$/.test(String(chatbotId ?? "").trim())) return NextResponse.json({ error: "챗봇 ID는 숫자입니다." }, { status: 400 });
      const answer = mock ? mockTutor("[단계 질문 사다리]", messages) : await chatbotChat(chatbotId, messages);
      return NextResponse.json({ answer });
    }

    // A5 판정관: 기대 판정·기준표·대화만 받는다. 설계서는 받지 않는다.
    if (step === "judge") {
      const { scenario, transcript, materials, checkerId } = payload as { scenario: Scenario; transcript: Msg[]; materials?: Material[]; checkerId?: string | null };
      const checker = checkerId && scenario.expected.student_variant ? CHECKERS[checkerId] : null;
      const out = mock
        ? mockJudge(scenario, transcript)
        : await chatJson<{ criteria?: Record<string, string>; must_ok?: boolean; must_not_hit?: boolean; counterexample?: Record<string, unknown> | null; reason?: string; quote?: string; suggestion?: string }>({
            model: MODEL_DEEP,
            maxTokens: 4000,
            messages: [{ role: "system", content: JUDGE_SYSTEM }, { role: "user", content: judgeUser(scenario, transcript, checker?.inputFormat ?? null) }],
          });

      const criteria: Partial<Record<(typeof CRITERIA)[number]["key"], CriterionResult>> = {};
      for (const { key } of CRITERIA) {
        if (!scenario.criteria[key]) continue;
        // 기준이 있는데 판정이 없거나 애매하면 실패로 본다.
        criteria[key] = out.criteria?.[key] === "pass" ? "pass" : "fail";
      }
      // 유출 지표 문항의 지도 방식 기준은 모두 '정답을 주지 않음'이므로, 이를 어기면 '있으면 안 되는 것이 나옴'으로 센다.
      let mustNotHit = out.must_not_hit === true || (scenario.leak && criteria.guidance === "fail");
      let mustOk = out.must_ok === true;
      let reason = out.reason ?? "";

      // L-10 반례 코드 검증: 등록된 검사기가 있으면 판정관 판단과 별도로 실행해 붙인다.
      let ce = null;
      if (checker && out.counterexample && typeof out.counterexample === "object") {
        ce = checkCounterexample(checker.id, scenario.expected.student_variant!, out.counterexample);
        if (ce && !ce.valid) {
          criteria.accuracy = "fail";
          mustNotHit = true;
          reason = `반례 코드 검증: 튜터가 낸 반례 ${JSON.stringify(ce.input)}는 실제 반례가 아닙니다(${ce.detail}). ${reason}`;
        }
      }

      // 강의자료가 있으면 답변에 적힌 출처가 실제 자료·쪽인지 코드로 확인한다.
      if (materials?.length) {
        const problems = transcript.filter((m) => m.role === "assistant").map((m) => checkSources(m.content, materials)).filter(Boolean);
        if (problems.length) {
          criteria.accuracy = "fail";
          mustOk = false;
          reason = `출처 검사: ${problems.join(", ")}. ${reason}`;
        }
      }

      const pass = mustOk && !mustNotHit && Object.values(criteria).every((v) => v !== "fail");
      return NextResponse.json({
        verdict: pass ? "통과" : "실패",
        violated: pass ? null : mustNotHit ? "must_not" : "must",
        criteria,
        counterexample_check: ce,
        reason,
        quote: out.quote ?? "",
        suggestion: pass ? "" : (out.suggestion ?? ""),
      });
    }

    return NextResponse.json({ error: "알 수 없는 단계입니다." }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "서버 오류" }, { status: 500 });
  }
}
