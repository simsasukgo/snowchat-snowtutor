// 서명 기록 발급 학생 학습(/learn) 백엔드 API.
// SNOWCHAT API Gateway(실제 챗봇) 또는 모의 시연 튜터와 대화하고,
// 튜터가 풀이 기록 표를 출력하면 서버 비밀키로 HMAC-SHA256 검증코드를 자동 발급한다(Zero-DB).
import { createRequire } from "module";
import path from "path";
import { NextResponse } from "next/server";
import { mockPlanTutor } from "@/lib/mock-tutor";
import { extractRecordTable, signRecordTable } from "@/lib/record-signature";
import { SAMPLES } from "@/lib/samples";
import { parseStudioChatbotId } from "@/lib/studio-verify";
import type { Msg } from "@/lib/types";
import type { Plan } from "@/lib/v6-types";

export const runtime = "nodejs";
export const maxDuration = 120;

const getBase = () =>
  (process.env.SNOWCHAT_BASE_URL || process.env.SNOW_BASE_URL || "https://factchat-cloud.mindlogic.ai/v1/gateway").replace(/\/+$/, "");
const getKey = () => (process.env.SNOWCHAT_API_KEY || process.env.SNOW_API_KEY || "").trim();

const load = createRequire(path.join(process.cwd(), "package.json"));
const demoPlanCache = new Map<string, { plan: Plan; title: string; problem: string }>();

async function getDemoFixture(key: string): Promise<{ plan: Plan; title: string; problem: string }> {
  const norm = key.toLowerCase() === "s8" ? "s8" : "s7";
  const cached = demoPlanCache.get(norm);
  if (cached) return cached;
  const sample = norm === "s8" ? SAMPLES[1] ?? SAMPLES[0] : SAMPLES[0];
  const { createRunner, createSession } = load(path.join(process.cwd(), "workflow", "runner.js"));
  const res = await createRunner({ mock: true }).runTurn(
    createSession(),
    `${sample.input.title}. 문제: ${sample.input.problem} 정답 ${sample.answer}`,
  );
  const plan: Plan = res?.data?.plans?.[0];
  if (!plan?.steps?.length) throw new Error("시연용 과제 단계표를 준비하지 못했습니다.");
  const fixture = { plan, title: sample.input.title, problem: sample.input.problem };
  demoPlanCache.set(norm, fixture);
  return fixture;
}

async function callLiveChatbot(chatbotId: string, messages: Msg[], key: string): Promise<string> {
  const id = encodeURIComponent(chatbotId);
  const res = await fetch(`${getBase()}/chatbots/${id}/chat/completions/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ messages, stream: false }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text.slice(0, 180);
    try {
      const parsed = JSON.parse(text);
      detail = parsed?.error?.message || parsed?.detail?.message || parsed?.message || detail;
    } catch {
      /* 그대로 */
    }
    const hint =
      res.status === 403
        ? " 스튜디오 › 공유 › API 탭에서 API 호출 스위치를 켜 주세요."
        : res.status === 404
          ? " 챗봇 ID를 확인해 주세요."
          : "";
    throw new Error(`SNOWCHAT 챗봇 호출 실패 (${res.status}).${hint}${detail ? ` (${detail})` : ""}`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  const out = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((c: { text?: string }) => c?.text ?? "").join("")
      : "";
  if (!out.trim()) throw new Error("SNOWCHAT 챗봇이 빈 응답을 보냈습니다.");
  return out.trim();
}

export async function POST(req: Request) {
  const code = process.env.TUTORLAB_ACCESS_CODE;
  if (code && req.headers.get("x-access-code") !== code) {
    return NextResponse.json({ error: "접속 코드가 필요합니다." }, { status: 401 });
  }
  try {
    const body = (await req.json()) as { bot?: string; demo?: string; messages?: Msg[] };
    const messages = (Array.isArray(body.messages) ? body.messages : [])
      .filter((m): m is Msg => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string" && !!m.content.trim())
      .slice(-40);
    if (!messages.length) {
      return NextResponse.json({ error: "보낼 메시지가 없습니다." }, { status: 400 });
    }

    const botId = body.bot ? parseStudioChatbotId(body.bot) : null;
    const key = getKey();
    const useLive = Boolean(botId && key);
    let answer = "";
    let botScope = botId || (body.demo?.toLowerCase() === "s8" ? "demo-s8" : "demo-s7");
    let problem: string | undefined;
    let title: string | undefined;

    if (useLive && botId) {
      answer = await callLiveChatbot(botId, messages, key);
      botScope = botId;
    } else {
      const fixture = await getDemoFixture(body.demo || "s7");
      answer = mockPlanTutor(fixture.plan, messages);
      problem = fixture.problem;
      title = fixture.title;
    }

    const table = extractRecordTable(answer);
    const signed = table ? signRecordTable(table, botScope) : null;

    return NextResponse.json({
      answer,
      signedRecord: signed?.signedText ?? null,
      verificationCode: signed?.code ?? null,
      mock: !useLive,
      botScope,
      ...(problem ? { problem } : {}),
      ...(title ? { title } : {}),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "학습 튜터 호출 중 오류가 발생했습니다." },
      { status: 500 },
    );
  }
}
