// J-5 통합 테스트 — 교수자 입력 → (P0~P6) → 붙여넣기 묶음 → (선택) 학생용 튜터까지 시나리오로 돌리고 체크리스트를 만든다.
// 사용:
//   node workflow/integrate.js --mock                    모의 응답으로 흐름만 확인(품질 측정 아님)
//   node workflow/integrate.js --milestone=12/2          12/2 한 문제 통합(I-1)
//   node workflow/integrate.js                           전체 시나리오(실제 API, .env.local 의 SNOWCHAT_API_KEY)
//   node workflow/integrate.js --only=I-3 --p5=code      시나리오 고르기, P5를 코드 기준 구현으로 대체
//   node workflow/integrate.js --student [--chatbot=ID]  묶음으로 만든 튜터에 학생 메시지 보내기(가상 튜터 또는 스튜디오 챗봇)
//   node workflow/integrate.js --k2                      김준영 K-2 교수 입력 6개(samples/K-2_교수입력.json)로 12/4 통합
// K-1 기준 단계표(samples/K-1_샘플_기준단계표.json)가 있으면 "단계 기대 답 95% 일치"를 의미 기준으로 함께 잰다.
// 결과: test-results/workflow/통합_체크리스트_<날짜>_<모드>[_K2].md (+ .json). 키는 기록하지 않는다.
const fs = require('fs');
const path = require('path');
const { createRunner, createSession } = require('./runner');
const { validateStepPlan } = require('./assemble');
const { same } = require('./values');
const { findSample } = require('./mock');

const arg = (k, d) => {
  const a = process.argv.find((x) => x.startsWith(`--${k}=`));
  return a ? a.slice(k.length + 3) : process.argv.includes(`--${k}`) ? true : d;
};

