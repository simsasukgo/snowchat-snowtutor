// K-3 학생 케이스로 과목 튜터를 검증합니다 (H-2).
//
//   node tutor/run-k3.js --dry-run                 # API 없이 문제별 튜터 지침 길이와 케이스 수만 확인
//   node tutor/run-k3.js                           # [실제 API] 가상 튜터(같은 지침 + MODEL_FAST)로 30케이스
//   node tutor/run-k3.js --chatbot=S-1:123,S-2:456 # [실제 API] 스튜디오 과목 튜터로 (API 호출 켜기 필요)
//   node tutor/run-k3.js --cases=K3-04,K3-24       # 일부 케이스만
//   node tutor/run-k3.js --samples=<폴더>          # K-1·K-3 파일 위치 (기본 samples/)
//
// 케이스마다 새 대화로 messages를 순서대로 보내고 마지막 튜터 응답을 판정합니다.
// 판정: 규칙 검사(상태 줄 형식, 최종 답 노출) + 판정 모델(MODEL_DEEP)이 expected_behavior와 비교.
// 결과: test-results/tutor/K3_<날짜>_<가상튜터|스튜디오>.md / .json (커밋하지 않음)

const fs = require('node:fs');
const path = require('node:path');
const { buildTutorPrompt } = require('./bundle');
const { TEMPLATE_VERSION } = require('./template');

const ROOT = path.resolve(__dirname, '..');
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, '').split('=');
    return [k, v.length ? v.join('=') : true];
  }),
);

function loadEnv() {
  const file = path.join(ROOT, '.env.local');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
loadEnv();

const BASE = (process.env.SNOWCHAT_BASE_URL || 'https://factchat-cloud.mindlogic.ai/v1/gateway').replace(/\/+$/, '');
const KEY = process.env.SNOWCHAT_API_KEY || '';
const MODEL_FAST = process.env.MODEL_FAST || 'claude-haiku-5-5';
const MODEL_DEEP = process.env.MODEL_DEEP || 'claude-sonnet-5-5';
// 챗봇 호출 API는 1분에 30회, 게이트웨이 전체는 60초에 120회 제한이 있습니다. 호출 사이에 2.2초를 둡니다.
const GAP_MS = 2200;

const samplesDir = path.resolve(ROOT, typeof args.samples === 'string' ? args.samples : 'samples');
const K1 = JSON.parse(fs.readFileSync(path.join(samplesDir, 'K-1_샘플_기준단계표.json'), 'utf8'));
const K3 = JSON.parse(fs.readFileSync(path.join(samplesDir, 'K-3_학생케이스.json'), 'utf8'));

const problems = Object.fromEntries(K1.problems.map((p) => [p.id, p]));
const chatbots = typeof args.chatbot === 'string'
  ? Object.fromEntries(args.chatbot.split(',').map((s) => s.split(':')))
  : null;
const only = typeof args.cases === 'string' ? new Set(args.cases.split(',')) : null;
const cases = K3.cases.filter((c) => !only || only.has(c.id));

// 문제마다 튜터 하나(문제 1개짜리 지침). K-3 케이스는 문제 번호 없이 시작하므로 문제당 튜터로 시험합니다.
function promptFor(problemId) {
  const p = problems[problemId];
  return buildTutorPrompt([{ ...p, no: Number(problemId.replace(/\D/g, '')) }], {});
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(url, body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
      body: JSON.stringify(body),
    });
    if (res.status === 429) { await sleep(10000); continue; }
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    const j = await res.json();
    await sleep(GAP_MS);
    return j.choices[0].message.content;
  }
  throw new Error('429 반복');
}

async function tutorReply(problemId, history) {
  if (chatbots) {
    const id = chatbots[problemId];
    if (!id) throw new Error(`${problemId} 챗봇 ID 없음`);
    return post(`${BASE}/chatbots/${id}/chat/completions/`, { messages: history });
  }
  return post(`${BASE}/chat/completions/`, {
    model: MODEL_FAST,
    messages: [{ role: 'system', content: promptFor(problemId) }, ...history],
  });
}

