// Grounded Concept RAG 단위 테스트. 실행: node --test workflow/test/materials.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeMaterials,
  retrieveRelevantPages,
  verifyStepSources,
  enrichMockPlanWithSources,
  parseSource,
} = require('../materials');

// 가상의 강의자료(실제 수업 자료 아님)
const SORT = {
  name: '4주차_정렬.pdf',
  pages: [
    '4주차 강의 개요: 정렬 알고리즘의 종류와 시간 복잡도',
    '버블 정렬은 인접한 두 원소를 비교해 교환합니다. 시간 복잡도는 O(n^2)입니다.',
    '선택 정렬은 가장 작은 원소를 골라 앞으로 보냅니다.',
    '삽입 정렬은 이미 정렬된 부분에 원소를 끼워 넣습니다.',
  ],
};
const SEARCH = {
  name: '5주차 이진 탐색',
  pages: ['이진 탐색은 정렬된 배열에서 중간 값을 비교해 탐색 범위를 절반으로 줄입니다.', '', 'lower bound는 target 이상인 첫 위치를 찾습니다.'],
};
const MATERIALS = [SORT, SEARCH];

const plan = (steps) => ({ no: 1, final_answer: '3', steps });

test('normalizeMaterials: 비정상 항목 제거, 쪽 번호 보존, 개수·쪽수 제한', () => {
  const raw = [
    null,
    { name: 'x' },
    { name: '빈 자료', pages: ['', '   '] },
    { name: '  강의 1  ', pages: ['첫 쪽', 42, null, '넷째 쪽', '', '  '] },
    { name: '강의 1', pages: ['중복 이름'] },
    { pages: ['이름 없음'] },
  ];
  const out = normalizeMaterials(raw);
  assert.equal(out.length, 3);
  assert.deepEqual(out[0], { name: '강의 1', pages: ['첫 쪽', '42', '', '넷째 쪽'], chars: 9 });
  assert.equal(out[1].name, '강의 1 (2)');
  assert.equal(out[2].name, '자료3');
  assert.deepEqual(normalizeMaterials('nope'), []);

  const many = Array.from({ length: 20 }, (_, i) => ({ name: `m${i}`, pages: Array.from({ length: 100 }, (_, j) => `p${j + 1}`) }));
  const capped = normalizeMaterials(many);
  assert.equal(capped.length, 12);
  assert.ok(capped.every((m) => m.pages.length === 80));
});

test('retrieveRelevantPages: 작은 자료는 원래 순서대로 전부 포함', () => {
  const { pages, promptBlock } = retrieveRelevantPages(MATERIALS, '버블 정렬', { maxPages: 10, maxChars: 6000 });
  assert.deepEqual(
    pages.map((p) => `${p.name}:${p.page}`),
    ['4주차_정렬.pdf:1', '4주차_정렬.pdf:2', '4주차_정렬.pdf:3', '4주차_정렬.pdf:4', '5주차 이진 탐색:1', '5주차 이진 탐색:3'],
  );
  assert.match(promptBlock, /^<자료 name="4주차_정렬\.pdf" page="1">\n4주차 강의 개요/);
  assert.equal(promptBlock.split('</자료>').length - 1, 6);
});

test('retrieveRelevantPages: 넘치면 점수 순으로 뽑아 원래 순서로 정렬', () => {
  const { pages } = retrieveRelevantPages(MATERIALS, '이진 탐색 lower bound 정렬된 배열', { maxPages: 2, maxChars: 6000 });
  assert.equal(pages.length, 2);
  assert.deepEqual(pages.map((p) => `${p.name}:${p.page}`), ['5주차 이진 탐색:1', '5주차 이진 탐색:3']);
  assert.ok(pages.every((p) => p.score > 0));
});

test('retrieveRelevantPages: excerpt는 900자 이하, 자료 없으면 빈 promptBlock', () => {
  const long = { name: '긴 자료', pages: ['정렬 '.repeat(1000), '정렬 짧은 쪽'] };
  const { pages } = retrieveRelevantPages([long], '정렬', { maxPages: 6, maxChars: 6000 });
  assert.ok(pages.every((p) => p.excerpt.length <= 900));
  assert.equal(pages[0].excerpt.length, 900);
  assert.deepEqual(retrieveRelevantPages([], '정렬'), { pages: [], promptBlock: '' });
});

test('parseSource: 여러 출처 표기를 읽는다', () => {
  assert.deepEqual(parseSource('4주차_정렬 p.2'), { name: '4주차_정렬', start: 2, end: 2 });
  assert.deepEqual(parseSource('4주차_정렬 p.2-3'), { name: '4주차_정렬', start: 2, end: 3 });
  assert.deepEqual(parseSource('5주차 이진 탐색 3쪽'), { name: '5주차 이진 탐색', start: 3, end: 3 });
  assert.deepEqual(parseSource('자료 (pp. 1~2)'), { name: '자료', start: 1, end: 2 });
  assert.deepEqual(parseSource('slides page 4'), { name: 'slides', start: 4, end: 4 });
  assert.equal(parseSource('그냥 문장'), null);
});

