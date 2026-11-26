// SNOWCHAT API Gateway(OpenAI 호환) 호출. 서버에서만 import 한다.
const BASE = (process.env.SNOWCHAT_BASE_URL || "https://factchat-cloud.mindlogic.ai/v1/gateway").replace(/\/+$/, "");
const KEY = process.env.SNOWCHAT_API_KEY || "";

export const MODEL_FAST = process.env.MODEL_FAST || "claude-haiku-5-5";
export const MODEL_DEEP = process.env.MODEL_DEEP || "claude-sonnet-5-5";
export const isMock = () => !KEY;

type Msg = { role: "system" | "user" | "assistant"; content: string };

export async function chat(opts: { model: string; messages: Msg[]; maxTokens?: number; temperature?: number }): Promise<string> {
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    max_tokens: opts.maxTokens ?? 8000,
    temperature: opts.temperature ?? 0,
  };
  let res = await post(body);
  if (res.status === 400) {
    // 일부 모델은 temperature를 받지 않는다. 빼고 한 번 더 시도한다.
    delete body.temperature;
    res = await post(body);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`API Gateway ${res.status}: ${text.slice(0, 300)}`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (data?.choices?.[0]?.finish_reason === "length") {
    throw new Error("모델 응답이 길이 제한으로 잘렸습니다. 다시 시도해 주세요.");
  }
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((c: { text?: string }) => c.text ?? "").join("");
  throw new Error("API Gateway 응답에 content가 없습니다.");
}

// 스튜디오에서 만든 챗봇을 그대로 호출한다(챗봇의 지침·지식 파일·도구가 적용됨). 챗봇의 '공유 > API' 스위치가 켜져 있어야 한다.
export async function chatbotChat(chatbotId: string, messages: { role: "user" | "assistant"; content: string }[]): Promise<string> {
  const id = encodeURIComponent(chatbotId.trim());
  const res = await fetch(`${BASE}/chatbots/${id}/chat/completions/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ messages, stream: false }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const hint = res.status === 403 ? " 챗봇의 공유 > API 탭에서 'API로 이 챗봇 호출하기'를 켜 주세요." : res.status === 404 ? " 챗봇 ID를 확인해 주세요(스튜디오 주소의 숫자)." : "";
    throw new Error(`SNOWCHAT 챗봇 API ${res.status}.${hint} ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  return typeof content === "string" ? content : Array.isArray(content) ? content.map((c: { text?: string }) => c.text ?? "").join("") : "";
}

function post(body: unknown) {
  return fetch(`${BASE}/chat/completions/`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
}

// 모델이 JSON 앞뒤에 말을 붙이거나 코드 펜스를 씌워도 본문만 꺼낸다.
export function parseJson<T>(text: string): T {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("모델 응답에서 JSON을 찾지 못했습니다.");
  return JSON.parse(text.slice(start, end + 1)) as T;
}

export async function chatJson<T>(opts: Parameters<typeof chat>[0]): Promise<T> {
  const first = await chat(opts);
  try {
    return parseJson<T>(first);
  } catch {
    const retry = await chat({
      ...opts,
      messages: [
        ...opts.messages,
        { role: "assistant", content: first },
        { role: "user", content: "방금 출력은 JSON으로 읽을 수 없었다. 설명 없이 올바른 JSON만 다시 출력하라." },
      ],
    });
    return parseJson<T>(retry);
  }
}
