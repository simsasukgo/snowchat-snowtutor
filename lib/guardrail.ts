// 입력 Guardrail: 개인정보·계정 정보가 섞여 들어오면 모델로 보내기 전에 막는다.
const RULES: { label: string; re: RegExp }[] = [
  { label: "주민등록번호", re: /\b\d{6}\s?-\s?[1-4]\d{6}\b/ },
  { label: "전화번호", re: /\b01[016789][-.\s]?\d{3,4}[-.\s]?\d{4}\b/ },
  { label: "이메일 주소", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ },
  { label: "학번(7자리 숫자)", re: /(?<![\d.])\d{7}(?![\d.])/ },
  { label: "API 키·비밀번호", re: /(sk-[A-Za-z0-9_-]{16,}|비밀번호\s*[:：]\s*\S+|password\s*[:=]\s*\S+)/i },
];

export function checkGuardrail(text: string): string[] {
  return RULES.filter((r) => r.re.test(text)).map((r) => r.label);
}
