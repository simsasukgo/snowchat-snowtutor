// 기능명세서 12.1 샘플 문제(팀 작성). 실제 수업 자료·학생 정보가 아니다.
import type { LabInput } from "./types";

export const SAMPLES: { label: string; answer?: string; input: LabInput }[] = [
  {
    label: "퀵소트 분할 (교수님 예시)",
    answer: "[3, 1, 4, 5, 8]",
    input: {
      title: "정렬 알고리즘 과제",
      problem: "배열 [5, 3, 8, 1, 4]를 퀵소트로 정렬한다. 피벗을 마지막 원소로 잡고 로무토 방식으로 분할할 때, 첫 분할이 끝난 뒤 배열은?",
      keyElements: "분할 정복\n피벗 선택\n피벗 기준 분할 결과",
      commonMistakes: "첫 원소를 피벗으로 잡음\n첫 분할이 아니라 끝까지 정렬한 결과를 씀",
      referenceSolution: "피벗 4. 4 이하인 3, 1이 차례로 왼쪽으로 가고 마지막에 피벗 4와 8을 바꾼다. 첫 분할 결과 [3, 1, 4, 5, 8].",
      referenceCode: "",
      checkerId: null,
      courseInfo: "과목명: 자료구조(샘플)\n대상: 2학년\n범위: 정렬",
    },
  },
  {
    label: "분수 덧셈 (설명용)",
    answer: "5/6",
    input: {
      title: "분수 덧셈 과제",
      problem: "1/2 + 1/3을 계산하시오.",
      keyElements: "최소공배수\n통분\n분수 덧셈",
      commonMistakes: "분자끼리, 분모끼리 더함\n분모만 바꾸고 분자는 그대로 둠",
      referenceSolution: "2와 3의 최소공배수 6으로 통분하면 3/6 + 2/6 = 5/6.",
      referenceCode: "",
      checkerId: null,
      courseInfo: "과목명: 기초 수학(샘플)\n범위: 분수의 덧셈",
    },
  },
  {
    label: "조건부 확률",
    answer: "1/6",
    input: {
      title: "확률과 통계 과제",
      problem: "어떤 질병의 유병률은 1%이다. 검사는 질병이 있으면 99% 확률로 양성, 없으면 95% 확률로 음성이다. 검사가 양성일 때 실제로 질병이 있을 확률은?",
      keyElements: "결합 확률\n전체 확률\n조건부 확률",
      commonMistakes: "조건부 확률과 결합 확률 혼동\n거짓 양성을 빼먹음",
      referenceSolution: "P(질병∩양성)=0.0099, P(양성)=0.0099+0.0495=0.0594, P(질병|양성)=0.0099/0.0594=1/6.",
      referenceCode: "",
      checkerId: null,
      courseInfo: "과목명: 확률과 통계(샘플)\n범위: 조건부 확률, 베이즈 정리",
    },
  },
];
