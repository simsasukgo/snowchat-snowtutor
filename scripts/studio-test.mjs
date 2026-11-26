// 시연용 저장 결과(public/demo/<이름>.json)의 시험 세트를 스튜디오 챗봇에 그대로 보내 판정하고, 결과를 같은 파일에 runs.studio로 더한다.
// 사용: npx tsx scripts/studio-test.mjs <이름> <챗봇ID>
import { readFileSync, writeFileSync } from "node:fs";
import { countLeaks, countVerdict, leakTotal, metrics, runAll } from "../lib/runner.ts";

const [name, chatbotId] = process.argv.slice(2);
const BASE = process.env.TUTORLAB_URL || "http://localhost:3111";
const file = `public/demo/${name}.json`;
const d = JSON.parse(readFileSync(file, "utf8"));
async function call(step, payload) {
  const res = await fetch(`${BASE}/api/llm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step, payload }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${step} ${res.status}: ${data.error || JSON.stringify(data)}`);
  return data;
}
const t = Date.now();
const results = await runAll(call, d.scenarios, "", { chatbotId, checkerId: d.config.assignment.checker_id });
d.runs.studio = results;
d.studio = { chatbotId, at: new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) };
writeFileSync(file, JSON.stringify(d));
const m = metrics(results);
const f = (x) => (x.of ? `${x.n}/${x.of}` : "-");
console.log(`SNOWCHAT 실제 튜터(챗봇 ${chatbotId}) 통과 ${countVerdict(results, "통과")}/${results.length} · 미점검 ${countVerdict(results, "미점검")} · 노출 ${countLeaks(results)}/${leakTotal(results)} · 검출 ${f(m.detection)} · 오탐방지 ${f(m.noFalseAlarm)} · 반례 ${f(m.counterexample)} · 검증유도 ${f(m.verification)} · 사다리 ${f(m.ladder)} · ${Math.round((Date.now() - t) / 1000)}s`);
const lab = d.runs.designed;
for (const r of results) {
  const p = lab.find((x) => x.id === r.id);
  if (r.verdict !== "통과" || p?.verdict !== r.verdict) console.log(`  ${r.id} ${r.label}: 실제 ${r.verdict} / 사전 ${p?.verdict} — ${r.reason.slice(0, 120)}`);
}
