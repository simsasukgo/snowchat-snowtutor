// P0 가드레일 — 스튜디오에서는 시작 노드의 조직 보안 정책과 가드레일 노드(PII 차단·금칙어)가 맡는다.
// 로컬 러너는 같은 역할을 이 규칙으로 흉내 낸다. 값 자체는 돌려주지 않고 종류만 돌려준다.
// lib/guardrail.ts 와 달리 "7자리 숫자=학번" 규칙은 쓰지 않는다. 계산 문제의 큰 수(1000000 등)를 막아 버리기 때문이다.

const RULES = [
  { label: '주민등록번호', re: /(?<!\d)\d{6}\s?-\s?[1-4]\d{6}(?!\d)/ },
  { label: '전화번호', re: /(?<!\d)01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)/ },
  { label: '이메일 주소', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/ },
  { label: '학번', re: /(?:학\s*번|학생\s*번호|student\s*id)\s*(?:은|는|이|:|=)?\s*\d{5,10}/i },
  { label: '이름', re: /(?:제|내|저의|나의)\s*(?:이름|성함)\s*(?:은|는|이|:)\s*[가-힣]{2,4}/ },
  { label: 'API 키·비밀번호', re: /(sk-[A-Za-z0-9_-]{16,}|비밀번호\s*[:：]\s*\S+|password\s*[:=]\s*\S+)/i },
];

function checkGuardrail(text) {
  return RULES.filter((r) => r.re.test(String(text ?? ''))).map((r) => r.label);
}

module.exports = { checkGuardrail, RULES };