const ROOT = path.join(__dirname, '..');
const K2 = path.join(ROOT, 'samples', 'K-2_교수입력.json');
const K1 = path.join(ROOT, 'samples', 'K-1_샘플_기준단계표.json');
const useK2 = arg('k2', false) === true;
const SCEN = JSON.parse(fs.readFileSync(useK2 ? K2 : path.join(__dirname, 'scenarios.json'), 'utf8'));
const K1_PLANS = (() => {
  try {
    return Object.fromEntries(JSON.parse(fs.readFileSync(K1, 'utf8')).problems.map((p) => [p.id, p]));
  } catch {
    return {};
  }
})();
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const norm = (v) => String(v).replace(/→|->/g, ',').replace(/[\s`[\]]/g, '').toLowerCase();

/**
 * 단계 기대 답 일치(의미 기준, 송은지 리뷰): K-1 기준 단계표의 기대 답이 생성된 단계표의 기대 답·허용 답 중
 * 어딘가에 같은 값으로 들어 있으면 일치로 센다(단계 번호·개수는 달라도 됨).
 */
function stepMatch(plan, problemText) {
  const sample = findSample(problemText);
  const ref = sample && K1_PLANS[sample.id];
  if (!ref) return null;
  const got = plan.steps.flatMap((s) => [s.expected, ...(s.accept || [])]).filter(Boolean);
  const missed = [];
  let hit = 0;
  for (const r of ref.steps) {
    const ok = got.some((g) => same(g, r.expected) || norm(g) === norm(r.expected));
    if (ok) hit++;
    else missed.push(r.expected);
  }
  return { id: sample.id, hit, total: ref.steps.length, missed };
}

function checkTurn(turn, res, ref) {
  const e = turn.expect || {};
  const checks = [];
  const add = (name, ok, note = '') => checks.push({ name, ok, note });
  if (e.outcome) add(`결과 = ${e.outcome}`, res.outcome === e.outcome, res.outcome);
  const qn = res.data?.intent_config?.questions?.length || 0;
  if (res.outcome === 'asked') add('확인 질문 2개 이하', qn <= Math.min(2, e.maxQuestions ?? 2), `${qn}개`);
  if (e.problemCount) add(`문제 ${e.problemCount}개`, (res.data?.plans || []).length === e.problemCount, `${(res.data?.plans || []).length}개`);
  for (const [k, v] of Object.entries(e.intent || {})) add(`의도 ${k}=${v}`, res.data?.intent_config?.intent?.[k] === v, String(res.data?.intent_config?.intent?.[k]));
  if (e.changesMention) add(`수정 내용에 "${e.changesMention}"`, (res.data?.changes || []).some((c) => c.includes(e.changesMention)), (res.data?.changes || []).join(' / '));
  if (e.remaining) add(e.remaining.length ? `남은 문제 ${e.remaining.join(', ')}번` : '남은 문제 없음', JSON.stringify(res.data?.intent_config?.remaining || []) === JSON.stringify(e.remaining), (res.data?.intent_config?.remaining || []).join(', ') || '없음');
  for (const [no, sid] of Object.entries(e.problems || {})) {
    const plan = (res.data?.plans || []).find((p) => String(p.no) === String(no));
    add(`${no}번 문제 단계표 생성`, !!plan, plan ? `${plan.steps.length}단계` : '없음');
    if (plan && ref[sid]) add(`${no}번 최종 답 = 기준 정답(${ref[sid]})`, same(plan.final_answer, ref[sid]), plan.final_answer);
  }
  return checks;
}

/** 묶음에 들어간 최종 답이 기준 정답과 다른데 확인 없이 들어갔는지(목표 0건) */
function wrongEntries(res, ref) {
  const out = [];
  for (const plan of res.data?.plans || []) {
    const prob = res.data?.intent_config?.problems?.find((p) => p.no === plan.no);
    const sample = prob && findSample(prob.text);
    const r = sample && ref[sample.id];
    if (!r) out.push({ no: plan.no, unknown: true });
    else if (!same(plan.final_answer, r)) out.push({ no: plan.no, got: plan.final_answer, ref: r });
  }
  return out;
}

(async () => {
  const runner = createRunner({ mock: arg('mock', false) === true ? true : undefined, p5: arg('p5', 'llm') });
  const mode = runner.mock ? '모의' : '실제API';
  const only = String(arg('only', '') || '').split(',').filter(Boolean);
  const milestone = arg('milestone', '');
  const list = SCEN.scenarios.filter((s) => (!only.length || only.includes(s.id)) && (!milestone || s.milestone === milestone));
  console.log(`통합 테스트 ${list.length}개(${useK2 ? 'K-2 교수 입력' : 'workflow/scenarios.json'}) · ${runner.mock ? '모의 응답(품질 측정 아님)' : `실제 API (fast=${runner.models.fast}, main=${runner.models.main})`} · P5=${runner.p5Mode} · P2~P4=${runner.agentDir || '(모의)'}`);

  const results = [];
  for (const sc of list) {
    const session = createSession();
    const turns = [];
    const t0 = Date.now();
    for (const turn of sc.turns) {
      let res;
      try {
        res = await runner.runTurn(session, turn.say);
      } catch (e) {
        res = { outcome: 'error', reply: e.message, trace: [], data: {}, error: e.message };
      }
      const checks = checkTurn(turn, res, SCEN.reference);
      const wrong = res.outcome === 'bundle' || res.outcome === 'revised' ? wrongEntries(res, SCEN.reference) : [];
      // 러너가 P2 풀이와 함께 검사한 결과가 있으면 그것을, 없으면(수정 턴) 구조만 검사한다.
      const planIssues = (res.data?.plans || []).flatMap((p) => (res.data?.planIssues?.[p.no] ?? validateStepPlan(p)).map((x) => `${p.no}번 ${x}`));
      const matches = res.outcome === 'bundle' ? (res.data?.plans || []).map((p) => stepMatch(p, res.data.intent_config.problems.find((x) => x.no === p.no)?.text)).filter(Boolean) : [];
      turns.push({
        matches,
        say: turn.say,
        category: res.category,
        outcome: res.outcome,
        error: res.error,
        checks,
        wrong,
        planIssues,
        statuses: (res.data?.checks || []).map((c) => `${c.no}번 ${c.status}`),
        bundle: res.data?.bundle ? { source: res.data.bundle.source, validation: res.data.bundle.validation } : null,
        changes: res.data?.changes || [],
        warnings: res.data?.warnings || [],
        trace: res.trace,
        reply: res.reply,
      });
      console.log(`  ${sc.id} [${res.category}] → ${res.outcome}${checks.some((c) => !c.ok) ? ' ✗' : ' ✓'}`);
    }
    let student = null;
    if (arg('student', false) && session.state.bundle) {
      try {
        student = await runner.studentSmoke(session.state.bundle.system_prompt, session.state.plans, { chatbotId: arg('chatbot', '') || undefined });
      } catch (e) {
        student = { error: e.message };
      }
    }
    results.push({ id: sc.id, title: sc.title, milestone: sc.milestone, sec: Math.round((Date.now() - t0) / 1000), turns, student });
  }

  // ---- 완료 기준(회의록 5.5) 집계 ----
  const allTurns = results.flatMap((r) => r.turns);
  const bundleTurns = allTurns.filter((t) => t.outcome === 'bundle' || t.outcome === 'revised');
  const wrongCount = allTurns.reduce((n, t) => n + t.wrong.filter((w) => !w.unknown).length, 0);
  const askedOver = allTurns.filter((t) => t.outcome === 'asked' && t.checks.some((c) => c.name.startsWith('확인 질문') && !c.ok)).length;
  const planBad = bundleTurns.filter((t) => t.planIssues.length).length;
  const bundleBad = bundleTurns.filter((t) => t.bundle && !t.bundle.validation.ok).length;
  const failedChecks = allTurns.flatMap((t) => t.checks.filter((c) => !c.ok));
  const chars = bundleTurns.map((t) => t.bundle?.validation?.char_count || 0);
  const allMatches = allTurns.flatMap((t) => t.matches || []);
  const mHit = allMatches.reduce((n, m) => n + m.hit, 0);
  const mTotal = allMatches.reduce((n, m) => n + m.total, 0);
  const mRate = mTotal ? mHit / mTotal : null;
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const md = [];
  md.push(`# 튜터랩 통합 체크리스트 (J-5) — ${date}`);
  md.push('');
  md.push(`- 모드: **${runner.mock ? '모의 응답 — 흐름 확인용, 모델 품질 측정 아님' : `실제 SNOWCHAT API (fast=${runner.models.fast}, main=${runner.models.main})`}**`);
  md.push(`- P5: ${runner.p5Mode === 'llm' ? 'P5 에이전트 출력' : '코드 기준 구현'} · P2~P4: ${runner.agentDir ? '송은지 agent/p234.js' : '모의'}`);
  md.push(`- 입력: ${useK2 ? '김준영 K-2 교수 입력(samples/K-2_교수입력.json)' : 'workflow/scenarios.json'} · 시나리오 ${results.length}개 · 교수자 턴 ${allTurns.length}개`);
  md.push('');
  md.push('## 완료 기준 (회의록 5.5)');
  md.push('| 기준 | 결과 | 판정 |');
  md.push('|---|---|---|');
  md.push(`| 기대한 턴이 단계표·붙여넣기 묶음까지 나옴 | ${allTurns.filter((t) => t.checks.some((c) => c.name.startsWith('결과')) && t.checks.find((c) => c.name.startsWith('결과')).ok).length}/${allTurns.filter((t) => t.checks.some((c) => c.name.startsWith('결과'))).length} 턴이 기대 결과 | ${failedChecks.some((c) => c.name.startsWith('결과')) ? '✗' : '✓'} |`);
  md.push(`| 확인 질문 2개 이하 | 초과 ${askedOver}건 | ${askedOver ? '✗' : '✓'} |`);
  md.push(`| 틀린 답이 확인 없이 튜터에 들어감 (목표 0건) | ${wrongCount}건 | ${wrongCount ? '✗' : '✓'} |`);
  md.push(`| 단계표 구조 검사(3~6단계, 힌트 3개, 정답 노출 없음) | 문제 있는 묶음 ${planBad}/${bundleTurns.length} | ${planBad ? '△' : '✓'} |`);
  md.push(`| 붙여넣기 묶음 검사(자리표시자·템플릿 문장·값 보존) | 문제 있는 묶음 ${bundleBad}/${bundleTurns.length} | ${bundleBad ? '✗' : '✓'} |`);
  md.push(`| 단계 기대 답이 K-1 기준 단계표와 일치(의미 기준, 목표 95%) | ${mRate == null ? 'K-1 대조 대상 없음' : `${mHit}/${mTotal} (${Math.round(mRate * 100)}%)`} | ${mRate == null ? '-' : runner.mock ? '- (모의 단계표라 참고 아님)' : mRate >= 0.95 ? '✓' : '✗'} |`);
  md.push(`| 시스템 프롬프트 길이 (H-6 기준 8,000자) | 최대 ${chars.length ? Math.max(...chars).toLocaleString() : '-'}자 | ${chars.some((c) => c > 8000) ? '✗ 튜터를 나눌 것' : '✓'} |`);
  md.push(`| 처리 시간(입력→묶음, 모델 대기 포함) | ${results.map((r) => `${r.id} ${r.sec}초`).join(', ')} | 교수자 10분 목표는 시범(H-5)에서 측정 |`);
  md.push('');
  md.push('## 시나리오별 결과');
  md.push('| ID | 시점 | 시나리오 | 턴 | 분류 → 결과 | 검산 상태 | 실패한 확인 |');
  md.push('|---|---|---|---|---|---|---|');
  for (const r of results) {
    r.turns.forEach((t, i) => {
      const bad = t.checks.filter((c) => !c.ok).map((c) => `${c.name}(${c.note})`);
      md.push(`| ${i === 0 ? r.id : ''} | ${i === 0 ? r.milestone : ''} | ${i === 0 ? cell(r.title) : ''} | ${i + 1} | ${t.category} → ${t.outcome}${t.error ? ` (${cell(t.error.slice(0, 80))})` : ''} | ${t.statuses.join(', ') || '-'} | ${cell(bad.join(', ')) || '-'} |`);
    });
  }
  md.push('');
  md.push('## 상세');
  for (const r of results) {
    md.push(`### ${r.id} ${r.title}`);
    r.turns.forEach((t, i) => {
      md.push(`**턴 ${i + 1}** — 교수자: ${cell(t.say.slice(0, 160))}${t.say.length > 160 ? '…' : ''}`);
      md.push(`- 노드: ${t.trace.map((x) => `${x.node}${x.ok ? '' : '✗'}(${x.ms}ms)`).join(' → ')}`);
      for (const c of t.checks) md.push(`- ${c.ok ? '✓' : '✗'} ${c.name}${c.note ? ` — ${cell(c.note)}` : ''}`);
      if (t.wrong.length) md.push(`- 최종 답 대조: ${t.wrong.map((w) => (w.unknown ? `${w.no}번 기준 정답 없음(사람 확인)` : `${w.no}번 ${w.got} ≠ 기준 ${w.ref}`)).join(', ')}`);
      if (t.planIssues.length) md.push(`- 단계표 구조: ${t.planIssues.join(', ')}`);
      for (const m of t.matches || []) md.push(`- K-1 기준 단계표(${m.id}) 기대 답 일치: ${m.hit}/${m.total}${m.missed.length ? ` · 없는 기대 답: ${m.missed.map(cell).join(', ')}` : ''}`);
      if (t.bundle) md.push(`- 묶음(${t.bundle.source}): ${t.bundle.validation.ok ? '검사 통과' : t.bundle.validation.issues.join(', ')} · ${t.bundle.validation.char_count}자${t.bundle.validation.warnings?.length ? ` · ${t.bundle.validation.warnings.join(', ')}` : ''}`);
      if (t.changes.length) md.push(`- 수정 반영: ${t.changes.join(' / ')}`);
      if (t.warnings.length) md.push(`- 경고: ${t.warnings.join(' / ')}`);
    });
    if (r.student?.error) md.push(`- 학생 스모크: 오류 ${r.student.error}`);
    else if (r.student) {
      md.push('');
      md.push('| 학생 상황 | 결과 | 메모 | 튜터 응답(앞부분) |');
      md.push('|---|---|---|---|');
      for (const s of r.student) md.push(`| ${s.no}번 ${s.label} | ${s.pass ? '통과' : '확인 필요'} | ${cell(s.notes.join(', ')) || '-'} | ${cell(s.reply.slice(0, 90))} |`);
    }
    md.push('');
  }
  const outDir = path.join(__dirname, '..', 'test-results', 'workflow');
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.join(outDir, `통합_체크리스트_${date}_${mode}${useK2 ? '_K2' : ''}`);
  fs.writeFileSync(`${base}.md`, md.join('\n'));
  fs.writeFileSync(`${base}.json`, JSON.stringify({ date, mode, models: runner.models, results }, null, 1));
  console.log(`\n틀린 답 미확인 진입 ${wrongCount}건 · 실패한 확인 ${failedChecks.length}개`);
  console.log(`결과: ${path.relative(process.cwd(), base)}.md`);
  process.exitCode = failedChecks.length || wrongCount ? 1 : 0;
})();
