// v6 선수 개념 튜터 보관함 · 버전 이력 관리. localStorage에 여러 과제의 튜터를 보관하고 스냅샷을 관리한다.
import {
  EMPTY_FORM,
  V6_NOTICE,
  type Built,
  type Form,
  type V6Snapshot,
  type V6TutorProject,
} from "./v6-types";
import { resolveCriteria } from "./criteria";

export const V6_LIBRARY_KEY = "snow-tutorlab-v6-library";
export const LEGACY_V6_KEY = "snow-tutorlab-v6";

const now = () => new Date().toISOString();
const clone = <T,>(v: T): T => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const time = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};
const byUpdatedDesc = (a: V6TutorProject, b: V6TutorProject) => time(b.updatedAt) - time(a.updatedAt);

const hasStorage = () => {
  try {
    return typeof window !== "undefined" && !!window.localStorage;
  } catch {
    return false;
  }
};

const isBuilt = (b: unknown): b is Built =>
  !!b && typeof b === "object" && Array.isArray((b as Built).plans) && typeof (b as Built).systemPrompt === "string";

const isProject = (p: unknown): p is V6TutorProject =>
  !!p && typeof p === "object" && typeof (p as V6TutorProject).id === "string" && isBuilt((p as V6TutorProject).built) && Array.isArray((p as V6TutorProject).history);

export function makeId(prefix = "id"): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
}

function makeSnapshot(built: Built, form: Form, note: string, history: V6Snapshot[]): V6Snapshot {
  return {
    id: makeId("snap"),
    version: `v${history.length + 1}`,
    at: now(),
    note,
    built: clone(built),
    form: clone(form),
  };
}

function normalizeBuilt(b: Built): Built {
  return {
    ...b,
    criteria: resolveCriteria(b.plans[0]?.steps ?? [], b.criteria),
    extraRules: Array.isArray(b.extraRules) ? b.extraRules : [],
    notice: typeof b.notice === "string" && b.notice.trim() ? b.notice : V6_NOTICE,
  };
}

function migrateLegacyV6(): V6TutorProject[] {
  try {
    const raw = window.localStorage.getItem(LEGACY_V6_KEY);
    if (!raw) return [];
    const s = JSON.parse(raw);
    if (!s || !isBuilt(s.built)) return [];
    const project = createProject({
      form: { ...EMPTY_FORM, ...(s.form ?? {}) },
      built: normalizeBuilt(s.built),
      session: s.session ?? null,
      note: "이전 작업에서 가져옴",
    });
    const list = [project];
    saveLibrary(list);
    return list;
  } catch {
    return [];
  }
}

export function loadLibrary(): V6TutorProject[] {
  if (!hasStorage()) return [];
  try {
    const raw = window.localStorage.getItem(V6_LIBRARY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter(isProject)
          .map((p) => ({ ...p, form: { ...EMPTY_FORM, ...p.form }, built: normalizeBuilt(p.built) }))
          .sort(byUpdatedDesc);
      }
    }
  } catch {}
  return migrateLegacyV6();
}

export function saveLibrary(projects: V6TutorProject[]): boolean {
  if (!hasStorage()) return false;
  try {
    window.localStorage.setItem(V6_LIBRARY_KEY, JSON.stringify(projects));
    return true;
  } catch {
    return false;
  }
}

export function createProject(params: {
  form: Form;
  built: Built;
  session?: unknown;
  note?: string;
}): V6TutorProject {
  const form = clone(params.form);
  const built = normalizeBuilt(clone(params.built));
  const title = form.title.trim() || "새 과제";
  const courseName = built.course && built.course !== title ? built.course : "내 과목";
  return {
    id: makeId("tutor"),
    courseName,
    title,
    updatedAt: now(),
    form,
    built,
    session: params.session ?? null,
    history: [makeSnapshot(built, form, params.note ?? "처음 생성", [])],
  };
}

export function upsertProject(list: V6TutorProject[], project: V6TutorProject): V6TutorProject[] {
  const rest = list.filter((p) => p.id !== project.id);
  return [project, ...rest].sort(byUpdatedDesc);
}

