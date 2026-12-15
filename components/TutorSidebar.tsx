"use client";

import { useMemo, useRef, useState } from "react";
import { Copy, Download, History, Plus, RotateCcw, Search, Trash2, Upload } from "lucide-react";
import { BrandMark, BrandWordmark } from "./BrandLogo";
import { groupByCourse } from "@/lib/v6-library";
import type { V6Snapshot, V6TutorProject } from "@/lib/v6-types";

export type TutorSidebarProps = {
  projects: V6TutorProject[];
  activeId: string | null;
  isCreatingNew: boolean;
  busy: string;
  onCreateNew: () => void;
  onSelectProject: (id: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onRestoreSnapshot: (projectId: string, snapshotId: string) => void;
  onBackup: () => void;
  onImportBackup: (file: File) => void;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function formatTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return "방금 전";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}분 전`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}시간 전`;
  return d.toLocaleString("ko-KR", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function currentSnapshot(p: V6TutorProject): V6Snapshot | null {
  for (let i = p.history.length - 1; i >= 0; i--) {
    const h = p.history[i];
    if (same(h.built, p.built) && same(h.form, p.form)) return h;
  }
  return null;
}

const versionOf = (p: V6TutorProject) => currentSnapshot(p)?.version ?? p.history[p.history.length - 1]?.version ?? "v1";
const stepCountOf = (p: V6TutorProject) => p.built.plans[0]?.steps.length ?? 0;

export default function TutorSidebar({
  projects,
  activeId,
  isCreatingNew,
  busy,
  onCreateNew,
  onSelectProject,
  onDuplicateProject,
  onDeleteProject,
  onRestoreSnapshot,
  onBackup,
  onImportBackup,
}: TutorSidebarProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const groups = useMemo(() => groupByCourse(projects, query), [projects, query]);
  const active = activeId && !isCreatingNew ? projects.find((p) => p.id === activeId) ?? null : null;
  const current = active ? currentSnapshot(active) : null;
  const disabled = !!busy;

  const remove = (p: V6TutorProject) => {
    if (confirm(`‘${p.title}’ 튜터를 보관함에서 삭제할까요? 버전 이력도 함께 지워져요.`)) {
      onDeleteProject(p.id);
    }
  };

  return (
    <aside className={`sidebar${expanded ? " expanded" : ""}`} aria-label="내 튜터 보관함">
      <style>{SIDEBAR_CSS}</style>

      <div className="sb-head">
        <div className="sb-brand">
          <BrandMark size={38} />
          <div>
            <BrandWordmark size={21} />
          </div>
          <button className="sb-toggle" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "보관함 닫기" : `보관함 · ${projects.length}`}
          </button>
        </div>
        <button
          type="button"
          className={`sb-new-btn${isCreatingNew ? " active" : ""}`}
          onClick={() => { setExpanded(false); onCreateNew(); }}
          disabled={disabled}
        >
          <Plus size={15} strokeWidth={1.85} aria-hidden="true" />
          새 과제 튜터 만들기
        </button>
      </div>

      <div className="sb-search">
        <Search className="sb-search-icon" size={14} strokeWidth={1.85} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="과목·과제명 검색"
          aria-label="보관함 검색"
        />
      </div>

      <nav className="sb-list">
        <div className="sb-label">
          내 튜터 {projects.length ? <span>{projects.length}</span> : null}
        </div>
        {projects.length === 0 ? (
          <p className="sb-empty">아직 만든 튜터가 없어요. 과제를 입력하면 첫 튜터가 여기에 저장돼요.</p>
        ) : groups.length === 0 ? (
          <p className="sb-empty">‘{query}’와 일치하는 튜터가 없어요.</p>
        ) : (
          groups.map((g) => (
            <section key={g.course} className="sb-group">
              <h4>{g.course}</h4>
              {g.items.map((p) => {
                const isActive = p.id === activeId && !isCreatingNew;
                return (
                  <div key={p.id} className={`sb-item${isActive ? " active" : ""}`}>
                    <button
                      type="button"
                      className="sb-item-main"
                      onClick={() => { setExpanded(false); onSelectProject(p.id); }}
                      disabled={disabled}
                      aria-current={isActive ? "true" : undefined}
                    >
                      <span className="sb-item-title">{p.title}</span>
                      <span className="sb-item-meta">
                        <span className="sb-badge">{versionOf(p)}</span>
                        <span>{stepCountOf(p)}단계</span>
                        <span aria-hidden="true">·</span>
                        <time dateTime={p.updatedAt}>{formatTime(p.updatedAt)}</time>
                      </span>
                    </button>
                    <div className="sb-actions">
                      <button
                        type="button"
                        title="복제"
                        aria-label={`${p.title} 복제`}
                        onClick={() => onDuplicateProject(p.id)}
                        disabled={disabled}
                      >
                        <Copy size={14} strokeWidth={1.85} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="danger"
                        title="삭제"
                        aria-label={`${p.title} 삭제`}
                        onClick={() => remove(p)}
                        disabled={disabled}
                      >
                        <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </section>
          ))
        )}
      </nav>

      {active && active.history.length > 0 && (
        <section className="sb-history" aria-label="버전 이력">
          <div className="sb-label">
            <History size={13} strokeWidth={1.85} aria-hidden="true" />
            버전 이력 <span>{active.history.length}</span>
          </div>
          <ol>
            {[...active.history].reverse().map((h) => {
              const isCurrent = h.id === current?.id;
              return (
                <li key={h.id} className={isCurrent ? "current" : ""}>
                  <span className="sb-badge">{h.version}</span>
                  <div className="sb-history-text">
                    <span className="sb-history-note">{h.note || "저장됨"}</span>
                    <time dateTime={h.at}>{formatTime(h.at)}</time>
                  </div>
                  {isCurrent ? (
                    <span className="sb-current">현재</span>
                  ) : (
                    <button
                      type="button"
                      className="sb-restore"
                      onClick={() => onRestoreSnapshot(active.id, h.id)}
                      disabled={disabled}
                    >
                      <RotateCcw size={12} strokeWidth={1.85} aria-hidden="true" />
                      되돌리기
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {busy && <p className="sb-busy">{busy}…</p>}

      <div className="sb-backup">
        <button type="button" onClick={onBackup} disabled={disabled || projects.length === 0}>
          <Download size={15} strokeWidth={1.9} aria-hidden="true" />
          튜터 백업하기
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} disabled={disabled}>
          <Upload size={15} strokeWidth={1.9} aria-hidden="true" />
          백업 불러오기
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onImportBackup(f);
          }}
        />
      </div>
    </aside>
  );
}

const SIDEBAR_CSS = `
.sb-backup { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid #DDE3EF; padding-top: 14px; }
.sb-backup button { display: inline-flex; align-items: center; justify-content: center; gap: 7px; height: 42px; border: 1.5px solid #B7C1D6; border-radius: 12px; background: #fff; color: #17243D; font-size: .88rem; font-weight: 700; cursor: pointer; }
.sb-backup button:hover:not(:disabled) { background: #F1F4FA; }

.sidebar { width: 272px; flex-shrink: 0; height: 100vh; position: sticky; top: 0; display: flex; flex-direction: column; gap: 10px; padding: 24px 18px; background: #fff; border-right: 1px solid #DDE3EF; color: #1f2430; overflow: hidden; }
.sb-head { display: flex; flex-direction: column; gap: 12px; }
.sb-brand { display: flex; align-items: center; gap: 10px; padding: 2px 4px; }

.sb-brand small { display: block; font-size: .75rem; color: #6a7285; }
.sb-new-btn { width: 100%; display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 14px 12px; border: 0; border-radius: 14px; background: #1B3B7A; color: #fff; font-weight: 700; font-size: 1rem; cursor: pointer; }
.sb-new-btn:hover:not(:disabled) { background: #14306A; }
.sb-new-btn.active { outline: 2px solid #9fb3e6; outline-offset: 2px; }
.sb-search { position: relative; }
.sb-search-icon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: #8a91a3; pointer-events: none; }
.sb-search input { width: 100%; padding: 10px 12px 10px 32px; border: 1.5px solid #C4CCE0; border-radius: 12px; background: #fff; font-size: .9rem; }
.sb-search input:focus { outline: none; border-color: #1B3B7A; box-shadow: 0 0 0 3px rgba(18,56,154,.1); }
.sb-label { display: flex; align-items: center; gap: 6px; font-size: .72rem; font-weight: 700; letter-spacing: .04em; color: #6a7285; padding: 0 4px 4px; }
.sb-label span { background: #e3e7f1; color: #3a4152; border-radius: 999px; padding: 0 7px; font-size: .7rem; }
.sb-list { flex: 1; min-height: 80px; overflow-y: auto; margin: 0 -4px; padding: 0 4px; }
.sb-empty { font-size: .82rem; color: #6a7285; line-height: 1.5; padding: 10px; border: 1px dashed #d3d8e3; border-radius: 8px; margin: 4px 0; }
.sb-group { margin-bottom: 10px; }
.sb-group h4 { margin: 6px 4px 4px; font-size: .74rem; color: #8a91a3; font-weight: 600; }
.sb-item { position: relative; display: flex; align-items: stretch; border-radius: 14px; margin-bottom: 4px; border: 1.5px solid transparent; }
.sb-item:hover { background: #eceff5; }
.sb-item.active { background: #E5EBF7; border-color: #1B3B7A; }
.sb-item-main { flex: 1; min-width: 0; text-align: left; padding: 11px 12px; border: 0; background: none; cursor: pointer; color: inherit; font: inherit; }
.sb-item-title { display: block; font-size: .95rem; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sb-item.active .sb-item-title { color: #1B3B7A; }
.sb-item-meta { display: flex; align-items: center; gap: 5px; margin-top: 3px; font-size: .78rem; color: #4A5A70; }
.sb-badge { display: inline-block; padding: 0 6px; border-radius: 5px; background: #e6ecfa; color: #1B3B7A; font-weight: 700; font-size: .7rem; line-height: 1.5; }
.sb-actions { display: none; align-items: center; gap: 2px; padding-right: 4px; }
.sb-item:hover .sb-actions, .sb-item.active .sb-actions, .sb-item:focus-within .sb-actions { display: flex; }
.sb-actions button { display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 6px; background: transparent; cursor: pointer; font-size: .85rem; color: #5a6275; }
.sb-actions button:hover:not(:disabled) { background: #dfe4ee; }
.sb-actions button.danger:hover:not(:disabled) { background: #fde3e0; color: #b42318; }
.sb-history { max-height: 36vh; overflow-y: auto; border-top: 1px solid #e3e6ee; padding-top: 10px; }
.sb-history ol { list-style: none; margin: 0; padding: 0; }
.sb-history li { display: flex; align-items: center; gap: 8px; padding: 6px; border-radius: 7px; }
.sb-history li.current { background: #eef3ff; }
.sb-history-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.sb-history-note { font-size: .79rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sb-history time { font-size: .7rem; color: #8a91a3; }
.sb-current { font-size: .7rem; font-weight: 700; color: #17794a; }
.sb-restore { display: inline-flex; align-items: center; gap: 4px; border: 1px solid #c9d0de; background: #fff; border-radius: 6px; padding: 2px 8px; font-size: .72rem; cursor: pointer; color: #2d3445; white-space: nowrap; }
.sb-restore:hover:not(:disabled) { border-color: #1B3B7A; color: #1B3B7A; }
.sidebar button:disabled { opacity: .5; cursor: not-allowed; }
.sb-busy { margin: 2px 4px 0; font-size: .75rem; color: #1B3B7A; }
.sb-toggle { display: none; margin-left: auto; padding: 6px 12px; border-radius: 8px; background: #E5EBF7; color: #1B3B7A; border: 0; font: inherit; font-weight: 700; cursor: pointer; }
@media (max-width: 860px) {
  .sb-toggle { display: block; }
  .sidebar:not(.expanded) :is(.sb-search,.sb-list,.sb-history,.sb-backup) { display: none; }
}
@media (max-width: 860px) { .sidebar { width: 100%; height: auto; position: static; border-right: 0; border-bottom: 1px solid #e3e6ee; } .sb-list { max-height: 36vh; } }
@media (max-width: 860px) { .sidebar { width: 100%; height: auto; max-height: none; position: static; padding: 16px; border-right: 0; border-bottom: 1px solid #DDE3EF; } .sb-list { max-height: 180px; } .sb-history { max-height: 160px; } .sb-backup { flex-direction: row; } .sb-backup button { flex: 1; } }
`;
