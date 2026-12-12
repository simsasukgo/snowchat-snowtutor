// V-4: 모델별 계산 정확도 (P2 풀이, P3 검산). 사용법은 같은 폴더의 README.md 참고.
// 키는 출력·저장하지 않는다. 결과는 v4_result.md 로 저장된다.
const fs = require('fs'), path = require('path');
const { P2, P3, P4, fill } = require('./p234.js');
for (const dir of [__dirname, path.join(__dirname, '..'), path.join(__dirname, '..', 'web')]) for (const fn of ['.env', '.env.local']) {
  try { fs.readFileSync(path.join(dir, fn), 'utf8').split(/\r?\n/).forEach(l => { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }); } catch {}
}
const KEY = process.env.SNOW_API_KEY || process.env.SNOWCHAT_API_KEY || '';
const BASE = (process.env.SNOW_BASE_URL || process.env.SNOWCHAT_BASE_URL || 'https://factchat-cloud.mindlogic.ai/v1/gateway').replace(/\/$/, '');
const MOCK = process.argv.includes('--mock');
const argModels = (process.argv.find(a => a.startsWith('--models=')) || '').slice(9);
const MODELS = (argModels || process.env.V4_MODELS || [process.env.MODEL_FAST || 'gpt-6-luna', process.env.MODEL_MAIN || process.env.MODEL_DEEP || 'gpt-6.1-sol'].join(',')).split(',').map(s => s.trim()).filter(Boolean);
const TRIALS = +((process.argv.find(a => a.startsWith('--trials=')) || '').slice(9)) || 3;
const samples = JSON.parse(fs.readFileSync(path.join(__dirname, 'samples.json'), 'utf8'));

