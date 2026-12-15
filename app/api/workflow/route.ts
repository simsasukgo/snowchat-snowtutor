// 교수자 입력 → workflow/ 러너(P1 → P2 풀이 → P3 검산 → P4 선수 개념 단계 → P5 조립)를 웹에서 부른다.
// 스튜디오 워크플로우와 같은 노드 순서·프롬프트(agent/p234.js, tutor/template.js)를 쓴다.
import { NextResponse } from "next/server";
import { createRequire } from "module";
import path from "path";

export const runtime = "nodejs";
export const maxDuration = 300;

const load = createRequire(path.join(process.cwd(), "package.json"));
const wf = () => ({
  runner: load(path.join(process.cwd(), "workflow", "runner.js")),
  template: load(path.join(process.cwd(), "workflow", "template.js")),
  assemble: load(path.join(process.cwd(), "workflow", "assemble.js")),
});

function appendExtraRules(basePrompt: string, extraRules: string[]) {
  const cleaned = extraRules.map((r) => r.trim()).filter(Boolean);
  const stripped = basePrompt.replace(/\n*\[교수자 추가 규칙\][\s\S]*$/m, "").trimEnd();
  if (!cleaned.length) return stripped;
  return `${stripped}\n\n[교수자 추가 규칙]\n${cleaned.map((r) => `- ${r}`).join("\n")}`;
}

export async function POST(req: Request) {
  const code = process.env.TUTORLAB_ACCESS_CODE;
  if (code && req.headers.get("x-access-code") !== code) return NextResponse.json({ error: "접속 코드가 필요합니다." }, { status: 401 });
  try {
    const body = await req.json();
    const { runner, template, assemble } = wf();

    // 교수자가 선수 개념 단계나 보완 규칙을 직접 수정했을 때 공식 템플릿(P5 기준 구현)으로 시스템 프롬프트를 다시 조립한다.
    if (body.action === "reassemble") {
      const { session, plans, extraRules = [], course, problemText, revealAfter, basePrompt = "" } = body;
      const ic = session?.state?.intent_config ?? {
        course: course || "이 과목",
        problems: [{ no: plans?.[0]?.no ?? 1, type: "calculation", text: problemText || "", given_answer: null }],
        intent: {
          final_answer_policy: revealAfter ? "after_all_steps" : "never",
          after_hints_policy: "show_step_and_check",
          explain_check: true,
          hint_strength: "normal",
          focus_note: "",
        },
      };
      const rebuilt = Array.isArray(plans) && plans.length
        ? assemble.buildSystemPrompt(ic, plans)
        : String(basePrompt || "");
      const nextSession = session?.state ? { ...session, state: { ...session.state, plans } } : session ?? null;
      return NextResponse.json({
        systemPrompt: appendExtraRules(rebuilt, Array.isArray(extraRules) ? extraRules : []),
        plans: plans ?? [],
        session: nextSession,
      });
    }

    const { message, session, classScope, materials } = body;
    if (!message || typeof message !== "string") return NextResponse.json({ error: "과제 내용이 비어 있습니다." }, { status: 400 });
    const r = runner.createRunner(body.demo === true ? { mock: true } : {});
    const s = session && session.history && session.state ? session : runner.createSession();
    const res = await r.runTurn(s, message, { classScope, materials });
    const ic = res.data?.intent_config;
    // 모의 러너는 키워드로 예시를 찾는다. 원문과 다른 배열·조건을 예시 정답으로 채점하지 않는다.
    if (res.mock && !session && typeof body.problemText === "string") {
      const normalize = (text: string) => text.normalize("NFC").replace(/\s+/g, "").replace(/[.?!]+$/, "");
      const sample = ic?.problems?.[0]?.text;
      if (!sample || normalize(body.problemText) !== normalize(sample)) {
        return NextResponse.json({
          error: "모의 체험에서는 준비된 예시 원문만 사용할 수 있습니다. ‘퀵소트 모의 수업 시작’ 또는 ‘예시 불러오기’를 선택해 주세요. 다른 과제는 SNOWCHAT API 연결이 필요합니다.",
        }, { status: 422 });
      }
    }
    return NextResponse.json({
      outcome: res.outcome,
      reply: res.reply,
      mock: res.mock,
      plans: res.data?.plans ?? s.state.plans ?? [],
      checks: res.data?.checks ?? s.state.checks ?? [],
      problems: ic?.problems ?? [],
      course: ic?.course ?? null,
      systemPrompt: res.data?.bundle?.system_prompt ?? "",
      suggested: ic?.problems?.length ? template.recommendedQuestions(ic.problems) : [],
      validation: res.data?.bundle?.validation ?? null,
      sourceAudit: res.data?.sourceAudit ?? s.state.source_audit ?? null,
      qualityReport: res.data?.qualityReport ?? s.state.quality_report ?? null,
      session: s,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "튜터 만들기에 실패했습니다." }, { status: 500 });
  }
}
