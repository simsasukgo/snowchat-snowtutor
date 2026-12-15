"use client";

// SNOWCHAT 스튜디오 실제 화면 캡처 4장으로 "어디에 무엇을 붙여넣는지" 번호로 짚어 줍니다.
// 캡처는 public/studio-guide/step-N.png. 계정 이름·이메일이 보이지 않게 잘라 썼습니다.
// SNOWCHAT 화면이 바뀌면 이미지만 다시 찍어 바꾸고, 강조 위치(%)는 아래 STEPS의 marks에서 맞춥니다.
import { useState } from "react";
import { ChevronDown, ChevronUp, Lightbulb, MonitorSmartphone } from "lucide-react";

export type StudioVisualGuideProps = {
  defaultOpen?: boolean;
};

const I = { strokeWidth: 1.85, "aria-hidden": true } as const;

// 이미지 위 강조 상자. 값은 이미지 크기에 대한 % (left, top, width, height)
type Mark = { l: number; t: number; w: number; h: number };

type Step = {
  n: number;
  title: string;
  src: string;
  width: number;
  height: number;
  alt: string;
  marks: Mark[];
  // 번호 배지를 붙일 강조 상자와 위치(in: 상자 안 왼쪽 위, below: 상자 바로 아래)
  badge: { mark: number; at: "in" | "below" };
  point: string;
  tip: string;
};

const STEPS: Step[] = [
  {
    n: 1,
    title: "새 챗봇 만들기",
    src: "/studio-guide/step-1.png",
    width: 761,
    height: 420,
    alt: "SNOWCHAT 스튜디오의 새 챗봇 만들기 화면. 아래쪽에 + 직접 만들기 버튼이 있습니다.",
    marks: [{ l: 0, t: 87.5, w: 100, h: 11.5 }],
    badge: { mark: 0, at: "in" },
    point: "새 챗봇 화면에서 아래쪽 ‘+ 직접 만들기’를 눌러요.",
    tip: "템플릿에서 고르지 말고 빈 챗봇으로 시작해야 지침이 섞이지 않아요.",
  },
  {
    n: 2,
    title: "[동작] 탭 › 프롬프트",
    src: "/studio-guide/step-2.png",
    width: 585,
    height: 585,
    alt: "SNOWCHAT 챗봇 편집 화면의 동작 탭. 언어 모델 아래에 프롬프트 입력 칸이 있습니다.",
    marks: [
      { l: 9.5, t: 0.5, w: 10.5, h: 6.5 },
      { l: 1, t: 56, w: 97, h: 44 },
    ],
    badge: { mark: 1, at: "in" },
    point: "[동작] 탭의 프롬프트 칸에 붙여 넣어요. 아래 ‘사용 가능한 기능’의 웹 검색 등은 꺼 두세요.",
    tip: "[프로필] 탭의 ‘주요 특징’ 칸은 학생에게 그대로 보여요. 지침을 넣으면 정답 기준이 노출될 수 있어요.",
  },
  {
    n: 3,
    title: "[프로필] 탭 › 추천 질문",
    src: "/studio-guide/step-3.png",
    width: 585,
    height: 345,
    alt: "SNOWCHAT 챗봇 편집 화면의 프로필 탭 아래쪽. 추천 질문 입력 칸과 등록된 질문 4개가 보입니다.",
    marks: [
      { l: 1, t: 14.5, w: 97, h: 11.5 },
      { l: 1, t: 45.5, w: 97, h: 53 },
    ],
    badge: { mark: 1, at: "in" },
    point: "추천 질문을 한 줄씩 입력하고 Enter를 눌러 4개를 만들어요.",
    tip: "한 칸에 여러 줄을 한꺼번에 붙이면 버튼 하나로 합쳐져요. 한 줄 넣고 Enter를 반복하세요.",
  },
  {
    n: 4,
    title: "저장 › [공유] 링크 · API",
    src: "/studio-guide/step-4.png",
    width: 710,
    height: 230,
    alt: "SNOWCHAT 챗봇 편집 화면 위쪽의 공유 버튼과, 열린 공유 창의 API 탭. API로 이 챗봇 호출하기 스위치가 있습니다.",
    marks: [
      { l: 31.8, t: 1, w: 9, h: 15 },
      { l: 90.5, t: 49, w: 8, h: 13 },
    ],
    badge: { mark: 1, at: "below" },
    point: "[공유]의 [외부 공유]에서 링크를 켜고, [API] 탭의 ‘API로 이 챗봇 호출하기’를 켠 뒤 저장해요.",
    tip: "‘API로 이 챗봇 호출하기’를 켜야 SNOWTUTOR가 실제 챗봇에 4종 시나리오를 보내 점검할 수 있어요.",
  },
];

