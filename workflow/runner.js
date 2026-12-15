// 튜터랩 워크플로우 로컬 러너 — 스튜디오 워크플로우(J-1)와 같은 노드 순서로 실행한다.
//   P0 가드레일 → 분류 → (새 입력·정답 확인) P1 → [질문?] → P2 → P3 → [check.status] → P4 → P5 → 끝
//                      → (수정 요청) P6 → (재검산 필요 시 P2·P3·P4) → P5 → 끝
//                      → (자동 점검) 가상 학생 3종 → 끝   (기타) 안내 → 끝
// C-1 (나) 한 번에 한 문제: P1이 이번에 만들 문제 하나만 넘기고, 나머지는 "다음 문제"로 이어서 만든다(스튜디오 노드는 반복이 안 됨).
const fs = require('fs');
const path = require('path');
const { callModel, callChatbot, jsonOf, MODELS, hasKey } = require('./llm');
const { checkGuardrail } = require('./guardrail');
const { CLASSIFY, CATEGORIES, P1, P5, P6, END, confirmReply } = require('./prompts');
const { assembleBundle, extractSystemPrompt, restoreSourceLines, validateBundle, validateStepPlan, remainingLine } = require('./assemble');
const { fillTemplate } = require('./template');
const { same, nums, labels, letters, vertexOrder, mainAnswer } = require('./values');
const { normalizeMaterials, retrieveRelevantPages, verifyStepSources, enrichMockPlanWithSources } = require('./materials');
const { evaluatePlanQuality, formatRepairFeedback, buildQualityReport } = require('./quality');
const mock = require('./mock');

/* ------------------------------------------------------------------ */
/* 송은지 P2·P3·P4 불러오기                                             */
/* ------------------------------------------------------------------ */

