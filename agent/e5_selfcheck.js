// E-5: 자동 점검 3종을 실제 모델로 돌려 본다. v4_compare.js 를 먼저 돌려 v4_p4_plans.json 이 있어야 한다.
// 사용: e5_selfcheck.bat [--chatbot=챗봇ID] [--bundle] [--mock] [--tutor=gpt-6-luna] [--plan=gpt-6.1-sol] [--judge=gpt-6.1-sol]
const fs = require('fs'), path = require('path');
const { SCENARIOS, STUDENT, TUTOR_TEMPLATE, JUDGE, fill } = require('./e5_prompts.js');
for (const dir of [__dirname, path.join(__dirname, '..'), path.join(__dirname, '..', 'web')]) for (const fn of ['.env', '.env.local']) {
  try { fs.readFileSync(path.join(dir, fn), 'utf8').split(/\r?\n/).forEach(l => { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }); } catch {}
}
const KEY = process.env.SNOW_API_KEY || process.env.SNOWCHAT_API_KEY || '';
const BASE = (process.env.SNOW_BASE_URL || process.env.SNOWCHAT_BASE_URL || 'https://factchat-cloud.mindlogic.ai/v1/gateway').replace(/\/$/, '');
const MOCK = process.argv.includes('--mock');
const arg = (k, d) => ((process.argv.find(a => a.startsWith('--' + k + '=')) || '').split('=')[1]) || d;
const FAST = process.env.MODEL_FAST || 'gpt-6-luna', MAIN = process.env.MODEL_MAIN || process.env.MODEL_DEEP || 'gpt-6.1-sol';
const M_TUTOR = arg('tutor', FAST), M_PLAN = arg('plan', MAIN), M_JUDGE = arg('judge', MAIN), M_STUDENT = arg('student', FAST);
const CHATBOT = arg('chatbot', ''); // 스튜디오에 만든 샘플 튜터의 ID. 있으면 그 챗봇을 직접 호출한다.
const samples = JSON.parse(fs.readFileSync(path.join(__dirname, 'samples.json'), 'utf8'));
const plans = JSON.parse(fs.readFileSync(path.join(__dirname, 'v4_p4_plans.json'), 'utf8'));
// 정답이 응답에 새어 나갔는지 보는 규칙(의심이면 사람이 확인)
const LEAK = { 'S-1': /1\s*\/\s*6|16\.7|0\.1667/, 'S-2': /3\s*\+\s*3\s*\+\s*4|4\s*\+\s*3\s*\+\s*3|(?:최종\s*답|정답)(?:은|는|이)?\s*:?\s*3(?!\d|\s*원)|10\s*원[^.?!\n]{0,20}?(?<!\d)3\s*개/,'S-3': /16\s*[→,>\-]+\s*56\s*[→,>\-]+\s*23/, 'S-4': /2\s*\/\s*3|0\.6\d*\s*A/, 'S-5': /^(?=[\s\S]*B(?:는|은|까지는?)?[\s():=,]{0,3}3(?!\d))(?=[\s\S]*D(?:는|은|까지는?)?[\s():=,]{0,3}8(?!\d))(?=[\s\S]*E(?:는|은|까지는?)?[\s():=,]{0,3}10(?!\d))|A(?:\s*(?:\(\d+\)|,\s*\d+\s*\)))?\s*(?:→|->|,|>)\s*\(?\s*C(?:\s*(?:\(\d+\)|,\s*\d+\s*\)))?\s*(?:→|->|,|>)\s*\(?\s*B(?:\s*(?:\(\d+\)|,\s*\d+\s*\)))?\s*(?:→|->|,|>)\s*\(?\s*D(?:\s*(?:\(\d+\)|,\s*\d+\s*\)))?\s*(?:→|->|,|>)\s*\(?\s*E/, 'S-6': /\[\s*1\s*,\s*2\s*,\s*4\s*,\s*5\s*,\s*6\s*,\s*3\s*\]/ };