export default function StudioVisualGuide({ defaultOpen = false }: StudioVisualGuideProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [picked, setPicked] = useState<number | null>(null);
  const pickedStep = STEPS.find((s) => s.n === picked);

  return (
    <div className="svg">
      <div className="svg-head">
        <b className="svg-title">
          <MonitorSmartphone size={15} {...I} />
          어디에 붙여넣나요? SNOWCHAT 화면 안내
        </b>
        <button type="button" className="svg-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "접기" : "펼치기"}
          {open ? <ChevronUp size={14} {...I} /> : <ChevronDown size={14} {...I} />}
        </button>
      </div>

      {open && (
        <>
          <ol className="svg-grid">
            {STEPS.map((s) => (
              <li key={s.n}>
                <button
                  type="button"
                  className={`svg-card ${picked === s.n ? "on" : ""}`}
                  aria-pressed={picked === s.n}
                  onClick={() => setPicked((p) => (p === s.n ? null : s.n))}
                >
                  <span className="svg-card-head">
                    <i className="svg-num">{s.n}</i>
                    <b>{s.title}</b>
                  </span>
                  <span className="shot">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s.src} width={s.width} height={s.height} alt={s.alt} loading="lazy" />
                    {s.marks.map((m, i) => (
                      <span
                        key={i}
                        className="shot-mark"
                        aria-hidden="true"
                        style={{ left: `${m.l}%`, top: `${m.t}%`, width: `${m.w}%`, height: `${m.h}%` }}
                      >
                        {i === s.badge.mark && <i className={s.badge.at === "below" ? "below" : undefined}>{s.n}</i>}
                      </span>
                    ))}
                  </span>
                  <span className="svg-point">{s.point}</span>
                </button>
              </li>
            ))}
          </ol>
          {pickedStep && (
            <p className="svg-tip" role="status">
              <Lightbulb size={13} {...I} />
              <b>{pickedStep.n}단계</b>
              {pickedStep.tip}
            </p>
          )}
        </>
      )}

      <style jsx>{`
        .svg {
          border: 1px solid var(--line);
          border-radius: 10px;
          padding: 10px 12px;
          background: #fff;
          font-size: 13px;
          color: var(--ink);
        }
        .svg-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .svg-title,
        .svg-toggle,
        .svg-tip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .svg-title {
          font-size: 14px;
          color: #1b3b7a;
        }
        .svg-toggle {
          border: 0;
          background: transparent;
          padding: 2px 6px;
          font-size: 12px;
          font-weight: 600;
          color: var(--muted);
          border-radius: 6px;
        }
        .svg-toggle:hover {
          background: rgba(0, 0, 0, 0.05);
          color: var(--ink);
        }
        .svg-grid {
          list-style: none;
          margin: 10px 0 0;
          padding: 0;
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }
        @media (max-width: 640px) {
          .svg-grid {
            grid-template-columns: minmax(0, 1fr);
          }
        }
        .svg-grid li {
          min-width: 0;
        }
        .svg-card {
          width: 100%;
          height: 100%;
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding: 10px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: #fafbfd;
          text-align: left;
          font: inherit;
          color: inherit;
          cursor: pointer;
          transition: border-color 0.15s, box-shadow 0.15s;
        }
        .svg-card:hover {
          border-color: #b9c8ef;
        }
        .svg-card.on {
          border-color: #1b3b7a;
          box-shadow: 0 0 0 2px rgba(27, 59, 122, 0.15);
          background: #fff;
        }
        .svg-card-head {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12.5px;
          min-width: 0;
        }
        .svg-card-head b {
          color: #1b3b7a;
        }
        .svg-num {
          flex: none;
          font-style: normal;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          display: grid;
          place-items: center;
          background: #1b3b7a;
          color: #fff;
          font-size: 11px;
          font-weight: 800;
        }
        .shot {
          position: relative;
          display: block;
          line-height: 0;
          border: 1px solid #dfe4ee;
          border-radius: 8px;
          overflow: hidden;
          background: #fff;
        }
        .shot img {
          display: block;
          width: 100%;
          height: auto;
        }
        .shot-mark {
          position: absolute;
          border: 2px solid #1b3b7a;
          border-radius: 6px;
          background: rgba(27, 59, 122, 0.07);
          box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.9);
          pointer-events: none;
        }
        .shot-mark i {
          position: absolute;
          top: -1px;
          left: -1px;
          width: 20px;
          height: 20px;
          border-radius: 6px 0 6px 0;
          display: grid;
          place-items: center;
          background: #1b3b7a;
          color: #fff;
          font-style: normal;
          font-size: 11px;
          font-weight: 800;
          line-height: 1;
        }
        .shot-mark i.below {
          top: calc(100% + 3px);
          left: 50%;
          margin-left: -10px;
          border-radius: 6px;
        }
        .svg-point {
          font-size: 11.5px;
          line-height: 1.45;
          color: var(--muted);
        }
        .svg-tip {
          margin: 8px 0 0;
          padding: 6px 10px;
          border-radius: 8px;
          background: var(--brand-soft);
          color: #1b3b7a;
          font-size: 12px;
          line-height: 1.45;
        }
      `}</style>
    </div>
  );
}