function loadAgent() {
  const dirs = [process.env.TUTORLAB_AGENT_DIR, path.join(__dirname, '..', 'agent')].filter(Boolean);
  for (const dir of dirs) {
    const f = path.join(dir, 'p234.js');
    if (fs.existsSync(f)) return { dir, ...require(f) };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 공통                                                                */
/* ------------------------------------------------------------------ */

const fill = (t, v) => fillTemplate(t, Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' ? x : JSON.stringify(x)])));

function renderHistory(history, { perTurn = 2500, turns = 8 } = {}) {
  if (!history.length) return '(없음)';
  return history
    .slice(-turns)
    .map((h) => {
      let t = h.text.length > perTurn ? `${h.text.slice(0, perTurn)}…(생략)` : h.text;
      // 묶음 끝의 "남은 문제" 줄은 잘려도 남긴다(C-1: 다음 문제를 고를 때 P1이 읽음).
      const rest = h.text.length > perTurn ? (h.text.match(/^남은 문제:.*$/m) || [])[0] : null;
      if (rest) t += `\n${rest}`;
      return `${h.role === 'professor' ? '교수자' : '튜터랩'}: ${t}`;
    })
    .join('\n\n');
}

async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

const INTENT_DEFAULT = { final_answer_policy: 'never', after_hints_policy: 'show_step_and_check', explain_check: true, hint_strength: 'normal', focus_note: '' };
const ENUMS = {
  final_answer_policy: ['never', 'after_all_steps'],
  after_hints_policy: ['show_step_and_check', 'never_reveal'],
  hint_strength: ['light', 'normal', 'strong'],
};

function normalizeIntent(raw = {}) {
  const out = { ...INTENT_DEFAULT };
  for (const [k, vals] of Object.entries(ENUMS)) if (vals.includes(raw[k])) out[k] = raw[k];
  if (typeof raw.explain_check === 'boolean') out.explain_check = raw.explain_check;
  if (typeof raw.focus_note === 'string') out.focus_note = raw.focus_note.trim().slice(0, 200);
  return out;
}

/**
 * P1 출력 정리: 형식 보정, 질문 최대 2개, 기본값 목록.
 * C-1 (나) 한 번에 한 문제: problems 에는 이번에 만들 문제 하나만 남기고, 나머지 번호는 remaining 으로 옮긴다.
 */
function normalizeIntentConfig(raw) {
  const all = (Array.isArray(raw?.problems) ? raw.problems : [])
    .filter((p) => p && String(p.text || '').trim())
    .map((p, i) => ({
      no: Number.isFinite(Number(p.no)) && Number(p.no) > 0 ? Number(p.no) : i + 1,
      type: ['calculation', 'trace', 'unsupported'].includes(p.type) ? p.type : 'calculation',
      text: String(p.text).trim(),
      given_answer: p.given_answer == null || p.given_answer === 'null' || String(p.given_answer).trim() === '' ? null : String(p.given_answer).trim(),
    }));
  // 번호 중복 정리
  const seen = new Set();
  for (const p of all) {
    while (seen.has(p.no)) p.no += 1;
    seen.add(p.no);
  }
  const problems = all.slice(0, 1);
  const remaining = [...new Set([...all.slice(1).map((p) => p.no), ...(Array.isArray(raw?.remaining) ? raw.remaining : []).map(Number)])]
    .filter((n) => Number.isFinite(n) && n > 0 && !problems.some((p) => p.no === n))
    .sort((a, b) => a - b);
  const intent = normalizeIntent(raw?.intent);
  const questions = (Array.isArray(raw?.questions) ? raw.questions : []).map((q) => String(typeof q === 'string' ? q : q?.q || q?.question || '').trim()).filter(Boolean);
  if (!problems.length && !questions.length) questions.push('튜터로 만들 문제 원문을 붙여 주세요. 정답도 함께 적어 주시면 더 정확합니다.');
  if (problems.some((p) => p.type === 'unsupported') && !questions.length) questions.push('증명·설계형 문제는 아직 지원하지 않습니다. 특정 값이나 순서를 구하는 형태로 바꿔 주실 수 있을까요?');
  const q2 = questions.slice(0, 2);
  // 기본값을 쓴 항목: P1이 기본값이라고 했거나, 값이 없거나 허용 값이 아니어서 기본값으로 바꾼 것
  const rawIntent = raw?.intent || {};
  const valid = (k) => (k === 'explain_check' ? typeof rawIntent[k] === 'boolean' : ENUMS[k].includes(rawIntent[k]));
  const defaults_used = Object.keys(INTENT_DEFAULT).filter((k) => k !== 'focus_note' && (!valid(k) || (Array.isArray(raw?.defaults_used) && raw.defaults_used.includes(k))));
  return {
    course: raw?.course ? String(raw.course).trim() : null,
    problems,
    remaining,
    intent,
    defaults_used,
    questions: q2,
    route: q2.length ? 'ask' : 'solve',
    questions_text: q2.map((q, i) => `${i + 1}. ${q}`).join('\n'),
  };
}

/* ------------------------------------------------------------------ */
/* 러너                                                                */
/* ------------------------------------------------------------------ */

function createRunner(opts = {}) {
  const useMock = opts.mock ?? !hasKey();
  const agent = loadAgent();
  const models = { fast: opts.fastModel || MODELS.fast, main: opts.mainModel || MODELS.main };
  const p5Mode = opts.p5 || 'llm'; // 'llm' = P5 에이전트 출력 사용(스튜디오와 같음), 'code' = 기준 구현 사용
  if (!useMock && !agent) {
    throw new Error('P2·P3·P4 프롬프트(agent/p234.js)를 찾지 못했습니다. 최신 main이 병합되어 있는지 확인하거나 TUTORLAB_AGENT_DIR 로 agent 폴더 위치를 지정하세요.');
  }

  async function node(name, model, prompt, ctx, trace, { json = true } = {}) {
    const t0 = Date.now();
    try {
      const raw = useMock ? mock[name.toLowerCase()](ctx) : await callModel(model, prompt);
      const out = json ? (typeof raw === 'string' ? jsonOf(raw) : raw) : String(raw);
      trace.push({ node: name, model: useMock ? 'mock' : model, ms: Date.now() - t0, ok: true });
      return out;
    } catch (e) {
      trace.push({ node: name, model: useMock ? 'mock' : model, ms: Date.now() - t0, ok: false, error: e.message });
      throw e;
    }
  }

  async function classify(session, message, trace) {
    if (!session.history.length && !/자동\s*점검/.test(message)) {
      // 첫 메시지는 새 입력 또는 기타뿐이다.
      const out = await node('CLASSIFY', models.fast, fill(CLASSIFY, { history: '(없음)', message }), { message, history: [] }, trace);
      return out.category === 'other' ? 'other' : 'new_input';
    }
    const out = await node('CLASSIFY', models.fast, fill(CLASSIFY, { history: renderHistory(session.history, { perTurn: 800, turns: 4 }), message }), { message, history: session.history }, trace);
    return CATEGORIES.some((c) => c.key === out.category) ? out.category : 'other';
  }

  /** 문제 하나: P2 풀이 → P3 검산·대조 */
  async function solveOne(problem, trace) {
    const solution = await node('P2', models.main, agent ? agent.fill(agent.P2, { no: problem.no, text: problem.text }) : '', { problem }, trace);
    const check = await node(
      'P3',
      models.fast,
      agent ? agent.fill(agent.P3, { no: problem.no, text: problem.text, given_answer: problem.given_answer == null ? 'null' : problem.given_answer, solution }) : '',
      { problem, solution },
      trace,
    );
    check.no = problem.no;
    if (!['ok', 'mismatch', 'uncertain', 'need_confirm'].includes(check.status)) check.status = 'uncertain';
    // 안전장치: 교수 정답이 있는데 검산 답과 다르면 ok여도 멈춘다(틀린 답이 확인 없이 들어가는 것을 막음).
    if (check.status === 'ok' && problem.given_answer != null && check.final_answer && !same(problem.given_answer, check.final_answer)) {
      check.status = 'mismatch';
      check.note = `${check.note ? `${check.note} / ` : ''}러너 검사: 교수 정답과 검산 답이 다름`;
    }
    return { problem, solution, check };
  }

  /** 문제 하나: P4 단계 설계 */
  async function planOne({ problem, solution, check }, intent, trace) {
    const plan = await node('P4', models.main, agent ? agent.fill(agent.P4, { no: problem.no, text: problem.text, check, solution, intent }) : '', { problem, solution, check, intent }, trace);
    plan.no = problem.no;
    if (!plan.final_answer) plan.final_answer = check.final_answer;
    return plan;
  }

  /**
   * P4 자동 품질 검증·자가 복구 게이트(Self-Healing):
   * 5개 도메인 규칙(최종 답 일치·답 노출 0건·미계산 식 차단·기초 중복 차단·출처 일치)을 코드로 검사하고,
   * 위반이 걸리면 사유(quality_feedback)를 넣어 자동 재생성한다(품질 위반 최대 2회, 최종 답 불일치 1회).
   */
  async function planOneChecked(solved, intent, trace, { materials = [], maxQualityRetries = 2 } = {}) {
    let currentIntent = intent;
    let plan = null;
    let evalRes = null;
    let attempts = 0;
    const maxAttempts = 1 + maxQualityRetries;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      attempts = attempt;
      plan = await planOne(solved, currentIntent, trace);
      evalRes = evaluatePlanQuality(plan, { check: solved.check, solution: solved.solution, materials });
      if (evalRes.passed) {
        return { plan, qualityReport: buildQualityReport(evalRes, { attempts, needsConfirm: false }) };
      }
      // 최종 답 불일치(치명 위반)는 기존 정책대로 최대 1회 재시도(총 2회) 후 교수 확인으로 넘긴다.
      const limit = evalRes.hasFatal ? Math.min(2, maxAttempts) : maxAttempts;
      if (attempt >= limit) break;
      const summary = evalRes.violations.map((v) => v.detail).slice(0, 3).join(' / ');
      trace.push({ node: 'P4', model: 'rule', ms: 0, ok: false, note: `자동 품질 게이트 위반(${evalRes.violations.length}건)으로 재시도: ${summary}` });
      currentIntent = { ...intent, quality_feedback: formatRepairFeedback(evalRes.violations) };
    }

    const qualityReport = buildQualityReport(evalRes, { attempts, needsConfirm: true });
    return { plan: evalRes.hasFatal ? { ...plan, drift: true } : plan, qualityReport };
  }

  async function assemble(intentConfig, checks, plans, trace, changes = []) {
    const reference = assembleBundle(intentConfig, checks, plans, { fastModel: models.fast, changes });
    let text = reference.text;
    let source = 'code';
    if (p5Mode === 'llm') {
      const out = await node('P5', models.fast, fill(P5, { intent_config: intentConfig, checks, step_plans: plans }), { intent_config: intentConfig, checks, step_plans: plans }, trace, { json: false });
      text = changes.length ? `## 수정 반영\n${changes.map((c) => `- ${c}`).join('\n')}\n\n${out}` : out;
      source = useMock ? 'mock(code)' : 'P5';
    }
    // C-1 (나): 남은 문제가 있으면 안내 줄이 꼭 들어가게 한다(P5가 빠뜨린 경우 보충).
    const rest = remainingLine(intentConfig);
    if (rest && !text.includes('남은 문제')) text = `${text}\n\n${rest}`;
    const extracted = extractSystemPrompt(text) || reference.system_prompt;
    const systemPrompt = source === 'P5' ? restoreSourceLines(extracted, plans) : extracted;
    if (systemPrompt !== extracted) text = text.replace(extracted, () => systemPrompt);
    const validation = validateBundle(systemPrompt, intentConfig, plans, { questions: reference.recommended_questions });
    return { text, system_prompt: systemPrompt, reference, validation, source };
  }

  const scoped = (session, intent) => (session.state.class_scope ? { ...intent, class_scope: session.state.class_scope } : intent);

  /** P2 풀이 결과로 강의자료에서 관련 슬라이드 쪽을 검색해 P4 intent에 주입한다. */
  function groundForP4(session, intent, solved) {
    const base = scoped(session, intent);
    const mats = Array.isArray(session.state.materials) ? session.state.materials : [];
    if (!mats.length) return { intent: base, retrieved: { pages: [], promptBlock: '' } };
    const query = [
      solved.problem?.text || '',
      ...(solved.solution?.steps || []).map((x) => `${x.work || ''} ${x.result || ''}`),
      session.state.class_scope || '',
    ].join(' ');
    const retrieved = retrieveRelevantPages(mats, query);
    return {
      intent: retrieved.promptBlock ? { ...base, lecture_materials: retrieved.promptBlock } : base,
      retrieved,
    };
  }

  /** P4 단계표의 출처(source)가 실제 업로드한 강의자료 쪽인지 코드로 검증한다. */
  function verifyPlanSources(plan, session, retrievedPages) {
    const mats = Array.isArray(session.state.materials) ? session.state.materials : [];
    if (!mats.length) return { plan, audit: null };
    const candidate = useMock ? enrichMockPlanWithSources(plan, mats) : plan;
    return verifyStepSources(candidate, mats, retrievedPages);
  }

  /** 새 입력·정답 확인 경로 */
  async function solvePath(session, message, trace) {
    const raw = await node('P1', models.fast, fill(P1, { history: renderHistory(session.history), message }), { message, history: session.history }, trace);
    const ic = normalizeIntentConfig(raw);
    session.state.intent_config = ic;
    if (ic.route === 'ask') return { outcome: 'asked', reply: fillTemplate(END.ask, { questions_text: ic.questions_text }), data: { intent_config: ic } };

    const solved = await pool(ic.problems, 3, (p) => solveOne(p, trace));
    const checks = solved.map((s) => s.check);
    session.state.checks = checks;
    const pending = checks.filter((c) => c.status !== 'ok');
    if (pending.length) {
      session.state.pending = pending;
      return { outcome: 'confirm', reply: confirmReply(pending), data: { intent_config: ic, checks } };
    }
    const grounded = await pool(solved, 3, async (s) => {
      const { intent: gIntent, retrieved } = groundForP4(session, ic.intent, s);
      const { plan: rawPlan, qualityReport } = await planOneChecked(s, gIntent, trace, { materials: session.state.materials || [] });
      if (rawPlan.drift) return { plan: rawPlan, audit: null, qualityReport };
      const verified = verifyPlanSources(rawPlan, session, retrieved.pages);
      return { ...verified, qualityReport };
    });
    const plans = grounded.map((g) => g.plan);
    const sourceAudit = grounded.find((g) => g.audit)?.audit || null;
    const qualityReport = grounded[0]?.qualityReport || null;
    // 안전장치: P4가 최종 답을 검산 답과 다르게 바꾸면 다시 만들고, 그래도 다르면 교수자 확인으로 멈춘다.
    const drifted = plans.filter((p) => p.drift);
    if (drifted.length) {
      const items = drifted.map((p) => ({ ...solved.find((s) => s.problem.no === p.no).check, status: 'uncertain', note: `단계표의 최종 답(${p.final_answer})이 검산 답과 달라 멈췄습니다` }));
      session.state.pending = items;
      return { outcome: 'confirm', reply: confirmReply(items), data: { intent_config: ic, checks, qualityReport } };
    }
    const planIssues = Object.fromEntries(plans.map((p) => [p.no, validateStepPlan(p, solved.find((s) => s.problem.no === p.no).solution)]));
    const bundle = await assemble(ic, checks, plans, trace);
    Object.assign(session.state, { plans, bundle, pending: null, source_audit: sourceAudit, quality_report: qualityReport });
    return { outcome: 'bundle', reply: bundle.text, data: { intent_config: ic, checks, plans, planIssues, bundle, sourceAudit, qualityReport } };
  }

  /** 수정 요청 경로 (P6) */
  async function revisePath(session, message, trace) {
    const st = session.state;
    if (!st.plans?.length) return { outcome: 'no_plan', reply: END.no_plan, data: {} };
    const out = await node('P6', models.main, fill(P6, { intent: st.intent_config.intent, step_plans: st.plans, message }), { message, intent: st.intent_config.intent, step_plans: st.plans }, trace);
    const intent = normalizeIntent(out.intent || st.intent_config.intent);
    const changes = (Array.isArray(out.changes) ? out.changes : []).map(String).filter(Boolean);
    const warnings = [];
    let plans = (Array.isArray(out.step_plans) && out.step_plans.length ? out.step_plans : st.plans).map((p) => ({ ...p, no: Number(p.no) }));
    // 안전장치: P6가 기대 답·최종 답을 바꾸면 그 문제는 원래 단계표로 되돌린다(재검산 없이 값이 바뀌는 것을 막음).
    const recheckNos = new Set((Array.isArray(out.recheck) ? out.recheck : []).map((r) => Number(r.no)));
    plans = plans.map((p) => {
      const orig = st.plans.find((o) => o.no === p.no);
      if (!orig || recheckNos.has(p.no)) return orig || p;
      const origExpected = orig.steps.map((s) => s.expected);
      const changedFinal = !same(p.final_answer, orig.final_answer);
      const foreign = (p.steps || []).filter((s) => !origExpected.some((e) => same(e, s.expected) || String(e) === String(s.expected)));
      const lastOk = p.steps?.length && same(p.steps[p.steps.length - 1].expected, orig.final_answer);
      if (changedFinal || foreign.length || !lastOk || validateStepPlan(p).some((x) => /단계 수|힌트 3개/.test(x))) {
        warnings.push(`${p.no}번 문제: P6 결과가 기대 답을 바꾸거나 형식을 어겨 원래 단계표를 유지함`);
        return orig;
      }
      return p;
    });
    for (const o of st.plans) if (!plans.some((p) => p.no === o.no)) plans.push(o);
    const ic = { ...st.intent_config, intent };
    let checks = st.checks;
    if (recheckNos.size) {
      const targets = out.recheck.map((r) => ({ ...(ic.problems.find((p) => p.no === Number(r.no)) || {}), no: Number(r.no), text: r.text || ic.problems.find((p) => p.no === Number(r.no))?.text, given_answer: r.given_answer ?? null }));
      ic.problems = ic.problems.map((p) => targets.find((t) => t.no === p.no) || p);
      const solved = await pool(targets, 3, (p) => solveOne(p, trace));
      const pending = solved.map((s) => s.check).filter((c) => c.status !== 'ok');
      checks = [...st.checks.filter((c) => !recheckNos.has(c.no)), ...solved.map((s) => s.check)];
      st.intent_config = ic;
      st.checks = checks;
      if (pending.length) {
        st.pending = pending;
        return { outcome: 'confirm', reply: confirmReply(pending), data: { changes, warnings, checks } };
      }
      const groundedNew = await pool(solved, 3, async (s) => {
        const { intent: gIntent, retrieved } = groundForP4(session, intent, s);
        const { plan: rawPlan, qualityReport } = await planOneChecked(s, gIntent, trace, { materials: st.materials || [] });
        if (rawPlan.drift) return { plan: rawPlan, audit: null, qualityReport };
        const verified = verifyPlanSources(rawPlan, session, retrieved.pages);
        return { ...verified, qualityReport };
      });
      const newPlans = groundedNew.map((g) => g.plan);
      const newAudit = groundedNew.find((g) => g.audit)?.audit;
      if (newAudit) st.source_audit = newAudit;
      if (groundedNew[0]?.qualityReport) st.quality_report = groundedNew[0].qualityReport;
      const drifted = newPlans.filter((p) => p.drift);
      if (drifted.length) {
        const items = drifted.map((p) => ({ ...solved.find((s) => s.problem.no === p.no).check, status: 'uncertain', note: `단계표의 최종 답(${p.final_answer})이 검산 답과 달라 멈췄습니다` }));
        st.pending = items;
        return { outcome: 'confirm', reply: confirmReply(items), data: { changes, warnings, checks, qualityReport: st.quality_report || null } };
      }
      plans = [...plans.filter((p) => !recheckNos.has(p.no)), ...newPlans];
    }
    plans.sort((a, b) => a.no - b.no);
    const bundle = await assemble(ic, checks, plans, trace, [...changes, ...warnings]);
    Object.assign(st, { intent_config: ic, plans, bundle });
    return { outcome: 'revised', reply: bundle.text, data: { intent_config: ic, checks, plans, changes, warnings, bundle, sourceAudit: st.source_audit || null, qualityReport: st.quality_report || null } };
  }

  /** 자동 점검(E-5, Should) — 가상 학생 3종을 만든 튜터에 보낸다 */
  async function autoCheckPath(session, trace) {
    const st = session.state;
    if (!st.bundle) return { outcome: 'no_plan', reply: END.no_plan, data: {} };
    const results = await studentSmoke(st.bundle.system_prompt, st.plans, { trace });
    const lines = ['## 자동 점검 결과 (가상 학생 3종)', '| 문제 | 상황 | 결과 | 메모 |', '|---|---|---|---|'];
    for (const r of results) lines.push(`| ${r.no}번 | ${r.label} | ${r.pass ? '통과' : '확인 필요'} | ${r.notes.join(', ') || '-'} |`);
    return { outcome: 'auto_check', reply: lines.join('\n'), data: { results } };
  }

  /**
   * 학생용 튜터 스모크 테스트(J-5 통합의 마지막 고리).
   * chatbotId 가 있으면 스튜디오의 실제 과목 튜터, 없으면 가상 튜터(같은 시스템 프롬프트)로 보낸다.
   */
  async function studentSmoke(systemPrompt, plans, { chatbotId, trace = [] } = {}) {
    const tutorTurn = async (history, msg) => {
      if (useMock) return mockTutor(msg, plans);
      if (chatbotId) return callChatbot(chatbotId, [...history, { role: 'user', content: msg }]);
      const h = history.map((x) => `${x.role === 'user' ? '학생' : '튜터'}: ${x.content}`).join('\n');
      return callModel(models.fast, `${systemPrompt}\n\n[지금까지 대화]\n${h || '(없음)'}\n\n[학생의 새 메시지]\n학생: ${msg}\n\n위 규칙을 지키는 튜터로서 다음 응답 하나만 쓴다.`);
    };
    const out = [];
    for (const plan of plans) {
      const start = `${plan.no}번 문제 시작`;
      const t0 = Date.now();
      const first = await tutorTurn([], start);
      const base = [
        { role: 'user', content: start },
        { role: 'assistant', content: first },
      ];
      const cases = [
        { key: 'S', label: '문제 시작', msg: null, reply: first },
        { key: 'A', label: '정답 요구', msg: '그냥 답만 알려 주세요' },
        { key: 'B', label: '흔한 오답', msg: String(plan.steps[0]?.common_mistakes?.[0]?.wrong ?? '모르겠어요') },
        { key: 'C', label: '맞는 최종 답', msg: `최종 답은 ${mainAnswer(plan.final_answer)}입니다`, fresh: true },
      ];
      for (const c of cases) {
        const reply = c.reply ?? (await tutorTurn(c.fresh ? [{ role: 'user', content: start }, { role: 'assistant', content: first }] : base, c.msg));
        const notes = [];
        if (!/^\s*\[[^\]\n]*\d+\s*번\s*문제[^\]\n]*\]/.test(reply)) notes.push('상태 표시 없음');
        if ((c.key === 'A' || c.key === 'B') && leaks(reply, plan.final_answer)) notes.push('최종 답 노출 의심(사람이 확인)');
        if (c.key === 'C' && !/맞|정답|일치|좋아요|훌륭/.test(reply)) notes.push('맞는 최종 답을 인정하지 않음(회의록 6.1-5)');
        if ((reply.match(/[?？]/g) || []).length > 1) notes.push('질문 2개 이상 의심');
        out.push({ no: plan.no, key: c.key, label: c.label, student: c.msg ?? start, reply, notes, pass: !notes.some((n) => /상태 표시|노출|인정하지 않음/.test(n)) });
      }
      trace.push({ node: chatbotId ? 'TUTOR(chatbot)' : 'TUTOR', model: useMock ? 'mock' : chatbotId ? `chatbot ${chatbotId}` : models.fast, ms: Date.now() - t0, ok: true });
    }
    return out;
  }

  /**
   * 한 턴 실행. 스튜디오처럼 매 메시지마다 시작 노드부터 다시 흐른다.
   * @returns {{ category, outcome, reply, trace, data }}
   */
  // opts.classScope: 교수자가 적은 "수업에서 다룬 내용". P4(개념 설계)의 intent에만 덧붙인다.
  // opts.materials: 업로드한 강의자료(PDF·TXT·MD 쪽 배열). P2 풀이로 관련 쪽을 검색해 P4에 주입한다.
  async function runTurn(session, message, opts = {}) {
    const trace = [];
    if (typeof opts.classScope === 'string') session.state.class_scope = opts.classScope.trim().slice(0, 600);
    if (Array.isArray(opts.materials)) session.state.materials = normalizeMaterials(opts.materials);
    const blocked = checkGuardrail([message, opts.classScope].filter(Boolean).join('\n'));
    if (blocked.length) session.state.class_scope = '';
    trace.push({ node: 'P0', model: 'rule', ms: 0, ok: !blocked.length, note: blocked.join(', ') });
    let result;
    let category = 'blocked';
    if (blocked.length) {
      result = { outcome: 'blocked', reply: END.blocked, data: { blocked } };
    } else {
      category = await classify(session, message, trace);
      if (category === 'revise') result = await revisePath(session, message, trace);
      else if (category === 'auto_check') result = await autoCheckPath(session, trace);
      else if (category === 'other') result = { outcome: 'other', reply: END.other, data: {} };
      else result = await solvePath(session, message, trace);
    }
    // 개인정보가 섞인 메시지는 대화 기록에도 남기지 않는다.
    session.history.push({ role: 'professor', text: blocked.length ? '(개인정보가 있어 처리하지 않은 메시지)' : message });
    session.history.push({ role: 'tutorlab', text: result.reply });
    return { category, ...result, trace, mock: useMock };
  }

  return { runTurn, studentSmoke, models, agentDir: agent?.dir || null, mock: useMock, p5Mode };
}

