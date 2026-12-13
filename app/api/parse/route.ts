import { NextResponse } from "next/server";
import { extractText, getDocumentProxy } from "unpdf";
import type { Material } from "@/lib/types";

export const maxDuration = 60;
const MAX_FILE = 20 * 1024 * 1024;

// 강의자료(PDF·TXT·MD)를 쪽 단위 텍스트로 바꾼다. 파일은 저장하지 않는다.
export async function POST(req: Request) {
  const code = process.env.TUTORLAB_ACCESS_CODE;
  if (code && req.headers.get("x-access-code") !== code) {
    return NextResponse.json({ error: "접속 코드가 필요합니다." }, { status: 401 });
  }
  try {
    const form = await req.formData();
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    const materials: Material[] = [];
    const skipped: string[] = [];
    for (const file of files.slice(0, 12)) {
      if (file.size > MAX_FILE) {
        skipped.push(`${file.name}(20MB 초과)`);
        continue;
      }
      let pages: string[];
      if (/\.pdf$/i.test(file.name)) {
        const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
        const { text } = await extractText(pdf, { mergePages: false });
        pages = text.map((t) => t.replace(/[ \t]+\n/g, "\n").trim());
      } else if (/\.(txt|md)$/i.test(file.name)) {
        // 텍스트 파일은 약 1,500자씩 나눠 쪽으로 다룬다.
        const raw = await file.text();
        pages = raw.match(/[\s\S]{1,1500}(?=\n|$)/g) ?? [raw];
      } else {
        skipped.push(`${file.name}(PDF·TXT·MD만 지원)`);
        continue;
      }
      const chars = pages.reduce((n, p) => n + p.length, 0);
      const minChars = /\.pdf$/i.test(file.name) ? 15 : 5;
      if (chars < minChars) {
        skipped.push(`${file.name}(글자를 읽지 못함 — 이미지로 된 자료일 수 있음)`);
        continue;
      }
      materials.push({ name: file.name.replace(/\.(pdf|txt|md)$/i, ""), pages, chars });
    }
    return NextResponse.json({ materials, skipped });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "파일을 읽지 못했습니다." }, { status: 500 });
  }
}