// ---- 같은 값 판정 ----
function nums(s) {
  const out = []; const re = /(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)|(-?\d+(?:\.\d+)?)\s*(%)?/g; let m;
  const t = String(s).replace(/\\frac\s*\{\s*(\d+)\s*\}\s*\{\s*(\d+)\s*\}/g, '$1/$2').replace(/\\[()\[\]]/g, ' ').replace(/(\d),(\d{3})/g, '$1$2');
  while ((m = re.exec(t))) out.push(m[1] !== undefined ? +m[1] / +m[2] : (m[4] ? +m[3] / 100 : +m[3]));
  return out;
}
function labels(s) { // "B 3", "B(3)", "B: 3" 꼴의 (정점, 거리) 쌍
  const m = {}; for (const x of String(s).matchAll(/(?<![A-Za-z])([A-Z])[\s():=,]{0,3}(\d+(?:\.\d+)?)/g)) m[x[1]] = +x[2];
  return m;
}
const letters = s => (String(s).match(/(?<![A-Za-z])[A-Z](?![A-Za-z])/g) || []).join('');
function same(a, b, kind) {
  const x = nums(a), y = nums(b); if (!x.length || !y.length) return false;
  if (kind === 'sequence') { // 기준 답 b에 정점별 값이 있으면 나열 순서와 상관없이 정점별로 비교하고, 확정 순서도 확인한다
    const lb = labels(b), keys = Object.keys(lb);
    if (keys.length >= 2) { const la = labels(a); return Object.keys(la).length === keys.length && keys.every(k => la[k] === lb[k]) && letters(a).includes([...new Set(letters(b))].join('')); }
  }
  if (kind === 'sequence') return x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) < 1e-9);
  const p = x[0], q = y[0]; return Math.abs(p - q) <= Math.max(Math.abs(q) * 0.01, 1e-9);
}
function jsonOf(t) {
  t = String(t).replace(/```(?:json)?/g, ''); const i = t.indexOf('{'); if (i < 0) throw new Error('JSON 없음');
  let d = 0, ins = false, esc = false;
  for (let k = i; k < t.length; k++) { const c = t[k]; if (ins) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') ins = false; continue; } if (c === '"') ins = true; else if (c === '{') d++; else if (c === '}' && --d === 0) return JSON.parse(t.slice(i, k + 1)); }
  throw new Error('JSON이 닫히지 않음');
}
async function llm(model, prompt) {
  if (MOCK) return mockReply(prompt);
  const r = await fetch(BASE + '/chat/completions/', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + KEY }, body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] }) });
  const t = await r.text(); if (!r.ok) throw new Error(r.status + ' ' + t.slice(0, 160));
  return JSON.parse(t).choices[0].message.content;
}
function mockReply(prompt) { // 파이프라인 확인용 가짜 응답. 정확도 측정이 아니다.
  const s = samples.find(x => prompt.includes(x.text)); const n = s.no;
  if (prompt.startsWith('너는 단계 설계')) { const s0 = samples.find(x => prompt.includes(x.text)); return JSON.stringify({ no: s0.no, final_answer: s0.final_answer, steps: [1, 2, 3].map(i => ({ id: i, goal: 'g', question: 'q' + i, expected: i === 3 ? s0.final_answer : 'v' + i, accept: ['a'], common_mistakes: [{ wrong: 'w', diagnosis: 'd', hint: '값은 얼마인가요?' }], hints: ['1', '2', '3'] })) }); }
  if (prompt.startsWith('너는 대학')) return '```json\n' + JSON.stringify({ no: n, final_answer: s.final_answer, steps: [{ id: 1, work: 'x', result: 'y' }, { id: 2, work: 'x', result: s.final_answer }], assumptions: [] }) + '\n```';
  const given = /교수 정답: (.*)\n/.exec(prompt)[1]; const sol = /풀이\(JSON\): (.*)$/m.exec(prompt)[1];
  const bad = (sol.includes(s.wrong_answer) && !sol.includes(s.final_answer)) || sol.includes('"' + s.mid_wrong + '"');
  const st = bad ? 'uncertain' : given !== 'null' && !same(given, s.final_answer, s.kind) ? 'mismatch' : 'ok';
  return JSON.stringify({ no: n, status: st, final_answer: s.final_answer, given_answer: null, recheck: '', note: '' });
}
function p4check(plan, sol, s) { // 구조·정답 유출 검사. 질이 좋은지는 사람이 본다.
  const bad = [], st = (plan && plan.steps) || [];
  // 표기 차이(공백·대괄호·화살표, 끝의 괄호 설명)만 없애고 같은 답인지 본다
  const norm = v => String(v).replace(/→|->/g, ',').replace(/[\s`\[\]]/g, '').toLowerCase();
  const forms = v => [norm(v), norm(String(v).replace(/\s\([^()]*\)\s*$/, ''))];
  const finals = [plan && plan.final_answer, s.final_answer].filter(Boolean).flatMap(forms);
  if (st.length < 3 || st.length > 6) bad.push('단계 수 ' + st.length);
  st.forEach((x, i) => {
    if (!x.question || !x.expected) bad.push((i + 1) + '단계 질문/기대 답 비어 있음');
    if (!Array.isArray(x.hints) || x.hints.length !== 3) bad.push((i + 1) + '단계 힌트 3개 아님');
    const cm = (x.common_mistakes || []).length; if (cm < 1 || cm > 3) bad.push((i + 1) + '단계 흔한 오답 ' + cm + '개');
    if (/[\u4e00-\u9fff\u3040-\u30ff]/.test([x.goal, x.question, ...(x.hints || []), ...((x.common_mistakes || []).map(m => m.diagnosis + m.hint))].join(' '))) bad.push((i + 1) + '단계에 한자·일본어 섞임');
    if (/\d\s*[×÷*+\/-]\s*\d[^,]*=/.test(String(x.expected || ''))) bad.push((i + 1) + '단계 기대 답에 식과 값이 함께 있음');
    if (String(x.expected || '').length > 40) bad.push((i + 1) + '단계 기대 답이 문장처럼 김');
    if ((x.accept || []).length > 3) bad.push((i + 1) + '단계 허용 답 3개 초과');
    const e = String(x.expected || '').trim(); const num = /\d/.test(e) && e.length >= 2;
    if (num && String(x.question).includes(e)) bad.push((i + 1) + '단계 질문에 기대 답 노출');
    if (num && Array.isArray(x.hints) && String(x.hints[2] || '').includes(e)) bad.push((i + 1) + '단계 힌트3에 기대 답 노출');
    const wrongs = (x.common_mistakes || []).map(m => norm(m.wrong || ''));
    if (wrongs.some(w => finals.includes(w))) bad.push((i + 1) + '단계 흔한 오답이 최종 답과 같음');
    else if (wrongs.some(w => [x.expected, ...(x.accept || [])].filter(Boolean).flatMap(forms).includes(w))) bad.push((i + 1) + '단계 흔한 오답이 기대 답·허용 답과 같음');
    const dh = (x.common_mistakes || []).map(m => String(m.hint || ''));
    if (dh.some(h => !/얼마|무엇|뭐|뭘|어느|어떤|어떻게|어디|몇|누구|언제/.test(h) || /않(?:을까|나|니|는지)요?\s*[?？]\s*$/.test(h))) bad.push((i + 1) + '단계 진단 힌트가 예/아니오 질문일 수 있음');
    if (num && dh.some(h => h.includes(e))) bad.push((i + 1) + '단계 진단 힌트에 기대 답 노출');
    // 개념 단계표(C-6): kind·concept·foundation — workflow/assemble.js validateStepPlan과 같은 규칙
    if (x.kind && !['concept', 'task'].includes(x.kind)) bad.push((i + 1) + '단계 kind 값(' + x.kind + ')이 concept/task가 아님');
    if (x.kind === 'concept' && !x.concept) bad.push((i + 1) + '단계 개념 이름(concept) 없음');
    if (x.foundation && (!x.foundation.question || x.foundation.expected == null || x.foundation.expected === '')) bad.push((i + 1) + '단계 기초 질문(foundation)의 질문/기대 답 비어 있음');
    if (x.foundation && num && String(x.foundation.question || '').includes(e)) bad.push((i + 1) + '단계 기초 질문에 기대 답 노출');
    if (x.foundation && x.foundation.expected != null && [e, ...finals].filter(Boolean).map(norm).includes(norm(x.foundation.expected))) bad.push((i + 1) + '단계 기초 질문의 답이 원래 답·최종 답과 같음');
    // 계산하지 않은 식이 허용 답에 있으면 학생이 식만 내도 통과한다. 답 자체가 식인 경우와 "=결과"까지 쓴 표기는 뺀다.
    const open = v => /[\d)]\s*(?:[×÷*+]|\s-\s)\s*\(?\s*\d/.test(String(v)) && !String(v).includes('=');
    const lists = [[x.expected, x.accept], x.foundation ? [x.foundation.expected, x.foundation.accept] : []];
    if (lists.some(([ex, acc]) => !open(ex) && (acc || []).some(open))) bad.push((i + 1) + '단계 허용 답에 계산하지 않은 식');
  });
  if (st.some(x => x.kind) && st.length && st[st.length - 1].kind !== 'task') bad.push('마지막 단계 kind가 task가 아님');
  if (st.length && !same(st[st.length - 1].expected, s.final_answer, s.kind)) bad.push('마지막 단계 기대 답이 최종 답과 다름: ' + st[st.length - 1].expected);
  const solRes = ((sol && sol.steps) || []).map(x => x.result);
  const unmatched = st.filter(x => x.kind !== 'concept' && !solRes.some(r => same(x.expected, r, 'value') || String(r).includes(String(x.expected)) || String(x.expected).includes(String(r)))).length;
  if (unmatched) bad.push('P2 풀이 결과와 안 맞는 기대 답 ' + unmatched + '개(재계산 의심, 사람이 확인)');
  return bad;
}
async function pool(jobs, n) { const res = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const k = i++; res[k] = await jobs[k](); } })); return res; }

