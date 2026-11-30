// 실서비스 경로 테스트 — 로컬 가짜 게이트웨이(OpenAI 호환)를 띄워 실제 HTTP 호출로 전체 흐름을 돌린다.
// 송은지 P2·P3·P4(agent/p234.js 또는 TUTORLAB_AGENT_DIR)가 있어야 하며, 없으면 건너뛴다.
// 확인하는 것: 프롬프트 변수가 모두 채워지는가, user 메시지 하나로 보내는가, 모델 배정, JSON 파싱, P5 텍스트에서 시스템 프롬프트 추출.
// 실제 SNOWCHAT 서버로는 절대 요청하지 않는다(주소를 127.0.0.1로 고정하고 확인).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const agentDir = [process.env.TUTORLAB_AGENT_DIR, path.join(__dirname, '..', '..', 'agent')].filter(Boolean).find((d) => fs.existsSync(path.join(d, 'p234.js')));

const calls = [];
let server;
let runner;
let mod;

function section(p, label) {
  const i = p.indexOf(`[${label}]`);
  if (i < 0) return '';
  const rest = p.slice(i + label.length + 2);
  // 다음 절 머리말(빈 줄 + [이름] + 줄바꿈)까지. JSON 배열이 '['로 시작해도 끊기지 않게 한다.
  const j = rest.search(/\n\n\[[^\]\n]+\]\n/);
  return (j < 0 ? rest : rest.slice(0, j)).trim();
}
function historyOf(text) {
  if (!text || text === '(없음)') return [];
  return text.split(/\n\n(?=교수자: |튜터랩: )/).map((b) => ({ role: b.startsWith('교수자: ') ? 'professor' : 'tutorlab', text: b.replace(/^(교수자|튜터랩): /, '') }));
}
const jsonLine = (p, label) => JSON.parse(p.split('\n').find((l) => l.startsWith(label)).slice(label.length).trim());

function reply(prompt) {
  const { mock } = mod;
  if (prompt.includes('워크플로우의 분류 노드다')) return JSON.stringify(mock.classify({ message: section(prompt, '교수자의 새 메시지'), history: historyOf(section(prompt, '이전 대화')) }));
  if (prompt.includes('의도·문제 정리 에이전트(P1)')) return JSON.stringify(mock.p1({ message: section(prompt, '교수자의 새 메시지'), history: historyOf(section(prompt, '이전 대화')) }));
  if (prompt.startsWith('너는 대학 수업 문제를 정확하게 푸는 풀이 에이전트다')) {
    const m = prompt.match(/번호: (\d+)\n([\s\S]*?)\n\n\[출력\]/);
    return '```json\n' + JSON.stringify(mock.p2({ problem: { no: +m[1], text: m[2] } })) + '\n```';
  }
  if (prompt.startsWith('너는 검산 에이전트다')) {
    const m = prompt.match(/문제 (\d+): ([\s\S]*?)\n교수 정답: (.*)\n/);
    return JSON.stringify(mock.p3({ problem: { no: +m[1], text: m[2], given_answer: m[3] === 'null' ? null : m[3] } }));
  }
  if (prompt.startsWith('너는 단계 설계 에이전트다')) {
    const m = prompt.match(/문제 (\d+): ([\s\S]*?)\n검산 결과:/);
    return JSON.stringify(mock.p4({ problem: { no: +m[1], text: m[2] } }));
  }
  if (prompt.includes('프롬프트 조립 에이전트(P5)')) {
    return mock.p5({ intent_config: jsonLine(prompt, '지도 의도(intent_config):'), checks: jsonLine(prompt, '검산 결과(check 목록):'), step_plans: jsonLine(prompt, '단계표(step_plan 목록):') });
  }
  if (prompt.includes('수정 반영 에이전트(P6)')) {
    return JSON.stringify(mock.p6({ intent: JSON.parse(section(prompt, '현재 지도 의도')), step_plans: JSON.parse(section(prompt, '현재 단계표')), message: section(prompt, '교수자의 수정 요청') }));
  }
  if (prompt.includes('[학생의 새 메시지]')) return '[2번 문제 · 1/4단계 · 힌트 0/3]\n질병이 있으면서 검사가 양성일 확률은 얼마일까요?';
  return 'UNKNOWN';
}

