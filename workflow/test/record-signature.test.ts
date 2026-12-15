// 풀이 기록 HMAC 서명·검증 (가상 기록, 테스트 전용 비밀키)
// 실행: npx tsx --test workflow/test/record-signature.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.TUTORLAB_SIGNING_SECRET = "test-only-signing-secret";

import { extractRecordTable, signRecordTable, verifySignedRecords } from "../../lib/record-signature";
import { POST as verifyRoute } from "../../app/api/verify-records/route";

const TABLE = [
  "| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |",
  "|---|---|---|---|",
  "| 1 | 다시 정렬 | 통과 | 0 |",
  "| 2 | 5 → 4 (기초 질문 거침) | 통과 | 1 |",
  "| 3 | 3, 1 | 통과 | 0 |",
  "| 4 | [1, 3, 4, 5, 8] | 미통과 | 2 |",
].join("\n");

const OTHER = [
  "| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |",
  "|---|---|---|---|",
  "| 1 | 각 부분을 다시 퀵소트 | 통과 | 0 |",
  "| 2 | 4 | 통과 | 0 |",
].join("\n");

const UNSIGNED = [
  "| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |",
  "|---|---|---|---|",
  "| 1 | 재귀로 다시 정렬 | 통과 | 1 |",
  "| 2 | 4 | 통과 | 0 |",
].join("\n");

const signed = (table = TABLE, scope = "bot-60159", nonce = "A1B2C3") => signRecordTable(table, scope, nonce)!;

test("extractRecordTable: 응답 속 풀이 기록 표만 꺼낸다", () => {
  const reply = `[1번 문제 · 기록]\n지금까지의 풀이 기록이에요.\n\n${TABLE}\n\n이 표를 그대로 제출하세요.`;
  assert.equal(extractRecordTable(reply), TABLE);
  assert.equal(extractRecordTable("표가 없는 응답이에요."), null);
  assert.equal(extractRecordTable("| 단계 | 판정 |\n|---|---|"), null);
});

test("signRecordTable: 코드 형식·scope 정규화·빈 표", () => {
  const s = signed();
  assert.match(s.code, /^ST1-bot-60159-A1B2C3-[0-9A-F]{12}$/);
  assert.equal(s.signedText, `${TABLE}\n[검증코드: ${s.code}]`);
  assert.match(signRecordTable(TABLE, "잘못된 scope!")!.code, /^ST1-demo-[0-9A-F]{6}-[0-9A-F]{12}$/);
  assert.match(signRecordTable(TABLE)!.code, /^ST1-demo-/);
  assert.equal(signRecordTable("기록 없음"), null);
  // 같은 표·같은 nonce면 같은 코드, nonce가 다르면 다른 코드
  assert.equal(signed().code, s.code);
  assert.notEqual(signed(TABLE, "bot-60159", "000001").code, s.code);
});

test("정상 서명은 공백·탭이 조금 달라도 verified", () => {
  const s = signed();
  assert.deepEqual(
    verifySignedRecords(s.signedText).entries.map((e) => e.status),
    ["verified"],
  );
  const messy = s.signedText
    .replace("| 1 | 다시 정렬 |", "|1|  다시   정렬\t|")
    .replace("| 3 | 3, 1 |", "| 3 |   3,  1 |");
  const r = verifySignedRecords(`앞에 붙은 설명 문장\n\n${messy}\n`);
  assert.equal(r.verified, 1);
  assert.equal(r.entries[0].botScope, "bot-60159");
  assert.equal(r.entries[0].detail, "학생 1: 서버 발급 원본 서명 확인 완료");
});

test("1글자 조작 4종은 모두 tampered", () => {
  const s = signed().signedText;
  const edits: [string, string][] = [
    ["| 통과 | 1 |", "| 통과 | 0 |"], // 힌트 수 1 → 0
    ["| 3, 1 |", "| 3, 2 |"], // 답 변경
    ["| 미통과 | 2 |", "| 통과 | 2 |"], // 미통과 → 통과
    [" (기초 질문 거침)", ""], // 기초 질문 흔적 삭제
  ];
  for (const [from, to] of edits) {
    assert.ok(s.includes(from), from);
    const r = verifySignedRecords(s.replace(from, to));
    assert.equal(r.tampered, 1, `${from} → ${to}`);
    assert.equal(r.entries[0].detail, "학생 1: 서명 불일치(변조 의심) — 발급 이후 표가 수정되었거나 유효하지 않은 코드입니다.");
  }
});