test('verifyStepSources: 자료가 없으면 checked=false', () => {
  const p = plan([
    { id: 1, kind: 'concept', concept: '정렬', question: 'q', expected: 'a', source: '4주차_정렬 p.2' },
    { id: 2, question: 'q', expected: 'a' },
    { id: 3, question: 'task', expected: '3' },
  ]);
  const { plan: out, audit } = verifyStepSources(p, []);
  assert.deepEqual(audit, {
    checked: false,
    materialCount: 0,
    totalPages: 0,
    retrievedPages: [],
    totalConceptSteps: 2,
    groundedCount: 0,
    outOfScopeCount: 0,
    strippedInvalid: [],
  });
  assert.equal(out.steps[0].source, '4주차_정렬 p.2');
});

test('verifyStepSources: 유효 출처 정규화, 잘못된 출처 제거, 빈 출처는 범위 밖', () => {
  const p = plan([
    { id: 1, kind: 'concept', concept: '버블 정렬', question: 'q', expected: 'a', source: '4주차 정렬 2쪽' },
    { id: 2, kind: 'concept', concept: '이진 탐색', question: 'q', expected: 'a', source: '5주차_이진탐색.PDF p.1-3' },
    { id: 3, kind: 'concept', concept: '해시', question: 'q', expected: 'a', source: '7주차_해시 p.1' },
    { id: 4, kind: 'concept', concept: '삽입 정렬', question: 'q', expected: 'a', source: '4주차_정렬 p.9' },
    { id: 5, kind: 'concept', concept: '재귀', question: 'q', expected: 'a' },
    { id: 6, kind: 'task', question: 'task', expected: '3', source: '없는자료 p.1' },
  ]);
  const retrieved = retrieveRelevantPages(MATERIALS, '정렬').pages;
  const before = JSON.stringify(p);
  const { plan: out, audit } = verifyStepSources(p, MATERIALS, retrieved);
  assert.equal(JSON.stringify(p), before, '입력 plan을 바꾸지 않는다');

  const [s1, s2, s3, s4, s5, s6] = out.steps;
  assert.deepEqual([s1.source, s1.source_verified, s1.out_of_scope], ['4주차_정렬.pdf p.2', true, false]);
  assert.deepEqual([s2.source, s2.source_verified, s2.out_of_scope], ['5주차 이진 탐색 p.1-3', true, false]);
  assert.deepEqual([s3.source, s3.source_verified, s3.out_of_scope], [null, false, true]);
  assert.deepEqual([s4.source, s4.source_verified, s4.out_of_scope], [null, false, true]);
  assert.deepEqual([s5.source, s5.source_verified, s5.out_of_scope], [null, false, true]);
  assert.deepEqual([s6.source, s6.source_verified, s6.out_of_scope], [null, false, false]);

  assert.equal(audit.checked, true);
  assert.equal(audit.materialCount, 2);
  assert.equal(audit.totalPages, 7);
  assert.equal(audit.totalConceptSteps, 5);
  assert.equal(audit.groundedCount, 2);
  assert.equal(audit.outOfScopeCount, 3);
  assert.deepEqual(audit.strippedInvalid.map((x) => x.stepId), [3, 4, 6]);
  assert.equal(audit.strippedInvalid[0].rawSource, '7주차_해시 p.1');
  assert.match(audit.strippedInvalid[1].reason, /4쪽까지/);
  assert.ok(audit.retrievedPages.every((r) => !('excerpt' in r) && typeof r.page === 'number'));
});

test('verifyStepSources: kind 없는 옛 형식은 마지막 단계만 과제로 본다', () => {
  const p = plan([
    { id: 1, question: 'q', expected: 'a', source: '4주차_정렬 p.3' },
    { id: 2, question: 'q', expected: 'a' },
    { id: 3, question: 'task', expected: '3' },
  ]);
  const { plan: out, audit } = verifyStepSources(p, MATERIALS);
  assert.equal(audit.totalConceptSteps, 2);
  assert.equal(audit.groundedCount, 1);
  assert.equal(audit.outOfScopeCount, 1);
  assert.equal(out.steps[2].out_of_scope, false);
});

test('enrichMockPlanWithSources: 겹치는 쪽을 출처로 달고, 없으면 범위 밖', () => {
  const p = plan([
    { id: 1, kind: 'concept', concept: '버블 정렬', goal: '인접 원소 교환 이해', question: '버블 정렬은 어떻게 동작하나요?', expected: 'a' },
    { id: 2, kind: 'concept', concept: '이진 탐색', question: '탐색 범위는 어떻게 줄어드나요?', expected: 'a' },
    { id: 3, kind: 'concept', concept: '다익스트라', question: '최단 경로는 어떻게 구하나요?', expected: 'a' },
    { id: 4, kind: 'task', question: '과제', expected: '3' },
  ]);
  const out = enrichMockPlanWithSources(p, MATERIALS);
  assert.equal(out.steps[0].source, '4주차_정렬.pdf p.2');
  assert.equal(out.steps[1].source, '5주차 이진 탐색 p.1');
  assert.deepEqual([out.steps[2].source, out.steps[2].out_of_scope], [null, true]);
  assert.equal(out.steps[3].source, null);

  // 붙인 출처는 검증을 그대로 통과한다.
  const { audit } = verifyStepSources(out, MATERIALS);
  assert.equal(audit.groundedCount, 2);
  assert.equal(audit.outOfScopeCount, 1);
  assert.deepEqual(audit.strippedInvalid, []);

  assert.deepEqual(enrichMockPlanWithSources(p, []), p);
});
