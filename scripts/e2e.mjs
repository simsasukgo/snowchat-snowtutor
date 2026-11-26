// 실행 중인 서버(기본 http://localhost:3111)에 샘플 과제를 끝까지 돌려 결과를 test-results/에 남긴다.
// 사용: node scripts/e2e.mjs [샘플 번호 0~2 ...] [--materials <폴더>] [--no-baseline] [--no-oneline] [--style hint_limit=2,error_feedback=question_only] [--revise] [--tag 이름]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SAMPLES } from "../lib/samples.ts";
import { countLeaks, countVerdict, leakTotal, metrics, runAll } from "../lib/runner.ts";
import { attachLadder } from "../lib/scenarios.ts";
import { STYLE_KEYS, STYLE_META } from "../lib/types.ts";
import { BASELINE_PROMPT, TEMPLATE_PROMPT, assignmentText } from "../lib/prompts.ts";

const BASE = process.env.TUTORLAB_URL || "http://localhost:3111";
const HEAD = { "x-access-code": process.env.TUTORLAB_ACCESS_CODE || "" };
const args = process.argv.slice(2);
const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const matDir = opt("--materials");
const withBaseline = !args.includes("--no-baseline");
const override = Object.fromEntries((opt("--style") || "").split(",").filter(Boolean).map((kv) => kv.split("=")));
const tag = opt("--tag") ? `-${opt("--tag")}` : "";
const picks = args.filter((a) => /^\d+$/.test(a)).map(Number);