test("가짜·형식 오류 코드는 tampered", () => {
  const fake = verifySignedRecords(`${TABLE}\n[검증코드: ST1-12345-AAAAAA-BBBBBBBBBBBB]`);
  assert.deepEqual([fake.total, fake.tampered], [1, 1]);
  assert.equal(fake.entries[0].code, "ST1-12345-AAAAAA-BBBBBBBBBBBB");
  const bad = verifySignedRecords(`${TABLE}\n[검증코드: 아무거나]`);
  assert.equal(bad.tampered, 1);
  assert.equal(bad.entries[0].botScope, undefined);
});

test("같은 서명 표 2번 제출 → verified 1, duplicate_code 1", () => {
  const s = signed().signedText;
  const r = verifySignedRecords(`${s}\n\n${s}`);
  assert.deepEqual(r.entries.map((e) => e.status), ["verified", "duplicate_code"]);
  assert.equal(r.entries[1].detail, "학생 2: 학생 1과 동일한 검증코드가 중복 제출되었습니다(복붙 제출 의심).");
});

test("서명 없는 SNOWCHAT 표는 unsigned", () => {
  const r = verifySignedRecords(UNSIGNED);
  assert.deepEqual([r.total, r.unsigned], [1, 1]);
  assert.equal(verifySignedRecords("").total, 0);
});

test("혼합 입력 집계 (머리줄 없는 붙여넣기·코드 다음 줄 포함)", () => {
  const a = signed().signedText;
  const b = signed(OTHER, "bot-60159", "0F0F0F").signedText;
  const tampered = b.replace("| 2 | 4 |", "| 2 | 5 |");
  // 머리줄 없이 이어 붙인 표: 단계 번호가 되돌아가면 다음 학생
  const headless = "| 1 | 다시 정렬 | 통과 | 0 |\n| 2 | 4 | 통과 | 0 |";
  const text = [a, UNSIGNED, tampered, a, headless, b].join("\n\n");
  const r = verifySignedRecords(text);
  assert.deepEqual(
    r.entries.map((e) => e.status),
    ["verified", "unsigned", "tampered", "duplicate_code", "unsigned", "verified"],
  );
  assert.deepEqual(
    { total: r.total, verified: r.verified, tampered: r.tampered, duplicateCode: r.duplicateCode, unsigned: r.unsigned },
    { total: 6, verified: 2, tampered: 1, duplicateCode: 1, unsigned: 2 },
  );
  assert.deepEqual(r.entries.map((e) => e.studentIndex), [0, 1, 2, 3, 4, 5]);
  assert.match(r.entries[3].detail, /학생 4: 학생 1과 동일한/);
});

test("검증 API: 접속 코드·입력 검사·결과", async () => {
  const call = (body: unknown, headers: Record<string, string> = {}) =>
    verifyRoute(new Request("http://localhost/api/verify-records", { method: "POST", headers, body: JSON.stringify(body) }));
  const prev = process.env.TUTORLAB_ACCESS_CODE;
  try {
    process.env.TUTORLAB_ACCESS_CODE = "test-access";
    assert.equal((await call({ text: "" })).status, 401);
    const ok = await call({ text: signed().signedText }, { "x-access-code": "test-access" });
    assert.equal(ok.status, 200);
    const json = await ok.json();
    assert.equal(json.verified, 1);
    assert.ok(!JSON.stringify(json).includes("test-only-signing-secret"));
    delete process.env.TUTORLAB_ACCESS_CODE;
    assert.equal((await call({ text: 1 })).status, 400);
    assert.equal((await call({ text: "a".repeat(500_001) })).status, 413);
  } finally {
    if (prev === undefined) delete process.env.TUTORLAB_ACCESS_CODE;
    else process.env.TUTORLAB_ACCESS_CODE = prev;
  }
});
