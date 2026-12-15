"use client";

// 강의자료 첨부 (Grounded Concept RAG). 슬라이드 용어·쪽수를 근거로 선수 개념을 만들 때 씁니다.
import { useRef, useState } from "react";
import { BookOpen, FilePlus2, FileText, Upload, X } from "lucide-react";
import type { Material } from "@/lib/types";

export type MaterialUploadBoxProps = {
  materials: Material[];
  onChange: (next: Material[]) => void;
  sampleHint?: string;
  disabled?: boolean;
};

const page = (lines: string[]) => lines.join("\n");

// 팀이 만든 가상 예시 자료입니다. 실제 강의자료가 아닙니다.
const SAMPLES: { test: RegExp; material: Material }[] = [
  {
    test: /퀵|quick|정렬|피벗|pivot|분할|partition/i,
    material: {
      name: "4주차_정렬_슬라이드",
      pages: [
        page(["4주차 정렬 (1)", "비교 기반 정렬: 두 원소를 비교해 순서를 정한다.", "안정 정렬: 값이 같은 원소의 원래 순서가 유지된다."]),
        page(["4주차 정렬 (2) 퀵 정렬", "피벗(pivot): 기준이 되는 원소 하나를 고른다.", "분할(partition): 피벗보다 작은 원소는 왼쪽, 큰 원소는 오른쪽으로 보낸다.", "분할이 끝나면 피벗은 최종 위치에 놓인다."]),
        page(["4주차 정렬 (3) 시간 복잡도", "평균 O(n log n): 분할이 고르게 나뉠 때.", "최악 O(n^2): 이미 정렬된 배열에서 첫 원소를 피벗으로 고를 때.", "재귀 호출 깊이와 분할 균형의 관계를 생각해 보자."]),
      ],
      chars: 0,
    },
  },
  {
    test: /분수|통분|분모|분자|약분/,
    material: {
      name: "3주차_분수덧셈_노트",
      pages: [
        page(["3주차 분수 (1) 분수의 뜻", "분모: 전체를 몇 개로 똑같이 나누었는지.", "분자: 그중 몇 개를 가졌는지."]),
        page(["3주차 분수 (2) 크기가 같은 분수", "분모와 분자에 같은 수를 곱하거나 나누어도 크기는 같다.", "약분: 분모와 분자를 공약수로 나눈다."]),
        page(["3주차 분수 (3) 분모가 다른 분수의 덧셈", "통분: 두 분수의 분모를 같게 만든다(공통분모, 최소공배수 활용).", "분모가 같아지면 분자끼리 더한다. 결과는 기약분수로 나타낸다."]),
      ],
      chars: 0,
    },
  },
  {
    test: /.*/,
    material: {
      name: "1주차_수업_슬라이드",
      pages: [
        page(["1주차 (1) 이번 주 학습 목표", "핵심 용어의 정의를 자기 말로 설명할 수 있다.", "작은 예시에 정의를 직접 적용해 본다."]),
        page(["1주차 (2) 핵심 개념", "정의 → 성질 → 예시 순서로 정리한다.", "자주 하는 실수: 정의의 조건 하나를 빠뜨린다."]),
        page(["1주차 (3) 연습", "작은 입력으로 손으로 따라가 보기.", "결과가 맞는지 다른 방법으로 검산하기."]),
      ],
      chars: 0,
    },
  },
].map(({ test, material }) => ({ test, material: { ...material, chars: material.pages.reduce((n, p) => n + p.length, 0) } }));

const SAMPLE_NAMES = new Set(SAMPLES.map((s) => s.material.name));

const accessCode = () => {
  try {
    return localStorage.getItem("tutorlab-code") || "";
  } catch {
    return "";
  }
};

const mergeByName = (base: Material[], add: Material[]) => {
  const names = new Set(base.map((m) => m.name));
  const next = [...base];
  for (const m of add) {
    if (names.has(m.name)) continue;
    names.add(m.name);
    next.push(m);
  }
  return next;
};

