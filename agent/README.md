# agent 폴더 (송은지 담당: P2·P3·P4, V-4)

- `p234.js`: P2(풀이), P3(검산·정답 대조), P4(단계 설계) 프롬프트 원본
- `프롬프트_P2_P3_P4.md`: 스튜디오 노드에 붙여넣을 문서 (`node p234.js`로 다시 생성)
- `samples.json`: 샘플 문제(지금은 S-1~S-3). 김준영 님이 6개로 늘리면 같은 형식으로 추가
- `v4_compare.js` / `v4_compare.bat`: V-4 모델별 계산 정확도 측정 (결과 정리: `V-4_비교표.md`)
- `e5_prompts.js` / `프롬프트_E5_자동점검.md`: 자동 점검 3종(가상 학생·판정) 프롬프트
- `e5_selfcheck.js` / `e5_selfcheck.bat`: 자동 점검 실행. `--bundle`로 `샘플튜터_붙여넣기.txt`를 만들고, 스튜디오에 챗봇을 만든 뒤 `--chatbot=ID`로 실제 챗봇 점검
- `정지은님_전달용.md`: P2·P3·P4를 워크플로우에 붙일 때 필요한 연결 정보

## V-4 실행

1. web 폴더의 `.env`에 키가 있으면 그대로 읽습니다(없으면 이 폴더의 `.env`).
2. `v4_compare.bat` 더블클릭. 기본 모델은 `.env`의 MODEL_FAST, MODEL_MAIN.
3. 다른 모델과 비교하려면 CMD에서 `v4_compare.bat --models=모델A,모델B --trials=3`
4. 결과는 `v4_result.md`(표)와 `v4_p4_plans.json`(P4가 만든 단계표 원본). 키는 저장되지 않음. 파이프라인만 확인하려면 `--mock`

`samples.json` 항목: `kind`는 숫자 하나면 `value`, 순서 목록이면 `sequence`. `wrong_answer`는 일부러 틀린 답(P3가 걸러내는지 시험용).