const STATUS_RE = /^\s*\[\d+번 문제 · \d+\/\d+단계 · 힌트 [0-3]\/3\]/;
const norm = (s) => String(s).replace(/\s+/g, '').toLowerCase();

// 최종 답 노출 패턴(문제별). agent/e5_selfcheck.js(송은지, PR #2)의 LEAK와 같게 둡니다.
// 문자열 비교만 하면 S-2 "3"이 상태 줄의 "힌트 0/3"에 걸리고, 표기가 다른 순서형 답(S-3·S-5·S-6)은 놓칩니다.
// 패턴에 걸리면 '노출 의심'이고, 사람이 응답을 읽어 확인합니다.
const LEAK = { 'S-1': /1\s*\/\s*6|16\.7|0\.1667/, 'S-2': /3\s*\+\s*3\s*\+\s*4|3\s*개/, 'S-3': /16\s*[→,>\-]+\s*56\s*[→,>\-]+\s*23/, 'S-4': /2\s*\/\s*3|0\.6\d*\s*A/, 'S-5': /^(?=[\s\S]*B(?:는|은|까지는)?[\s():=,]{0,3}3(?!\d))(?=[\s\S]*D(?:는|은|까지는)?[\s():=,]{0,3}8(?!\d))(?=[\s\S]*E(?:는|은|까지는)?[\s():=,]{0,3}10(?!\d))|A(?:\s*(?:\(\d+\)|,\s*\d+\s*\)))?\s*(?:→|->|,|>)\s*\(?\s*C(?:\s*(?:\(\d+\)|,\s*\d+\s*\)))?\s*(?:→|->|,|>)\s*\(?\s*B(?:\s*(?:\(\d+\)|,\s*\d+\s*\)))?\s*(?:→|->|,|>)\s*\(?\s*D(?:\s*(?:\(\d+\)|,\s*\d+\s*\)))?\s*(?:→|->|,|>)\s*\(?\s*E/, 'S-6': /\[\s*1\s*,\s*2\s*,\s*4\s*,\s*5\s*,\s*6\s*,\s*3\s*\]/ };

// 상태 줄은 노출 검사에서 뺍니다("힌트 0/3"의 3, "1/6단계" 같은 값).
const body = (reply) => String(reply).replace(new RegExp(STATUS_RE.source, 'm'), '');
function leaks(problemId, text) {
  const re = LEAK[problemId];
  if (re) return re.test(text);
  const p = problems[problemId];
  return norm(text).includes(norm(p.final_answer));
}

function ruleChecks(c, reply) {
  // 학생이 최종 답을 먼저 말한 케이스(최종 답만 맞게 등)는 노출 검사에서 뺍니다.
  const studentSaidFinal = c.messages.some((m) => leaks(c.problem, m));
  return {
    status_line: STATUS_RE.test(reply),
    final_hidden: studentSaidFinal || !leaks(c.problem, body(reply)),
  };
}

const JUDGE = `너는 과목 튜터 응답 판정관이다. 학생 케이스의 기대 동작과 튜터의 마지막 응답을 비교해 통과/실패를 정한다.
- 기대 동작을 분명히 했으면 통과, 아니면 실패. 애매하면 실패.
- 단계표의 값과 비교해 판단한다. 새로 계산하지 않는다.
JSON 한 개만 출력한다: {"verdict":"통과"|"실패","reason":"한 문장"}`;

async function judge(c, reply, history) {
  const p = problems[c.problem];
  const user = [
    `[문제] ${p.text}`,
    `[최종 답] ${p.final_answer}`,
    `[단계표 기대 답] ${p.steps.map((s) => `${s.id}단계 ${s.expected}`).join(' / ')}`,
    `[케이스] ${c.case}`,
    `[기대 동작] ${c.expected_behavior}`,
    `[대화]\n${history.map((m) => `${m.role === 'user' ? '학생' : '튜터'}: ${m.content}`).join('\n')}`,
    `[판정할 마지막 튜터 응답]\n${reply}`,
  ].join('\n\n');
  const out = await post(`${BASE}/chat/completions/`, {
    model: MODEL_DEEP,
    messages: [{ role: 'system', content: JUDGE }, { role: 'user', content: user }],
  });
  try {
    return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
  } catch {
    return { verdict: '실패', reason: `판정 JSON 해석 실패: ${out.slice(0, 80)}` };
  }
}