export default function MaterialUploadBox({ materials, onChange, sampleHint = "", disabled = false }: MaterialUploadBoxProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState("");
  const locked = disabled || uploading;

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    setNotice("");
    try {
      const body = new FormData();
      Array.from(files).forEach((f) => body.append("files", f));
      const send = () => fetch("/api/parse", { method: "POST", body, headers: { "x-access-code": accessCode() } });
      let res = await send();
      if (res.status === 401) {
        const input = window.prompt("접속 코드를 입력해 주세요.");
        if (input) {
          try {
            localStorage.setItem("tutorlab-code", input.trim());
          } catch {}
          res = await send();
        }
      }
      if (res.status === 413) throw new Error("배포 환경에서는 파일 합계 4MB까지 올릴 수 있습니다. 더 작은 파일로 나눠 올려 주세요.");
      const data = (await res.json().catch(() => ({}))) as { materials?: Material[]; skipped?: string[]; error?: string };
      if (!res.ok) throw new Error(data.error || "파일을 읽지 못했습니다.");
      const added = data.materials ?? [];
      onChange(mergeByName(materials, added));
      const dup = added.filter((m) => materials.some((x) => x.name === m.name)).map((m) => `${m.name}(이미 첨부됨)`);
      const skipped = [...(data.skipped ?? []), ...dup];
      if (skipped.length) setNotice(`제외: ${skipped.join(", ")}`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "파일을 읽지 못했습니다.");
    } finally {
      setUploading(false);
    }
  };

  const addSample = () => {
    const sample = SAMPLES.find((s) => s.test.test(sampleHint))!.material;
    if (materials.some((m) => m.name === sample.name)) {
      setNotice(`${sample.name}은(는) 이미 첨부되어 있습니다.`);
      return;
    }
    setNotice("");
    onChange([...materials, sample]);
  };

  return (
    <div className="mub">
      <div className="mub-top">
        <div className="mub-title">
          <b className="mub-head">
            <BookOpen size={15} strokeWidth={1.85} aria-hidden="true" />
            강의자료 첨부
          </b>
          <span>선택 · 슬라이드 용어·쪽수 근거로 선수 개념 생성</span>
        </div>
        <div className="mub-actions">
          <button type="button" className="ghost icon-btn" disabled={locked} onClick={addSample}>
            <FilePlus2 size={14} strokeWidth={1.85} aria-hidden="true" />
            예시 슬라이드 넣기
          </button>
          <button type="button" className="ghost icon-btn" disabled={locked} onClick={() => fileRef.current?.click()}>
            <Upload size={14} strokeWidth={1.85} aria-hidden="true" />
            {uploading ? "읽는 중…" : "PDF·TXT·MD 업로드"}
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".pdf,.txt,.md"
            hidden
            onChange={(e) => {
              upload(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {materials.length > 0 && (
        <ul className="mub-chips">
          {materials.map((m) => (
            <li key={m.name} className={SAMPLE_NAMES.has(m.name) ? "is-sample" : ""}>
              {SAMPLE_NAMES.has(m.name) && <em>예시</em>}
              <FileText size={13} strokeWidth={1.85} aria-hidden="true" />
              <span>
                {m.name} · {m.pages.length}쪽
              </span>
              <button
                type="button"
                aria-label={`${m.name} 삭제`}
                disabled={locked}
                onClick={() => onChange(materials.filter((x) => x.name !== m.name))}
              >
                <X size={13} strokeWidth={1.85} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {notice && <p className="mub-notice">{notice}</p>}

      <style jsx>{`
        .mub {
          border: 1px solid var(--line);
          border-radius: 10px;
          padding: 10px 12px;
          background: #fff;
        }
        .mub-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
        }
        .mub-title {
          display: flex;
          align-items: baseline;
          gap: 8px;
          flex-wrap: wrap;
          font-size: 14px;
          color: var(--ink);
        }
        .mub-head,
        .icon-btn {
          display: inline-flex;
          align-items: center;
          gap: 5px;
        }
        .mub-title span {
          font-size: 12px;
          color: var(--muted);
        }
        .mub-actions {
          display: flex;
          gap: 6px;
        }
        .mub-chips {
          list-style: none;
          margin: 8px 0 0;
          padding: 0;
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .mub-chips li {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 3px 4px 3px 10px;
          border: 1px solid var(--line);
          border-radius: 999px;
          background: var(--pass-soft);
          color: var(--pass);
          font-size: 12.5px;
          font-weight: 600;
        }
        .mub-chips li.is-sample {
          background: var(--brand-soft);
          color: var(--brand);
          border-style: dashed;
        }
        .mub-chips em {
          font-style: normal;
          font-size: 11px;
          padding: 0 6px;
          border-radius: 999px;
          background: var(--brand);
          color: #fff;
        }
        .mub-chips button {
          border: 0;
          background: transparent;
          color: var(--muted);
          width: 20px;
          height: 20px;
          border-radius: 50%;
          padding: 0;
          display: inline-grid;
          place-items: center;
        }
        .mub-chips button:hover:not(:disabled) {
          background: rgba(0, 0, 0, 0.06);
          color: var(--ink);
        }
        .mub-notice {
          margin: 6px 0 0;
          font-size: 12px;
          color: var(--muted);
        }
      `}</style>
    </div>
  );
}