before(async () => {
  if (!agentDir) return;
  server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    calls.push({ url: req.url, auth: req.headers.authorization, model: body.model, messages: body.messages });
    let content;
    try {
      content = reply(body.messages[body.messages.length - 1].content);
    } catch (e) {
      // 가짜 게이트웨이가 프롬프트를 못 읽으면 400으로 바로 끝낸다(재시도·타임아웃으로 멈추지 않게).
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: `fake gateway: ${e.message} :: ${body.messages.at(-1).content.slice(0, 120)}` } }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json', Connection: 'close' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.SNOWCHAT_API_KEY = 'test-key-not-real';
  process.env.SNOWCHAT_BASE_URL = `http://127.0.0.1:${server.address().port}/v1/gateway`;
  process.env.MODEL_FAST = 'fast-model';
  process.env.MODEL_MAIN = 'main-model';
  process.env.TUTORLAB_AGENT_DIR = agentDir;
  const llm = require('../llm');
  if (!llm.BASE.startsWith('http://127.0.0.1:')) throw new Error(`외부 서버(${llm.BASE})로 요청하지 않도록 중단`);
  mod = { mock: require('../mock'), runnerLib: require('../runner') };
  runner = mod.runnerLib.createRunner({ mock: false });
});
after(() => server?.close());

test('실제 HTTP 경로: P2~P4(송은지 원본)까지 끝까지 동작하고 묶음 검사를 통과한다', { skip: !agentDir && 'agent/p234.js 없음' }, async () => {
  assert.equal(runner.mock, false);
  const s = mod.runnerLib.createSession();
  const S1 = mod.mock.SAMPLES[0];
  const t1 = await runner.runTurn(s, `확통 과제 2번. 학생들이 계산 순서를 헷갈려함. 답은 주지 말고 단계별로.\n문제: ${S1.text}`);
  assert.equal(t1.outcome, 'bundle', t1.reply);
  assert.equal(t1.data.bundle.source, 'P5');
  assert.ok(t1.data.bundle.validation.ok, t1.data.bundle.validation.issues.join(', '));
  const t2 = await runner.runTurn(s, '2단계 힌트를 더 쉽게 해 주세요');
  assert.equal(t2.outcome, 'revised');
  const smoke = await runner.studentSmoke(t1.data.bundle.system_prompt, t1.data.plans);
  assert.ok(smoke.length >= 4);
});

test('보낸 요청: user 메시지 하나, 변수 미치환 없음, 모델 배정이 V-4 권장과 같음', { skip: !agentDir && 'agent/p234.js 없음' }, () => {
  assert.ok(calls.length >= 9);
  for (const c of calls) {
    assert.equal(c.url, '/v1/gateway/chat/completions/');
    assert.equal(c.auth, 'Bearer test-key-not-real');
    assert.equal(c.messages.length, 1);
    assert.equal(c.messages[0].role, 'user');
    const left = c.messages[0].content.match(/\{\{[a-z_]+\}\}/g);
    assert.equal(left, null, `채워지지 않은 변수: ${left}`);
  }
  const modelOf = (re) => calls.find((c) => re.test(c.messages[0].content))?.model;
  assert.equal(modelOf(/^너는 대학 수업 문제를/), 'main-model'); // P2
  assert.equal(modelOf(/^너는 검산 에이전트다/), 'fast-model'); // P3
  assert.equal(modelOf(/^너는 단계 설계 에이전트다/), 'main-model'); // P4
  assert.equal(modelOf(/의도·문제 정리 에이전트\(P1\)/), 'fast-model');
  assert.equal(modelOf(/프롬프트 조립 에이전트\(P5\)/), 'fast-model');
  assert.equal(modelOf(/수정 반영 에이전트\(P6\)/), 'main-model');
});