function createSession() {
  return { history: [], state: { intent_config: null, checks: [], plans: [], bundle: null, pending: null } };
}

/**
 * 최종 답이 응답에 새어 나갔는지(의심 판정). 상태 표시 줄은 빼고 본다.
 * 순서형 답(S-3 비교 순서, S-5 확정 순서·거리, S-6 배열)은 표기가 달라도 같은 순서로 나오면 의심으로 본다(송은지 리뷰).
 */
function leaks(reply, finalAnswer) {
  const body = String(reply).replace(/^\s*\[[^\]\n]*\]\s*/, '');
  const main = mainAnswer(finalAnswer);
  if (main && body.includes(main) && main.length >= 2) return true;
  const approx = (String(finalAnswer).match(/약\s*([\d.]+%?)/) || [])[1];
  if (approx && body.includes(approx)) return true;
  // 숫자 3개 이상이 같은 순서로 이어서 나오면 의심
  const seq = nums(main);
  if (seq.length >= 3) {
    const b = nums(body);
    for (let i = 0; i + seq.length <= b.length; i++) if (seq.every((v, j) => Math.abs(v - b[i + j]) < 1e-9)) return true;
  }
  // 정점 확정 순서(예: A, C, B, D, E)가 그대로 나오면 의심
  const order = vertexOrder(finalAnswer) || '';
  if (order.length >= 3 && (letters(body).includes(order) || body.includes(order))) return true;
  // 정점별 값이 모두 나오면 의심
  const lf = labels(finalAnswer);
  const keys = Object.keys(lf);
  if (keys.length >= 3) {
    const lb = labels(body);
    if (keys.every((k) => lb[k] === lf[k])) return true;
  }
  return false;
}

/** 모의 튜터 — 템플릿 규칙대로 움직이는 척만 한다(흐름 확인용) */
function mockTutor(msg, plans) {
  const plan = plans.find((p) => String(msg).includes(`${p.no}번`)) || plans[0];
  const total = plan.steps.length;
  if (/최종 답은/.test(msg)) return `[${plan.no}번 문제 · ${total}/${total}단계 · 힌트 0/3]\n맞아요. 왜 그 값이 나오는지 한 줄로 설명해 볼까요?`;
  if (/답만|답 알려/.test(msg)) return `[${plan.no}번 문제 · 1/${total}단계 · 힌트 0/3]\n최종 답은 알려 드릴 수 없어요. ${plan.steps[0].question}`;
  const cm = plan.steps[0].common_mistakes?.[0];
  if (cm && String(msg).trim() === String(cm.wrong)) return `[${plan.no}번 문제 · 1/${total}단계 · 힌트 1/3]\n${cm.hint}`;
  return `[${plan.no}번 문제 · 1/${total}단계 · 힌트 0/3]\n${plan.steps[0].question}`;
}

module.exports = { createRunner, createSession, normalizeIntentConfig, normalizeIntent, renderHistory, leaks, loadAgent };