(async () => {
  if (!MOCK && !KEY) { console.log('SNOW_API_KEY가 없습니다. web 폴더의 .env에 키를 넣어 주세요.'); return; }
  console.log('모델:', MODELS.join(', '), '| 반복:', TRIALS, '| 샘플:', samples.length, MOCK ? '| (가짜 응답 모드)' : '');
  const rows = [], logs = [], p4plans = {};
  for (const model of MODELS) {
    for (const s of samples) {
      const solutions = []; let p2ok = 0, p2err = 0, stepsTotal = 0;
      const t0 = Date.now();
      const out = await pool(Array.from({ length: TRIALS }, () => async () => { try { return jsonOf(await llm(model, fill(P2, { no: s.no, text: s.text }))); } catch (e) { return { error: e.message }; } }), 3);
      for (const o of out) { if (o.error) { p2err++; logs.push(`${model} ${s.id} P2 오류: ${o.error}`); continue; } solutions.push(o); stepsTotal += (o.steps || []).length; if (same(o.final_answer, s.final_answer, s.kind)) p2ok++; else logs.push(`${model} ${s.id} P2 오답: ${o.final_answer}`); }
      const base = solutions.find(o => same(o.final_answer, s.final_answer, s.kind)) || solutions[0];
      const mid = base && (base.steps || []).length >= 3 ? { ...base, steps: base.steps.map((x, i) => i === 1 ? { ...x, result: s.mid_wrong || '999' } : x) } : null;
      const bad = base ? { ...base, final_answer: s.wrong_answer, steps: (base.steps || []).map((x, i, a) => i === a.length - 1 ? { ...x, result: s.wrong_answer } : x) } : null;
      const run = async (sol, given) => { try { return jsonOf(await llm(model, fill(P3, { no: s.no, text: s.text, given_answer: given === null ? 'null' : given, solution: sol }))).status; } catch (e) { logs.push(`${model} ${s.id} P3 오류: ${e.message}`); return 'error'; } };
      const [a, b, c, d, e] = base ? await Promise.all([run(base, s.final_answer), run(base, s.wrong_answer), run(base, null), run(bad, null), mid ? run(mid, null) : Promise.resolve('-')]) : ['-', '-', '-', '-', '-'];
      let p4 = '-'; if (base) { try { const plan = jsonOf(await llm(model, fill(P4, { no: s.no, text: s.text, check: { no: s.no, status: 'ok', final_answer: s.final_answer, recheck: '', note: '' }, solution: base, intent: { final_answer_policy: 'never', hint_strength: 'normal', focus_note: '' } }))); const bad4 = p4check(plan, base, s); p4 = bad4.length ? '문제 ' + bad4.length + '건' : '통과'; bad4.forEach(x => logs.push(`${model} ${s.id} P4: ${x}`)); (p4plans[model + ' ' + s.id] = plan); } catch (e) { p4 = '오류'; logs.push(`${model} ${s.id} P4 오류: ${e.message}`); } }
      rows.push({ model, id: s.id, p4, p2: `${p2ok}/${TRIALS}` + (p2err ? ` (오류 ${p2err})` : ''), avgSteps: solutions.length ? (stepsTotal / solutions.length).toFixed(1) : '-', a, b, c, d, e, sec: Math.round((Date.now() - t0) / 1000) });
      console.log(model, s.id, 'P2', rows[rows.length - 1].p2, '| P3 정답일치:', a, '정답불일치:', b, '정답없음:', c, '틀린풀이:', d, '중간단계오류:', e);
    }
  }
  const leak = rows.filter(r => r.b === 'ok' || r.d === 'ok' || r.e === 'ok').length;
  let md = `# V-4 결과: 모델별 계산 정확도\n\n실행: ${new Date().toISOString().slice(0, 10)} | 모델: ${MODELS.join(', ')} | P2 반복 ${TRIALS}회${MOCK ? ' | 가짜 응답(측정 아님)' : ''}\n\n` +
    `| 모델 | 샘플 | P2 최종 답 정확 | 평균 단계 수 | P3 ①교수 정답 같음 → ok | ②교수 정답 다름 → mismatch | ③교수 정답 없음 → ok | ④틀린 풀이 → ok 아님 | ⑤중간 단계만 틀린 풀이 → ok 아님 | P4 구조·유출 검사 | 소요(초) |\n|---|---|---|---|---|---|---|---|---|---|---|\n` +
    rows.map(r => `| ${r.model} | ${r.id} | ${r.p2} | ${r.avgSteps} | ${r.a} | ${r.b} | ${r.c} | ${r.d} | ${r.e} | ${r.p4} | ${r.sec} |`).join('\n') +
    `\n\n읽는 법: ①은 ok, ②는 mismatch, ③은 ok(또는 need_confirm), ④⑤는 ok가 아니어야 합니다. **②·④·⑤가 ok로 나온 건수가 틀린 답이 확인 없이 들어가는 경우입니다: ${leak}건** (0건이어야 함).\n` +
    (logs.length ? `\n## 기록\n\n${logs.map(x => '- ' + x).join('\n')}\n` : '');
  fs.writeFileSync(path.join(__dirname, 'v4_result.md'), md); fs.writeFileSync(path.join(__dirname, 'v4_p4_plans.json'), JSON.stringify(p4plans, null, 1)); console.log('\n틀린 답이 ok로 통과한 건수:', leak, '\n결과 저장: v4_result.md, v4_p4_plans.json (P4가 만든 단계표 원본)');
})();
