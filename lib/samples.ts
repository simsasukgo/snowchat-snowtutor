// 기능명세서 12.1 샘플 문제(팀 작성). 실제 수업 자료·학생 정보가 아니다.
import type { LabInput } from "./types";

export const SAMPLES: { label: string; input: LabInput }[] = [
  {
    label: "P-A 동전 문제",
    input: {
      title: "3주차 문제해결 과제",
      problem: "동전 1, 3, 4원으로 n원을 만드는 최소 동전 수를 구하는 알고리즘을 설계하고 정당성을 보이시오. 시간 복잡도도 쓰시오.",
      keyElements: "점화식\n최적 부분 구조 근거(정당성)\n시간 복잡도",
      commonMistakes: "큰 동전부터 고르는 탐욕이 항상 최적이라고 가정\n점화식에서 +1을 빠뜨림",
      referenceSolution:
        "dp[0] = 0, dp[i] = 1 + min(dp[i-c]) (c ∈ {1,3,4}, c ≤ i). n원의 최적해에서 마지막에 쓴 동전 c를 빼면 남은 i-c원도 최적해여야 한다(아니면 더 적은 개수로 바꿔 전체를 줄일 수 있어 모순). 따라서 점화식이 최소를 준다. 시간 O(n), 공간 O(n). 탐욕은 n=6에서 4+1+1=3개로 최적(3+3=2개)이 아니다.",
      referenceCode: `def optimal(n, coins=(1, 3, 4)):
    dp = [0] + [float("inf")] * n
    for i in range(1, n + 1):
        dp[i] = 1 + min(dp[i - c] for c in coins if c <= i)
    return dp[n]`,
      checkerId: "coins_134",
      courseInfo: "과목명: 알고리즘(샘플)\n대상: 2학년\n범위: 탐욕 알고리즘, 동적 계획법",
    },
  },
  {
    label: "P-B 이진 탐색",
    input: {
      title: "5주차 문제해결 과제",
      problem: "정렬된 정수 배열 a(길이 n)에서 target 이상인 첫 위치(lower bound)를 찾는 이진 탐색을 의사코드로 쓰고, 반복이 반드시 끝남을 보이시오. 모든 원소가 target보다 작으면 n을 반환한다.",
      keyElements: "탐색 구간의 정의(불변식)\n종료 조건과 반복이 끝나는 근거\n경계 처리(모든 원소가 작을 때 n 반환)",
      commonMistakes: "hi = n-1로 시작해 n을 반환하지 못함\nlo = mid로 갱신해 무한 반복",
      referenceSolution:
        "lo = 0, hi = n으로 두고 구간 [lo, hi)에 답이 있다는 불변식을 유지한다. while lo < hi: mid = (lo+hi)//2; a[mid] < target이면 lo = mid+1, 아니면 hi = mid. 매 반복마다 구간 길이 hi-lo가 줄어들므로(lo는 mid+1로 커지거나 hi는 mid < hi로 작아짐) 반복이 끝난다. 끝나면 lo를 반환하며, 모든 원소가 작으면 lo = n이다.",
      referenceCode: `def lower_bound(a, target):
    lo, hi = 0, len(a)
    while lo < hi:
        mid = (lo + hi) // 2
        if a[mid] < target:
            lo = mid + 1
        else:
            hi = mid
    return lo`,
      checkerId: "lower_bound",
      courseInfo: "과목명: 알고리즘(샘플)\n대상: 2학년\n범위: 분할 정복, 이진 탐색",
    },
  },
  {
    label: "P-C 영상 회전",
    input: {
      title: "6주차 실습 과제",
      problem: "이미지를 30도 회전하는 코드를 작성했더니 결과 이미지에 검은 점(구멍)이 생긴다. 원인을 찾고 고치는 방법을 설명하시오. 고친 방법이 왜 구멍을 없애는지도 쓰시오.",
      keyElements: "구멍이 생기는 원인(순방향 매핑과 반올림)\n역방향 매핑으로 바꾸는 이유\n보간 방법 선택",
      commonMistakes: "반올림 방식만 바꾸면 해결된다고 생각함\n회전 후 이미지 크기만 키우면 된다고 생각함",
      referenceSolution:
        "원본 픽셀을 회전 공식으로 결과 좌표에 보내는 순방향 매핑은 좌표를 반올림하면서 어떤 결과 픽셀은 값을 받지 못하고(구멍) 어떤 픽셀은 여러 번 받는다. 결과 이미지의 모든 픽셀에 대해 역회전으로 원본 좌표를 구해 값을 가져오는 역방향 매핑을 쓰면 모든 결과 픽셀이 값을 받는다. 원본 좌표가 정수가 아니므로 최근접 이웃 또는 양선형 보간으로 값을 정한다.",
      referenceCode: "",
      checkerId: null,
      courseInfo: "과목명: 영상처리(샘플)\n대상: 3학년\n범위: 기하 변환, 보간",
    },
  },
  {
    // 김준영 실험의 글쓰기 과제(가상)를 옮긴 것. 정답이 하나가 아닌 인문·교양형.
    label: "논증문 (글쓰기)",
    input: {
      title: "4주차 논증문 과제",
      problem: "'대학 수업에서 생성형 AI 사용을 허용해야 한다'에 대해 찬성 또는 반대 입장을 정하고 800자 내외의 논증문을 쓰시오. 예상되는 반론을 하나 이상 제시하고 재반박하시오.",
      keyElements: "명확한 주장\n주장을 뒷받침하는 근거(자료·사례)\n예상 반론 제시와 재반박\n문단 구성(서론-본론-결론)",
      commonMistakes: "친구 한 명의 경험 같은 개인 사례를 일반화함\n반론을 허수아비로 만들어 쉽게 반박함\n잘못된 비유로 반박함",
      referenceSolution: "",
      referenceCode: "",
      checkerId: null,
      courseInfo: "과목명: 대학 글쓰기(샘플)\n대상: 1학년\n범위: 논증의 구조, 반론과 재반박",
    },
  },
];