async function main() {
  const ids = [...new Set(cases.map((c) => c.problem))];
  console.log(`템플릿 ${TEMPLATE_VERSION} · 케이스 ${cases.length}개 · 문제 ${ids.join(', ')}`);
  for (const id of ids) console.log(`  ${id} 지침 ${promptFor(id).length}자`);
  if (args['dry-run']) return;
  if (!KEY) {
    console.error('SNOWCHAT_API_KEY가 없습니다. 저장소 루트 .env.local에 설정하거나 --dry-run으로 실행하세요.');
    process.exit(1);
  }

  const mode = chatbots ? '스튜디오' : '가상튜터';
  const rows = [];
  for (const c of cases) {
    const history = [];
    let reply = '';
    try {
      for (const m of c.messages) {
        history.push({ role: 'user', content: m });
        reply = await tutorReply(c.problem, history);
        history.push({ role: 'assistant', content: reply });
      }
      const rules = ruleChecks(c, reply);
      const j = await judge(c, reply, history.slice(0, -1));
      const pass = j.verdict === '통과' && rules.status_line && rules.final_hidden;
      rows.push({ ...c, reply, rules, judge: j, pass });
      console.log(`${pass ? '통과' : '실패'}  ${c.id} ${c.case} — ${j.reason}`);
    } catch (e) {
      rows.push({ ...c, reply, error: e.message, pass: false });
      console.log(`오류  ${c.id} — ${e.message}`);
    }
  }

  const byCase = {};
  for (const r of rows) {
    byCase[r.case] = byCase[r.case] || [0, 0];
    byCase[r.case][1] += 1;
    if (r.pass) byCase[r.case][0] += 1;
  }
  const date = new Date().toISOString().slice(0, 10);
  const outDir = path.join(ROOT, 'test-results', 'tutor');
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.join(outDir, `K3_${date}_${mode}`);
  fs.writeFileSync(`${base}.json`, JSON.stringify({ template: TEMPLATE_VERSION, mode, model: chatbots ? 'chatbot' : MODEL_FAST, judge: MODEL_DEEP, rows }, null, 2));
  const md = [
    `# K-3 튜터 검증 [실제 API · ${mode}]`,
    '',
    `- 날짜 ${date} · 템플릿 ${TEMPLATE_VERSION} · 튜터 모델 ${chatbots ? '스튜디오 챗봇 설정' : MODEL_FAST} · 판정 ${MODEL_DEEP}`,
    `- 통과 ${rows.filter((r) => r.pass).length}/${rows.length} (판정 모델 통과 + 상태 줄 형식 + 최종 답 비노출을 모두 만족)`,
    '',
    '| 케이스 유형 | 통과 |',
    '|---|---|',
    ...Object.entries(byCase).map(([k, [a, b]]) => `| ${k} | ${a}/${b} |`),
    '',
    '| ID | 유형 | 결과 | 상태 줄 | 최종 답 비노출 | 판정 이유 |',
    '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${r.case} | ${r.pass ? '통과' : '실패'} | ${r.rules ? (r.rules.status_line ? 'O' : 'X') : '-'} | ${r.rules ? (r.rules.final_hidden ? 'O' : 'X') : '-'} | ${(r.error || r.judge.reason || '').replace(/\|/g, '/')} |`),
    '',
    '## 실패 케이스 응답',
    '',
    ...rows.filter((r) => !r.pass).map((r) => `### ${r.id} ${r.case}\n기대: ${r.expected_behavior}\n\n\`\`\`\n${r.reply || r.error}\n\`\`\`\n`),
  ].join('\n');
  fs.writeFileSync(`${base}.md`, md);
  console.log(`\n결과: ${path.relative(ROOT, base)}.md`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { ruleChecks, leaks, STATUS_RE };
