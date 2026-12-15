// 학생이 낸 풀이 기록 표의 검증코드(HMAC)를 확인한다. 받은 내용은 저장하거나 로그로 남기지 않는다.
import { NextResponse } from "next/server";
import { verifySignedRecords } from "@/lib/record-signature";

export const runtime = "nodejs";

const MAX_TEXT = 500_000;

export async function POST(req: Request) {
  const code = process.env.TUTORLAB_ACCESS_CODE;
  if (code && req.headers.get("x-access-code") !== code) {
    return NextResponse.json({ error: "접속 코드가 필요합니다." }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON 본문을 읽지 못했습니다." }, { status: 400 });
  }
  const text = (body as { text?: unknown } | null)?.text;
  if (typeof text !== "string") {
    return NextResponse.json({ error: "text(문자열)에 풀이 기록을 넣어 주세요." }, { status: 400 });
  }
  if (text.length > MAX_TEXT) {
    return NextResponse.json({ error: `풀이 기록이 너무 깁니다. ${MAX_TEXT.toLocaleString("ko-KR")}자 이내로 나눠 올려 주세요.` }, { status: 413 });
  }
  return NextResponse.json(verifySignedRecords(text));
}
