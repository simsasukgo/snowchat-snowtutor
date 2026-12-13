// 과제 파일이나 붙여 넣은 문항에 정답 줄이 섞여 있으면 문항에서 떼어 낸다.
// 문항은 학생 배부용 자료에 그대로 인쇄되므로 정답이 남으면 안 된다.

const LABEL = "(?:정답|모범\\s*답안?)";
// "## 정답", "[정답 및 풀이]", "해설"처럼 정답 묶음을 여는 제목 줄
const HEADING = /^(?:정답|모범\s*답안?|해설|정답\s*(?:및|과|·|\/|&)?\s*(?:풀이|해설)|(?:풀이|해설)\s*(?:및|과|·|\/|&)\s*정답|answers?(?:\s*key)?)$/i;
const NEXT_PROBLEM = /^[\s#*>\[【(-]*문제/;
const PAREN = new RegExp(`\\s*[(（]\\s*(?:${LABEL}|답|answer)\\s*[:：=]\\s*([^()（）]*)[)）]`, "gi");
const LABELLED = new RegExp(`(?:^|[\\s*>.•\\[【(-])(?:${LABEL})\\s*(?:\\*\\*)?\\s*[\\]】]?\\s*[:：=]`);
const LINE_START = /^[\s#*>•-]*(?:답|answer)\s*(?:\*\*)?\s*[:：]/i;
// "[정답] 4"처럼 괄호 제목 뒤에 값을 붙인 줄
const BRACKET = new RegExp(`^[\\s#*>•-]*[\\[【]\\s*${LABEL}\\s*[\\]】]\\s*(\\S.*)$`);
// "정답 [3, 1, 4]"처럼 콜론 없이 값만 적은 줄. 한글이 뒤따르면 지시문으로 보고 남긴다.
const BARE = /^[\s#*>•-]*정답\s+((?=[[(\d-]|[A-Ea-e]\b)[^가-힣]+)$/;

const clean = (v: string) => v.replace(/\*\*/g, "").replace(/^[\s\]】:：=]+|\s+$/g, "").trim();
const isBlank = (v: string) => /^[_\s.·()□]*$/.test(v);

export function splitAnswerLines(text: string): { problem: string; answers: string[]; removed: boolean } {
  const kept: string[] = [];
  const answers: string[] = [];
  let removed = false;
  let block: string[] | null = null;
  const take = (value: string) => {
    const v = clean(value);
    if (v && !isBlank(v)) answers.push(v);
    removed = true;
  };
  const closeBlock = () => {
    // 제목 아래가 한 줄짜리 짧은 값일 때만 정답으로 쓴다.
    if (block?.length === 1 && block[0].length <= 100) take(block[0]);
    block = null;
  };

  for (const raw of String(text ?? "").split(/\r?\n/)) {
    if (block) {
      if (!NEXT_PROBLEM.test(raw)) {
        if (raw.trim()) block.push(raw.trim());
        continue;
      }
      closeBlock();
    }
    const title = raw.replace(/^[\s#*>•\[【(-]+|[\s*\]】):：]+$/g, "");
    if (HEADING.test(title)) {
      block = [];
      removed = true;
      continue;
    }
    let line = raw.replace(PAREN, (_m, v: string) => {
      take(v);
      return "";
    });
    const hit = LABELLED.exec(line) ?? LINE_START.exec(line);
    const bare = hit ? null : (BRACKET.exec(line) ?? BARE.exec(line));
    if (hit) {
      take(line.slice(hit.index + hit[0].length));
      line = line.slice(0, hit.index);
    } else if (bare) {
      take(bare[1]);
      line = "";
    }
    // 정답을 떼고 남은 것이 기호뿐이면 줄을 버린다.
    if (line !== raw && !/[0-9A-Za-z가-힣]/.test(line)) continue;
    kept.push(line.trimEnd());
  }
  closeBlock();

  return { problem: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(), answers, removed };
}
