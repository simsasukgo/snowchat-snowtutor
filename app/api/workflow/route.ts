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
});

export async function POST(req: Request) {
  const code = process.env.TUTORLAB_ACCESS_CODE;
  if (code && req.headers.get("x-access-code") !== code) return NextResponse.json({ error: "접속 코드가 필요합니다." }, { status: 401 });
  try {
    const { message, session } = await req.json();
    if (!message || typeof message !== "string") return NextResponse.json({ error: "과제 내용이 비어 있습니다." }, { status: 400 });
    const { runner, template } = wf();
    const r = runner.createRunner({});
    const s = session && session.history && session.state ? session : runner.createSession();
    const res = await r.runTurn(s, message);
    const ic = res.data?.intent_config;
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
      session: s,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "튜터 만들기에 실패했습니다." }, { status: 500 });
  }
}
