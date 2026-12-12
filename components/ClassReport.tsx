"use client";

// 수업 뒤 이해도 보고서: 학생이 낸 풀이 기록을 붙여 넣으면 개념별 막힘 비율을 코드로 셉니다.
// 붙여 넣은 내용은 이 화면에서만 계산하고 저장하거나 모델에 보내지 않습니다.
import { useMemo, useState } from "react";
import { downloadText } from "@/lib/v6-export";
import { RETEACH_THRESHOLD, SMALL_SAMPLE, buildReport, parseRecords, percent, reportMarkdown } from "@/lib/report";
import type { PlanStep } from "@/lib/v6-types";

const PLACEHOLDER = `학생들이 낸 풀이 기록 표를 이어서 붙여 넣으세요. 예)
| 단계 | 학생 답 | 판정(통과/미통과/건너뜀) | 쓴 힌트 수 |
| 1 | 2 | 통과 | 0 |
| 2 | 5 → 6 | 통과 | 1 |`;

export default function ClassReport({ title, steps }: { title: string; steps: PlanStep[] }) {
  const [text, setText] = useState("");
  const report = useMemo(() => buildReport(parseRecords(text), steps), [text, steps]);

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const texts = await Promise.all([...files].map((f) => f.text()));
    // 파일 하나가 학생 한 명이 되도록 머리줄을 끼워 넣습니다.
    setText((prev) => [prev, ...texts.map((t) => `| 단계 | 학생 답 | 판정 |\n${t}`)].filter(Boolean).join("\n\n"));
  };

  return (
    <section className="card mt" id="report">
      <p className="who">수업 뒤에 할 일</p>
      <h2>학생들이 어디서 막혔는지 보기</h2>
      <p className="hint">
        ① 학생이 튜터에서 &ldquo;내 풀이 기록 보여 줘&rdquo;를 입력 → ② 나온 표를 LMS 과제로 제출 → ③ 모아서 아래에 붙여 넣기. 이름·학번은 지우고 넣어 주세요.
      </p>
      <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={PLACEHOLDER} aria-label="학생 풀이 기록" />
      <div className="row gap mt-sm">
        <label className="chip">
          파일 여러 개 넣기 (.txt .md)
          <input type="file" accept=".txt,.md,text/plain,text/markdown" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        </label>
        {text && <button type="button" className="ghost" onClick={() => setText("")}>지우기</button>}
      </div>

      {text.trim() && !report.students && <p className="hint mt">풀이 기록 표를 찾지 못했어요. 단계·답·판정 칸이 있는 표를 붙여 넣어 주세요.</p>}

      {report.students > 0 && (
        <>
          <h3 className="mt">다음 수업에서 다시 설명할 개념</h3>
          <p className="hint">
            풀이 기록 {report.students}건 · 끝까지 가지 못한 기록 {report.unfinished}건
            {report.students < SMALL_SAMPLE && " · 기록이 적어 비율은 참고만 하세요"}
            {report.unknownRows > 0 && ` · 이 튜터에 없는 단계 ${report.unknownRows}행은 뺐어요`}
          </p>
          {report.reteach.length ? (
            report.reteach.map((s) => (
              <div key={s.step} className="field">
                <b>{s.concept}</b> — 답한 {s.attempted}명 중 {s.helped + s.failed}명이 막혔어요 ({percent(s.struggleRate)})
                <p>수업 끝 5분 확인 질문: {s.question}</p>
                {s.wrongAnswers.length > 0 && <p className="hint">나온 오답: {s.wrongAnswers.map((w) => `${w.answer} (${w.count}명)`).join(", ")}</p>}
              </div>
            ))
          ) : (
            <p className="hint">답한 학생의 {percent(RETEACH_THRESHOLD)} 이상이 막힌 개념은 없어요.</p>
          )}

          <h3 className="mt">단계별 막힘 비율</h3>
          {report.steps.map((s) => (
            <div key={s.step} className="field">
              <div className="row between">
                <b>{s.step}. {s.concept}</b>
                <span>{s.attempted ? percent(s.struggleRate) : "-"}</span>
              </div>
              <div className="bar" aria-hidden="true"><i style={{ width: percent(1 - s.struggleRate) }} /></div>
              <p className="hint">
                도움 없이 통과 {s.clean} · 도움받고 통과 {s.helped} · 미통과 {s.failed}
                {s.skipped > 0 && ` · 건너뜀 ${s.skipped}`}
                {s.notReached > 0 && ` · 미도달 ${s.notReached}`}
              </p>
            </div>
          ))}
          <p className="note">막대의 분홍 부분이 막힌 비율이에요. 막힘은 힌트나 기초 질문을 썼거나 통과하지 못한 경우예요. 풀이 기록은 튜터가 적은 것이라 채점 자료로 쓰지 않습니다.</p>
          <div className="row end gap">
            <button type="button" className="ghost" onClick={() => downloadText(`${title}-이해도-보고서.md`, reportMarkdown(title, report))}>보고서 내려받기 (.md)</button>
          </div>
        </>
      )}
    </section>
  );
}