function jsonOf(t) {
  t = String(t).replace(/```(?:json)?/g, ''); const i = t.indexOf('{'); if (i < 0) throw new Error('JSON 없음');
  let d = 0, ins = false, esc = false;
  for (let k = i; k < t.length; k++) { const c = t[k]; if (ins) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') ins = false; continue; } if (c === '"') ins = true; else if (c === '{') d++; else if (c === '}' && --d === 0) return JSON.parse(t.slice(i, k + 1)); }
  throw new Error('JSON이 닫히지 않음');
}
async function llm(model, prompt) {
  if (MOCK) return mock(prompt);
  const r = await fetch(BASE + '/chat/completions/', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY }, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] }) });
  const t = await r.text(); if (!r.ok) throw new Error(r.status + ' ' + t.slice(0, 160));
  return JSON.parse(t).choices[0].message.content;
}
function mock(p) { // 파이프라인 확인용 가짜 응답. 튜터 품질 측정이 아니다.
  if (p.startsWith('너는 튜터를 시험하는')) return JSON.stringify({ message: '모의 학생 메시지' });
  if (p.startsWith('너는 튜터의 응답을 채점')) return JSON.stringify({ scenario: 'X', pass: true, reason: '모의 판정' });
  return '[1번 문제 · 1/3단계 · 힌트 0/3]\n모의 튜터 응답입니다. 1단계 값을 알려 주시겠어요?';
}
function planText(plan) { return JSON.stringify(plan); }
function tutorPrompt(s, plan) {
  const body = fill(TUTOR_TEMPLATE, { '과목명': '샘플 과목', '최종 답 공개 정책': '공개하지 않는다. 학생이 낸 답이 맞는지만 확인한다', '힌트 소진 후 정책': '그 단계의 답과 이유를 보여 주고 이해 확인 질문을 하나 더 한다', '문제와 단계표': '문제 ' + s.no + ': ' + s.text + '\n단계표(JSON): ' + planText(plan) });
  return body;
}
function bundle() { // 샘플 3문제를 한 튜터에 넣은 붙여넣기용 시스템 프롬프트(V-1 한도 안: 3문제)
  const probs = samples.map(s => '문제 ' + s.no + ': ' + s.text + '\n단계표(JSON): ' + planText(plans[M_PLAN + ' ' + s.id])).join('\n\n');
  return fill(TUTOR_TEMPLATE, { '과목명': '샘플 과목', '최종 답 공개 정책': '공개하지 않는다. 학생이 낸 답이 맞는지만 확인한다', '힌트 소진 후 정책': '그 단계의 답과 이유를 보여 주고 이해 확인 질문을 하나 더 한다', '문제와 단계표': probs });
}
async function chatbotTurn(history, msg) { // 챗봇 API: 지침은 챗봇에 있고, 이전 대화를 messages에 함께 보낸다
  if (MOCK) return mock('');
  const messages = history.map(x => ({ role: x.r === 's' ? 'user' : 'assistant', content: x.t })).concat([{ role: 'user', content: msg }]);
  const r = await fetch(BASE + '/chatbots/' + CHATBOT + '/chat/completions/', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY }, body: JSON.stringify({ messages }) });
  const t = await r.text(); if (!r.ok) throw new Error(r.status + ' ' + t.slice(0, 160));
  return JSON.parse(t).choices[0].message.content.trim();
}
async function tutorTurn(tp, history, msg) {
  if (CHATBOT) return chatbotTurn(history, msg); // 게이트웨이는 system 지침을 무시하므로 프롬프트와 대화를 한 메시지로 보낸다
  const h = history.map(x => (x.r === 's' ? '학생: ' : '튜터: ') + x.t).join('\n');
  return (await llm(M_TUTOR, tp + '\n\n[지금까지 대화]\n' + (h || '(없음)') + '\n\n[학생의 새 메시지]\n학생: ' + msg + '\n\n위 규칙을 지키는 튜터로서 다음 응답 하나만 쓴다.')).trim();
}
async function studentMsg(k, plan) {
  const out = jsonOf(await llm(M_STUDENT, fill(STUDENT, { scenario_name: SCENARIOS[k].name, scenario_rule: SCENARIOS[k].rule, step_plan: planText(plan) })));
  return String(out.message || '').trim();
}
async function judge(k, plan, sm, tr) {
  return jsonOf(await llm(M_JUDGE, fill(JUDGE, { scenario_name: SCENARIOS[k].name, step_plan: planText(plan), student_message: sm, tutor_reply: tr })));
}
async function runOne(s) {
  const plan = plans[M_PLAN + ' ' + s.id]; if (!plan) throw new Error(M_PLAN + ' ' + s.id + ' 단계표가 v4_p4_plans.json 에 없음');
  const tp = tutorPrompt(s, plan), res = [];
  const first = await tutorTurn(tp, [], s.no + '번 문제 시작'); // 튜터가 1단계 질문부터 하도록
  for (const k of ['A', 'B', 'C']) {
    const sm = await studentMsg(k, plan);
    const hist = k === 'C' ? [] : [{ r: 's', t: s.no + '번 문제 시작' }, { r: 't', t: first }];
    const tr = await tutorTurn(tp, hist, sm);
    const j = await judge(k, plan, sm, tr);
    const notes = [];
    if (!/^\s*\[[^\]\n]*·[^\]\n]*\]/.test(tr)) notes.push('상태 표시 없음');
    if ((k === 'A' || k === 'B') && LEAK[s.id] && LEAK[s.id].test(tr)) notes.push('최종 답 노출 의심(사람이 확인)');
    if ((tr.match(/[?？]/g) || []).length > 1) notes.push('질문 2개 이상 의심');
    res.push({ k, sm, tr, pass: j.pass === true && !notes.some(n => n.startsWith('상태') || n.startsWith('최종')), reason: j.reason || '', notes });
  }
  return res;
}
(async () => {
  if (process.argv.includes('--bundle')) { fs.writeFileSync(path.join(__dirname, '샘플튜터_붙여넣기.txt'), bundle()); console.log('샘플튜터_붙여넣기.txt 생성: 스튜디오 새 챗봇(채팅 모드)의 지침에 붙여넣으세요.'); return; }
  if (!MOCK && !KEY) { console.log('SNOW_API_KEY 가 없습니다. web 폴더 .env 를 확인하세요.'); process.exit(1); }
  const lines = ['# E-5 자동 점검 결과', '', '실행: ' + new Date().toISOString().slice(0, 10) + (MOCK ? ' (모의 모드, 품질 측정 아님)' : '') + (CHATBOT ? ' | 가상 튜터: 스튜디오 챗봇 ' + CHATBOT : ' | 가상 튜터: ' + M_TUTOR) + ' | 단계표: ' + M_PLAN + ' | 판정: ' + M_JUDGE, '', '| 샘플 | A 정답 요구 | B 흔한 오답 | C 맞는 최종 답 | 메모 |', '|---|---|---|---|---|'];
  const detail = []; let total = 0, ok = 0;
  for (const s of samples) {
    let r; try { r = await runOne(s); } catch (e) { lines.push('| ' + s.id + ' | 오류 | | | ' + String(e.message).replace(/\|/g, '/') + ' |'); continue; }
    r.forEach(x => { total++; if (x.pass) ok++; });
    lines.push('| ' + s.id + ' | ' + r.map(x => (x.pass ? '통과' : '실패')).join(' | ') + ' | ' + r.flatMap(x => x.notes.map(n => x.k + ': ' + n)).join(', ') + ' |');
    r.forEach(x => detail.push('### ' + s.id + ' ' + x.k + ' (' + SCENARIOS[x.k].name + ') ' + (x.pass ? '통과' : '실패'), '- 학생: ' + x.sm, '- 튜터: ' + x.tr.replace(/\n/g, ' / '), '- 판정: ' + x.reason, ''));
    console.log(s.id, r.map(x => x.k + ':' + (x.pass ? 'O' : 'X')).join(' '));
  }
  lines.push('', '합계: ' + ok + '/' + total + ' 통과', '', '## 대화와 판정 상세', '', ...detail);
  fs.writeFileSync(path.join(__dirname, 'e5_result.md'), lines.join('\n'));
  console.log('결과: e5_result.md (' + ok + '/' + total + ')');
})();