export function duplicateProject(project: V6TutorProject): V6TutorProject {
  const copy = clone(project);
  return {
    ...copy,
    id: makeId("tutor"),
    title: `${project.title} (복사본)`,
    form: { ...copy.form, title: `${project.form.title || project.title} (복사본)` },
    updatedAt: now(),
    history: copy.history.map((h) => ({ ...h, id: makeId("snap") })),
  };
}

export function deleteProject(list: V6TutorProject[], id: string): V6TutorProject[] {
  return list.filter((p) => p.id !== id);
}

export function pushVersionSnapshot(
  project: V6TutorProject,
  nextBuilt: Built,
  note: string,
  nextSession?: unknown,
  nextForm?: Form,
): V6TutorProject {
  const built = normalizeBuilt(clone(nextBuilt));
  const form = clone(nextForm ?? project.form);
  return {
    ...project,
    title: form.title.trim() || project.title,
    courseName: built.course && built.course !== (form.title.trim() || project.title) ? built.course : project.courseName,
    built,
    form,
    session: nextSession !== undefined ? nextSession : project.session,
    updatedAt: now(),
    history: [...project.history, makeSnapshot(built, form, note, project.history)],
  };
}

export function restoreVersion(project: V6TutorProject, snapshotId: string): V6TutorProject {
  const target = project.history.find((h) => h.id === snapshotId);
  if (!target) return project;
  let history = project.history;
  const last = history[history.length - 1];
  if (!last || !same(last.built, project.built) || !same(last.form, project.form)) {
    history = [...history, makeSnapshot(project.built, project.form, "되돌리기 전 자동 저장", history)];
  }
  history = [...history, makeSnapshot(target.built, target.form, `${target.version}로 되돌림`, history)];
  return {
    ...project,
    built: normalizeBuilt(clone(target.built)),
    form: clone(target.form),
    updatedAt: now(),
    history,
  };
}

export function groupByCourse(projects: V6TutorProject[], query: string): { course: string; items: V6TutorProject[] }[] {
  const q = query.trim().toLowerCase();
  const hits = projects
    .filter((p) => !q || p.courseName.toLowerCase().includes(q) || p.title.toLowerCase().includes(q))
    .sort(byUpdatedDesc);
  const groups = new Map<string, V6TutorProject[]>();
  for (const p of hits) {
    const key = p.courseName || "내 과목";
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.entries()].map(([course, items]) => ({ course, items }));
}

// ── 백업 파일: 서버 없이 튜터를 파일로 옮깁니다. ──
export const BACKUP_KIND = "snow-tutorlab-backup";

export function buildBackup(projects: V6TutorProject[]): string {
  return JSON.stringify({ kind: BACKUP_KIND, version: 1, exportedAt: now(), projects }, null, 2);
}

/** 백업 파일 글을 읽어 튜터 목록으로 돌려줍니다. 형식이 맞지 않으면 null. */
export function parseBackup(text: string): V6TutorProject[] | null {
  try {
    const data = JSON.parse(text);
    const list = Array.isArray(data) ? data : data && data.kind === BACKUP_KIND ? data.projects : null;
    if (!Array.isArray(list)) return null;
    return list
      .filter(isProject)
      .map((p) => ({ ...p, form: { ...EMPTY_FORM, ...p.form }, built: normalizeBuilt(p.built) }));
  } catch {
    return null;
  }
}

/** 같은 id가 있으면 더 최근에 고친 쪽을 남기고, 없으면 새로 더합니다. */
export function mergeProjects(list: V6TutorProject[], incoming: V6TutorProject[]): V6TutorProject[] {
  const byId = new Map(list.map((p) => [p.id, p]));
  for (const p of incoming) {
    const old = byId.get(p.id);
    if (!old || time(p.updatedAt) > time(old.updatedAt)) byId.set(p.id, p);
  }
  return [...byId.values()].sort(byUpdatedDesc);
}
