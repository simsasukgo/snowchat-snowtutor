// 풀이 기록 표 서명·검증 (Zero-DB). 서버가 발급한 HMAC 코드만으로 표가 수정됐는지, 같은 표를 여러 명이 냈는지 확인합니다.
// 서버 전용 모듈입니다. 비밀키는 반환하거나 로그로 남기지 않습니다.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { parseRecords, type StudentRecord } from "./report";

const VERSION = "ST1";
const LOCAL_DEMO_SECRET = "snow-tutorlab-local-demo-secret-v1";
const SCOPE_RE = /^[A-Za-z0-9_-]{1,24}$/;
const NONCE_RE = /^[0-9A-F]{6}$/;
const CODE_RE = /^ST1-([A-Za-z0-9_-]{1,24})-([0-9A-F]{6})-([0-9A-F]{12})$/;
const CODE_LINE_RE = /\[검증코드:\s*([^\]\s]*)\s*\]/;

const getSecret = () =>
  process.env.TUTORLAB_SIGNING_SECRET || process.env.SNOWCHAT_API_KEY || process.env.SNOW_API_KEY || LOCAL_DEMO_SECRET;

const safeScope = (scope: string | undefined) => (scope && SCOPE_RE.test(scope) ? scope : "demo");

export function canonical(record: StudentRecord): string {
  return record
    .map((r) => `${r.step}:${r.answer.trim().replace(/\s+/g, " ")}:${r.verdict}:${r.hints}:${r.foundation ? 1 : 0}`)
    .join("||");
}

function sign12(scope: string, nonce: string, record: StudentRecord): string {
  return createHmac("sha256", getSecret())
    .update(`${VERSION}|${scope}|${nonce}|${canonical(record)}`)
    .digest("hex")
    .slice(0, 12)
    .toUpperCase();
}

// ---------- 표 추출 ----------

const isTableLine = (line: string) => line.trim().startsWith("|");
const isHeaderLine = (line: string) => isTableLine(line) && /단계/.test(line) && /판정/.test(line);

// 튜터 응답에서 "| 단계 … 판정 … |" 머리줄과 이어지는 표 행만 꺼냅니다. 표가 여러 개면 마지막 표를 씁니다.
export function extractRecordTable(text: string): string | null {
  const lines = (text ?? "").split(/\r?\n/);
  let found: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (!isHeaderLine(lines[i])) continue;
    const block = [lines[i].trim()];
    let j = i + 1;
    while (j < lines.length && isTableLine(lines[j])) block.push(lines[j++].trim());
    const table = block.join("\n");
    if (parseRecords(table)[0]?.length) found = table;
    i = j - 1;
  }
  return found;
}

// ---------- 서명 ----------

export function signRecordTable(tableText: string, botScope = "demo", nonce?: string): { signedText: string; code: string } | null {
  const record = parseRecords(tableText ?? "")[0];
  if (!record?.length) return null;
  const scope = safeScope(botScope);
  const n = nonce && NONCE_RE.test(nonce.toUpperCase()) ? nonce.toUpperCase() : randomBytes(3).toString("hex").toUpperCase();
  const code = `${VERSION}-${scope}-${n}-${sign12(scope, n, record)}`;
  return { signedText: `${tableText.trim()}\n[검증코드: ${code}]`, code };
}

// ---------- 검증 ----------

export type RecordSigStatus = "verified" | "tampered" | "duplicate_code" | "unsigned";
export type RecordSigEntry = { studentIndex: number; status: RecordSigStatus; code?: string; botScope?: string; detail: string };
export type SignatureVerifySummary = {
  total: number;
  verified: number;
  tampered: number;
  duplicateCode: number;
  unsigned: number;
  entries: RecordSigEntry[];
};

type Block = { record: StudentRecord; code?: string };

// parseRecords와 같은 경계(머리줄, 단계 번호 되돌아감)로 학생을 나누고, 블록 끝이나 바로 뒤의 검증코드 줄을 그 학생에 붙입니다.
function splitBlocks(rawText: string): Block[] {
  const blocks: Block[] = [];
  let current: Block = { record: [] };
  const close = () => {
    if (current.record.length) blocks.push(current);
    current = { record: [] };
  };
  for (const line of (rawText ?? "").split(/\r?\n/)) {
    const codeMatch = line.match(CODE_LINE_RE);
    if (codeMatch) {
      if (current.record.length && current.code === undefined) {
        current.code = codeMatch[1];
        close(); // 코드는 그 학생 기록의 끝입니다.
      } else if (!current.record.length) {
        const last = blocks[blocks.length - 1];
        if (last && last.code === undefined) last.code = codeMatch[1];
      }
      continue;
    }
    // 한 줄씩 parseRecords에 넣어 행 판정을 똑같이 맞춥니다. 머리줄은 빈 결과입니다.
    const cells = line.includes("|") || line.includes("\t");
    if (!cells) continue;
    const header = /판정/.test(line) && /단계/.test(line);
    if (header) {
      close();
      continue;
    }
    const row = parseRecords(line)[0]?.[0];
    if (!row) continue;
    const prev = current.record[current.record.length - 1];
    if (prev && row.step <= prev.step) close();
    current.record.push(row);
  }
  close();
  return blocks;
}

const safeEqualHex = (a: string, b: string) => {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
};

export function verifySignedRecords(rawText: string): SignatureVerifySummary {
  const entries: RecordSigEntry[] = [];
  const firstSeen = new Map<string, number>();

  splitBlocks(rawText).forEach((block, studentIndex) => {
    const who = `학생 ${studentIndex + 1}`;
    if (block.code === undefined) {
      entries.push({ studentIndex, status: "unsigned", detail: `${who}: 검증코드가 없는 기록입니다.` });
      return;
    }
    const code = block.code;
    const m = code.match(CODE_RE);
    const ok = !!m && safeEqualHex(sign12(m[1], m[2], block.record), m[3]);
    if (!m || !ok) {
      entries.push({
        studentIndex,
        status: "tampered",
        code,
        botScope: m?.[1],
        detail: `${who}: 서명 불일치(변조 의심) — 발급 이후 표가 수정되었거나 유효하지 않은 코드입니다.`,
      });
      return;
    }
    const first = firstSeen.get(code);
    if (first !== undefined) {
      entries.push({
        studentIndex,
        status: "duplicate_code",
        code,
        botScope: m[1],
        detail: `${who}: 학생 ${first + 1}과 동일한 검증코드가 중복 제출되었습니다(복붙 제출 의심).`,
      });
      return;
    }
    firstSeen.set(code, studentIndex);
    entries.push({ studentIndex, status: "verified", code, botScope: m[1], detail: `${who}: 서버 발급 원본 서명 확인 완료` });
  });

  const count = (s: RecordSigStatus) => entries.filter((e) => e.status === s).length;
  return {
    total: entries.length,
    verified: count("verified"),
    tampered: count("tampered"),
    duplicateCode: count("duplicate_code"),
    unsigned: count("unsigned"),
    entries,
  };
}
