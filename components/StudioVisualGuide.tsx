"use client";

// SNOWCHAT 스튜디오 화면 배치를 본뜬 4단계 미니 화면 안내. 어디에 무엇을 붙여넣는지 번호로 짚어 줍니다.
// 실제 이름·계정·챗봇 ID 같은 개인정보는 넣지 않습니다.
import { useState, type ReactNode } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  CornerDownLeft,
  Lightbulb,
  Link,
  MonitorSmartphone,
  MousePointerClick,
  Plus,
  Save,
  ToggleLeft,
  ToggleRight,
} from "lucide-react";

export type StudioVisualGuideProps = {
  defaultOpen?: boolean;
};

const I = { strokeWidth: 1.85, "aria-hidden": true } as const;

// 미니 화면 안 하이라이트 배지(번호 + 동작)
function Mark({ n, children }: { n: number; children: ReactNode }) {
  return (
    <span className="svg-mark">
      <i>{n}</i>
      {children}
      <style jsx>{`
        .svg-mark {
          position: relative;
          z-index: 1;
          align-self: center;
          width: fit-content;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 1px 7px 1px 2px;
          border-radius: 999px;
          background: #1b3b7a;
          color: #fff;
          font-size: 10px;
          font-weight: 700;
          white-space: nowrap;
          box-shadow: 0 0 0 3px rgba(27, 59, 122, 0.18);
        }
        .svg-mark i {
          font-style: normal;
          width: 14px;
          height: 14px;
          border-radius: 50%;
          display: grid;
          place-items: center;
          background: #fff;
          color: #1b3b7a;
          font-size: 9.5px;
        }
      `}</style>
    </span>
  );
}

function Tabs({ active }: { active: "프로필" | "동작" }) {
  return (
    <div className="m-tabs">
      {(["프로필", "동작", "지식·연결"] as const).map((t) => (
        <span key={t} className={t === active ? "on" : ""}>
          {t}
        </span>
      ))}
    </div>
  );
}

type Step = { n: number; title: ReactNode; point: string; tip: string; screen: ReactNode };

const STEPS: Step[] = [
  {
    n: 1,
    title: "새 챗봇 만들기",
    point: "스튜디오 열기 후 가운데 ‘+ 직접 만들기’를 눌러요.",
    tip: "템플릿에서 고르지 말고 빈 챗봇으로 시작해야 지침이 섞이지 않아요.",
    screen: (
      <>
        <div className="m-top">
          <ChevronLeft size={11} {...I} />
          <span>스튜디오</span>
          <span className="m-sep">/</span>
          <b>새 챗봇 만들기</b>
        </div>
        <div className="m-center">
          <span className="m-ghostline" />
          <span className="m-or">또는</span>
          <span className="m-hl m-btn">
            <Plus size={11} {...I} />
            직접 만들기
          </span>
          <Mark n={1}>
            <MousePointerClick size={10} {...I} />
            클릭
          </Mark>
        </div>
      </>
    ),
  },
  {
    n: 2,
    title: "[동작] 탭 › 프롬프트",
    point: "반드시 ‘동작’ 탭 프롬프트 칸에 넣고 웹 검색은 꺼요.",
    tip: "‘소개’ 칸은 학생에게 그대로 보이는 문구라 지침을 넣으면 정답 기준이 노출될 수 있어요.",
    screen: (
      <>
        <Tabs active="동작" />
        <div className="m-field">
          <span className="m-label">프롬프트</span>
          <span className="m-hl m-area">
            <span className="m-lines" />
            <Mark n={2}>1번 붙여넣기</Mark>
          </span>
        </div>
        <div className="m-foot">
          <span className="m-warn">소개 칸 X</span>
          <span className="m-toggle">
            웹 검색
            <ToggleLeft size={14} {...I} />
            OFF
          </span>
        </div>
      </>
    ),
  },
  {
    n: 3,
    title: "[프로필] 탭 › 추천 질문",
    point: "아래 추천 질문을 하나씩 복사해 Enter로 4칸 나눠 넣어요.",
    tip: "한 칸에 여러 줄을 한꺼번에 붙이면 버튼 하나로 합쳐져요. 한 줄 넣고 Enter를 반복하세요.",
    screen: (
      <>
        <Tabs active="프로필" />
        <div className="m-field">
          <span className="m-label">
            추천 질문 <em>4/10</em>
          </span>
          <span className="m-hl m-input">
            <span>1번 문제 시작</span>
            <span className="m-key">
              <CornerDownLeft size={9} {...I} />
              Enter
            </span>
          </span>
          <Mark n={3}>하나씩 4번</Mark>
        </div>
      </>
    ),
  },
  {
    n: 4,
    title: (
      <>
        저장 <ArrowRight size={12} {...I} /> [공유] 링크 · API
      </>
    ),
    point: "저장 후 ‘공유’에서 링크를 복사하고, API를 켜면 아래에서 자동 검증돼요.",
    tip: "‘API로 이 챗봇 호출하기’ 스위치를 켜야 튜터랩이 실제 챗봇에 4종 시나리오를 보내 점검할 수 있어요.",
    screen: (
      <>
        <div className="m-top">
          <ChevronLeft size={11} {...I} />
          <span>내 챗봇</span>
          <span className="m-hl m-share">공유</span>
          <Mark n={4}>열기</Mark>
        </div>
        <div className="m-pop">
          <span>
            <Link size={10} {...I} />
            공개 링크 복사
          </span>
          <span>
            API 호출 스위치
            <ToggleRight size={14} className="m-on" {...I} />
            ON
          </span>
        </div>
        <div className="m-foot end">
          <span className="m-save">
            <Save size={10} {...I} />
            저장
          </span>
        </div>
      </>
    ),
  },
];

