// 스토어 신청용 샘플 과목 튜터 붙여넣기 파일을 만듭니다 (H-3·H-4).
//   node tutor/build-sample.js [--samples=<폴더>] [--ids=S-1,S-2,S-3]
// 결과: tutor/sample/샘플튜터_지침.txt, tutor/sample/샘플튜터_추천질문.txt

const fs = require('node:fs');
const path = require('node:path');
const { buildTutorPrompt } = require('./bundle');
const { TEMPLATE_VERSION } = require('./template');

const ROOT = path.resolve(__dirname, '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, '').split('=');
  return [k, v.join('=')];
}));
const samplesDir = path.resolve(ROOT, args.samples || 'samples');
const ids = (args.ids || 'S-1,S-2,S-3').split(',');

const K1 = JSON.parse(fs.readFileSync(path.join(samplesDir, 'K-1_샘플_기준단계표.json'), 'utf8'));
const picked = ids.map((id, i) => {
  const p = K1.problems.find((x) => x.id === id);
  if (!p) throw new Error(`${id} 없음`);
  return { ...p, no: i + 1 };
});

const prompt = buildTutorPrompt(picked, { course: '튜터랩 샘플(확률·알고리즘)' });
// 추천 질문은 최대 10개, 질문당 100자(스튜디오 프로필 탭).
const questions = [...picked.map((p) => `${p.no}번 문제 시작`), '지금 단계 힌트 줘', '내 답이 맞는지 확인해 줘', '내 풀이 기록 보여 줘'];
if (questions.length > 10 || questions.some((q) => q.length > 100)) throw new Error('추천 질문 한도 초과');

const outDir = path.join(__dirname, 'sample');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, '샘플튜터_지침.txt'), `${prompt}\n`);
fs.writeFileSync(path.join(outDir, '샘플튜터_추천질문.txt'), `${questions.join('\n')}\n`);
console.log(`템플릿 ${TEMPLATE_VERSION} · ${ids.join(', ')} · 지침 ${prompt.length}자 · 추천 질문 ${questions.length}개`);
