// e2e 실행 결과(test-results/v3-*.json)를 시연용 파일(public/demo/<이름>.json)로 바꾼다.
// 사용: npx tsx scripts/make-demo.mjs <결과 JSON 경로> <샘플 번호> <출력 이름>
import { mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { SAMPLES } from "../lib/samples.ts";

const [src, idx, name] = process.argv.slice(2);
const d = JSON.parse(readFileSync(src, "utf8"));
const at = new Date(statSync(src).mtime).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
mkdirSync("public/demo", { recursive: true });
const out = {
  at,
  input: SAMPLES[Number(idx)].input,
  config: d.config,
  design: d.design,
  scenarios: d.scenarios,
  runs: { designed: d.runs.designed, template: d.runs.template, oneline: d.runs.oneline },
};
writeFileSync(`public/demo/${name}.json`, JSON.stringify(out));
console.log(`public/demo/${name}.json`, at, out.runs.designed.length, "scenarios");