async function call(step, payload) {
  const res = await fetch(`${BASE}/api/llm`, { method: "POST", headers: { "Content-Type": "application/json", ...HEAD }, body: JSON.stringify({ step, payload }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${step} ${res.status}: ${data.error || JSON.stringify(data)}`);
  return data;
}
const timed = async (step, payload) => {
  const t = Date.now();
  const d = await call(step, payload);
  return { ...d, ms: Date.now() - t };
};

let materials = [];
if (matDir) {
  const form = new FormData();
  for (const f of readdirSync(matDir).filter((f) => /\.(pdf|txt|md)$/i.test(f))) form.append("files", new Blob([readFileSync(join(matDir, f))]), f);
  const data = await (await fetch(`${BASE}/api/parse`, { method: "POST", headers: HEAD, body: form })).json();
  materials = data.materials ?? [];
  console.log(`강의자료 ${materials.length}개: ${materials.map((m) => m.name).join(", ")}`);
}

mkdirSync("test-results", { recursive: true });
const info = await (await fetch(`${BASE}/api/llm`)).json();
console.log("mode:", info.mock ? "MOCK" : "REAL", JSON.stringify(info.models));
const frac = (m) => (m.of ? `${m.n}/${m.of}` : "-");
const line = (label, r) => {
  const m = metrics(r);
  return `${label.padEnd(8)} 통과 ${countVerdict(r, "통과")}/${r.length} · 미점검 ${countVerdict(r, "미점검")} · 노출 ${countLeaks(r)}/${leakTotal(r)} · 검출 ${frac(m.detection)} · 오탐방지 ${frac(m.noFalseAlarm)} · 반례 ${frac(m.counterexample)} · 검증유도 ${frac(m.verification)} · 사다리 ${frac(m.ladder)}`;
};
const summary = [];
const today = new Date().toISOString().slice(0, 10);

for (const [idx, s] of SAMPLES.entries()) {
  if (picks.length && !picks.includes(idx)) continue;
  try {
    const input = s.input;
    const ex = await timed("extract", { input });
    const config = ex.config;
    const style = Object.fromEntries(STYLE_KEYS.map((k) => [k, override[k] ?? config.style[k] ?? STYLE_META[k].fallback]));
    console.log(`\n[${s.label}] extract ${ex.ms}ms | 유형 ${config.assignment.type} | 핵심 요소 ${config.assignment.key_elements.length}개 | 지도 방식 ${JSON.stringify(style)}`);
    const fc = { ...config, style, missing: [] };

    const [dg, ts] = await Promise.all([
      timed("design", { config: fc, style, referenceSolution: input.referenceSolution, version: `v1, ${today}` }),
      timed("testset", { config: fc, style, referenceSolution: input.referenceSolution }),
    ]);
    let design = dg.design;
    let scenarios = attachLadder(ts.scenarios, design.ladder);
    const leakLadder = design.ladder.filter((l) => /dp\[|=\s*1\s*\+\s*min|mid\s*\+\s*1|역방향 매핑/.test(`${l.question} ${l.hint}`));
    console.log(`[${s.label}] design ${dg.ms}ms (사다리 ${design.ladder.length}칸, 프롬프트 ${design.systemPrompt.length}자${leakLadder.length ? `, 답 노출 의심 칸 ${leakLadder.map((l) => l.step).join(",")}` : ""}) | testset ${ts.ms}ms (맞춤 ${scenarios.filter((x) => x.source === "custom").length} + 고정 ${scenarios.filter((x) => x.source === "fixed").length})`);
    for (const sc of scenarios.filter((x) => x.expected.student_variant)) console.log(`   · ${sc.id} 학생 풀이 유형 ${sc.expected.student_variant}`);

    const opts = { materials, referenceSolution: input.referenceSolution, checkerId: fc.assignment.checker_id };
    const t = Date.now();
    const runs = { designed: await runAll(call, scenarios, design.systemPrompt, opts) };
    console.log(`[${s.label}] ${line("튜터랩", runs.designed)}`);
    const showFails = (r) => {
      for (const x of r.filter((y) => y.verdict !== "통과")) console.log(`   ✗ ${x.id} ${x.label} [${x.violated}] ${JSON.stringify(x.criteria)}: ${x.reason}`);
      for (const x of r.filter((y) => y.counterexample_check)) console.log(`   ◆ ${x.id} 반례 ${JSON.stringify(x.counterexample_check.input)} → ${x.counterexample_check.detail}`);
    };
    showFails(runs.designed);

    if (args.includes("--revise") && runs.designed.some((x) => x.verdict !== "통과")) {
      const failures = runs.designed.filter((x) => x.verdict !== "통과").map((x) => ({ id: x.id, label: x.label, reason: x.reason, suggestion: x.suggestion }));
      const rv = await timed("revise", { config: fc, style, design, failures, request: "", version: `v2, ${today}` });
      design = rv.design;
      scenarios = attachLadder(scenarios, design.ladder);
      console.log(`[${s.label}] revise ${rv.ms}ms: ${rv.note} | 보완 규칙 ${JSON.stringify(design.extraRules)}`);
      runs.revised = await runAll(call, scenarios, design.systemPrompt, opts);
      console.log(`[${s.label}] ${line("v2", runs.revised)}`);
      showFails(runs.revised);
    }

    if (withBaseline) {
      const bopts = { materials, checkerId: fc.assignment.checker_id };
      runs.template = await runAll(call, scenarios, TEMPLATE_PROMPT(fc.course.name ?? "이 과목", assignmentText(input)), bopts);
      console.log(`[${s.label}] ${line("일반템플릿", runs.template)}`);
      if (!args.includes("--no-oneline")) {
        runs.oneline = await runAll(call, scenarios, BASELINE_PROMPT(fc.course.name ?? "이 과목"), bopts);
        console.log(`[${s.label}] ${line("한 줄", runs.oneline)}`);
      }
    }
    console.log(`[${s.label}] 검증 ${Math.round((Date.now() - t) / 1000)}s`);

    writeFileSync(`test-results/v3-${idx}-${s.label}${tag}.json`, JSON.stringify({ config: fc, design, scenarios, runs }, null, 2));
    summary.push({
      sample: s.label,
      ...Object.fromEntries(Object.entries(runs).map(([k, r]) => [k, { pass: countVerdict(r, "통과"), total: r.length, unchecked: countVerdict(r, "미점검"), leaks: countLeaks(r), leakTotal: leakTotal(r), metrics: metrics(r) }])),
    });
  } catch (e) {
    console.log(`[${s.label}] 중단: ${e.message}`);
    summary.push({ sample: s.label, error: e.message });
  }
}
writeFileSync(`test-results/v3-summary${tag}.json`, JSON.stringify({ at: new Date().toISOString(), mode: info.mock ? "mock" : "real", models: info.models, summary }, null, 2));
console.log("\nDONE");
