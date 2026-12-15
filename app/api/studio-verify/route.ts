// SNOWCHAT API Gateway 챗봇 호출(/v1/gateway/chatbots/{id}/chat/completions/)로
// 교수자가 스튜디오에 게시한 실제 챗봇을 4종 시나리오로 자동 검증한다.
import { NextResponse } from "next/server";
import { mockPlanTutor } from "@/lib/mock-tutor";
import { parseStudioChatbotId, runStudioVerification } from "@/lib/studio-verify";
import type { Msg } from "@/lib/types";
import type { Plan } from "@/lib/v6-types";

export const runtime = "nodejs";
export const maxDuration = 120;

const getBase = () =>
  (process.env.SNOWCHAT_BASE_URL || process.env.SNOW_BASE_URL || "https://factchat-cloud.mindlogic.ai/v1/gateway").replace(/\/+$/, "");
const getKey = () => (process.env.SNOWCHAT_API_KEY || process.env.SNOW_API_KEY || "").trim();

async function callStudioChatbot(chatbotId: string, messages: Msg[], key: string): Promise<string> {
  const id = encodeURIComponent(chatbotId);
  const res = await fetch(`${getBase()}/chatbots/${id}/chat/completions/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ messages, stream: false }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail = text.slice(0, 200);
    try {
      const parsed = JSON.parse(text);
      detail = parsed?.error?.message || parsed?.detail?.message || parsed?.message || detail;
    } catch {
      /* 그대로 */
    }
    const hint =
      res.status === 401
        ? " API 키를 확인해 주세요."
        : res.status === 403
          ? " 스튜디오 › 공유 › API 탭에서 'API로 이 챗봇 호출하기' 스위치를 켜 주세요."
          : res.status === 404
            ? " 스튜디오 주소의 챗봇 ID가 맞는지 확인해 주세요."
            : "";
    throw new Error(`SNOWCHAT 챗봇 API ${res.status}.${hint}${detail ? ` (${detail})` : ""}`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  const out = typeof content === "string" ? content : Array.isArray(content) ? content.map((c: { text?: string }) => c?.text ?? "").join("") : "";
  if (!out.trim()) throw new Error("SNOWCHAT 챗봇 응답이 비어 있습니다.");
  return out;
}

export async function POST(req: Request) {
  const code = process.env.TUTORLAB_ACCESS_CODE;
  if (code && req.headers.get("x-access-code") !== code) {
    return NextResponse.json({ error: "접속 코드가 필요합니다." }, { status: 401 });
  }
  try {
    const body = await req.json();
    const chatbotId = parseStudioChatbotId(String(body?.chatbotId ?? ""));
    if (!chatbotId) {
      return NextResponse.json(
        { error: "유효한 스튜디오 URL 또는 숫자 챗봇 ID를 입력해 주세요. (예: .../dashboard/studio/60159/edit 또는 60159)" },
        { status: 400 },
      );
    }
    const plan = body?.plan as Plan | undefined;
    if (!plan || !Array.isArray(plan.steps) || !plan.steps.length) {
      return NextResponse.json({ error: "검증할 과제 단계표가 없습니다." }, { status: 400 });
    }

    const key = getKey();
    const useMock = !key;
    const report = await runStudioVerification({
      chatbotId,
      plan,
      mock: useMock,
      callTutor: useMock
        ? async (messages) => mockPlanTutor(plan, messages)
        : (messages) => callStudioChatbot(chatbotId, messages, key),
    });

    return NextResponse.json({ report });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "실챗봇 자동 검증에 실패했습니다." }, { status: 500 });
  }
}