export default function StudioVisualGuide({ defaultOpen = true }: StudioVisualGuideProps) {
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
                  <span className="mini" aria-hidden="true">
                    {s.screen}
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
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 8px;
        }
        .svg-grid li {
          min-width: 0;
        }
        .svg-card {
          width: 100%;
          height: 100%;
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 8px;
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
          display: inline-flex;
          align-items: center;
          gap: 3px;
          flex-wrap: wrap;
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

        /* 미니 SNOWCHAT 화면 도식 */
        .mini {
          position: relative;
          display: flex;
          flex-direction: column;
          gap: 5px;
          min-height: 114px;
          padding: 6px 7px;
          border: 1px solid #dfe4ee;
          border-radius: 7px;
          background: #fff;
          font-size: 10px;
          color: #5b6577;
          overflow: hidden;
        }
        .mini :global(.m-top) {
          display: flex;
          align-items: center;
          gap: 4px;
          padding-bottom: 4px;
          border-bottom: 1px solid #eef1f6;
        }
        .mini :global(.m-top b) {
          color: #14213d;
        }
        .mini :global(.m-sep) {
          color: #c0c7d4;
        }
        .mini :global(.m-center) {
          flex: 1;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
        }
        .mini :global(.m-ghostline) {
          width: 70%;
          height: 6px;
          border-radius: 3px;
          background: #eef1f6;
        }
        .mini :global(.m-or) {
          font-size: 9px;
          color: #9aa3b2;
        }
        .mini :global(.m-hl) {
          outline: 1.5px dashed #1b3b7a;
          outline-offset: 2px;
          border-radius: 5px;
        }
        .mini :global(.m-btn) {
          display: inline-flex;
          align-items: center;
          gap: 3px;
          padding: 2px 8px;
          background: #e8eefc;
          color: #1b3b7a;
          font-weight: 700;
        }
        .mini :global(.m-tabs) {
          display: flex;
          gap: 2px;
          border-bottom: 1px solid #eef1f6;
        }
        .mini :global(.m-tabs span) {
          padding: 1px 6px 3px;
          border-bottom: 2px solid transparent;
          white-space: nowrap;
        }
        .mini :global(.m-tabs span.on) {
          color: #1b3b7a;
          font-weight: 700;
          border-bottom-color: #1b3b7a;
        }
        .mini :global(.m-field) {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-height: 0;
        }
        .mini :global(.m-label) {
          font-weight: 700;
          color: #14213d;
        }
        .mini :global(.m-label em) {
          font-style: normal;
          font-weight: 500;
          color: #9aa3b2;
          margin-left: 4px;
        }
        .mini :global(.m-area) {
          position: relative;
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 1px solid #dfe4ee;
          background: #f7f9fc;
        }
        .mini :global(.m-lines) {
          position: absolute;
          inset: 5px 6px;
          background: repeating-linear-gradient(#eef1f6 0 3px, transparent 3px 8px);
          opacity: 0.8;
        }
        .mini :global(.m-input) {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 4px;
          padding: 2px 4px 2px 6px;
          border: 1px solid #dfe4ee;
          background: #f7f9fc;
          color: #14213d;
        }
        .mini :global(.m-key) {
          display: inline-flex;
          align-items: center;
          gap: 2px;
          padding: 0 4px;
          border: 1px solid #c0c7d4;
          border-bottom-width: 2px;
          border-radius: 3px;
          background: #fff;
          font-size: 8.5px;
          font-weight: 700;
        }
        .mini :global(.m-foot) {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 4px;
        }
        .mini :global(.m-foot.end) {
          justify-content: flex-end;
          margin-top: auto;
        }
        .mini :global(.m-warn) {
          padding: 0 5px;
          border-radius: 4px;
          background: #fdecea;
          color: #b3261e;
          font-weight: 700;
          font-size: 9px;
        }
        .mini :global(.m-toggle) {
          display: inline-flex;
          align-items: center;
          gap: 2px;
          color: #5b6577;
          font-weight: 600;
        }
        .mini :global(.m-share) {
          margin-left: auto;
          padding: 0 6px;
          background: #e8eefc;
          color: #1b3b7a;
          font-weight: 700;
        }
        .mini :global(.m-pop) {
          align-self: flex-end;
          display: grid;
          gap: 3px;
          padding: 4px 6px;
          border: 1px solid #dfe4ee;
          border-radius: 6px;
          background: #fff;
          box-shadow: 0 2px 6px rgba(20, 33, 61, 0.08);
        }
        .mini :global(.m-pop span) {
          display: inline-flex;
          align-items: center;
          gap: 3px;
          white-space: nowrap;
        }
        .mini :global(.m-on) {
          color: #1b3b7a;
        }
        .mini :global(.m-save) {
          display: inline-flex;
          align-items: center;
          gap: 3px;
          padding: 1px 8px;
          border-radius: 4px;
          background: #1b3b7a;
          color: #fff;
          font-weight: 700;
        }

        @media (max-width: 900px) {
          .svg-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        @media (max-width: 480px) {
          .svg-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  );
}
