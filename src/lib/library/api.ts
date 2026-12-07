/**
 * The library on live data, over plain HTTP: PostgREST for documents, search, saves, progress,
 * downloads, reports and the review queue; the study-ai edge function for AI study help.
 *
 * No supabase-js here: lib/backend registers how to get the access token with `setLibraryAuth`
 * (live mode only). Relative imports only: the unit tests run this file in plain Node.
 */
import { userIdOf } from '../media/auth';
import { toCourse, toLiveDoc, toReviewItem, type CourseRow, type QueueRow } from './map';
import {
  LibraryError,
  type DocStatus,
  type Flashcard,
  type LibraryAs,
  type LibraryCourse,
  type LiveDoc,
  type QuizQuestion,
  type ReadingState,
  type ReportReason,
  type ReviewItem,
  type SearchParams,
  type ShelfRow,
  type StudyAnswer,
  type StudyContent,
  type StudyKind,
  type StudySummary,
} from './types';

export type LibraryApiConfig = {
  url: string;
  anonKey: string;
  fetch: typeof fetch;
  token: (as: LibraryAs) => Promise<string | null | undefined> | string | null | undefined;
};

const SHELF = 'id,campus_id,title,course_code,course_title,type,level,department_id,department,faculty_id,faculty,uploader_id,uploader_name,uploader_role,session,pages,size_bytes,file_path,summary,contents,status,verified,downloads,review_note,reviewed_at,created_at';

type CallOptions = { as?: LibraryAs; method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown; prefer?: string };

export function createLibraryApi(cfg: LibraryApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');

  async function tokenFor(as: LibraryAs) {
    const token = await cfg.token(as);
    if (!token) throw new LibraryError('sign_in_required', 401);
    return token;
  }

  async function call<T>(path: string, { as = 'app', method = 'GET', body, prefer }: CallOptions = {}): Promise<T> {
    if (!base || !cfg.anonKey) throw new LibraryError('not_configured');
    const headers: Record<string, string> = { apikey: cfg.anonKey, Accept: 'application/json', Authorization: `Bearer ${await tokenFor(as)}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    let res: Response;
    try {
      res = await cfg.fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new LibraryError('offline');
    }
    const text = await res.text().catch(() => '');
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    if (!res.ok) {
      // PostgREST puts `raise exception 'code'` in `message`; the edge function answers {error: 'code'}.
      const o = data && typeof data === 'object' ? (data as { message?: unknown; error?: unknown }) : {};
      const code = String(o.message ?? o.error ?? '');
      throw new LibraryError(/^[a-z_]+$/.test(code) ? code : `failed_${res.status}`, res.status);
    }
    return data as T;
  }

  const rpc = <T>(fn: string, args: Record<string, unknown>, as: LibraryAs = 'app') =>
    call<T>(`/rest/v1/rpc/${fn}`, { as, method: 'POST', body: args });

  async function me(as: LibraryAs = 'app') {
    const id = userIdOf(await tokenFor(as));
    if (!id) throw new LibraryError('sign_in_required', 401);
    return id;
  }

  return {
    live: true as const,

    /** Full-text search and filters over live documents on your campus, best match first. */
    async search(p: SearchParams = {}): Promise<LiveDoc[]> {
      const rows = await rpc<ShelfRow[]>('search_library', {
        p_query: p.query?.trim() || null,
        p_course: p.course || null,
        p_type: p.type || null,
        p_level: p.level || null,
        p_department: p.departmentId || null,
        p_faculty: p.facultyId || null,
        p_limit: p.limit ?? 30,
        p_offset: p.offset ?? 0,
      });
      return (rows ?? []).map(toLiveDoc);
    },

    /** Every live document on your campus (most downloaded first), for the Library tab's shelves. */
    async shelf(limit = 200): Promise<LiveDoc[]> {
      const rows = await call<ShelfRow[]>(`/rest/v1/library_shelf?select=${SHELF}&status=eq.live&order=downloads.desc,created_at.desc&limit=${limit}`);
      return (rows ?? []).map(toLiveDoc);
    },

    /** One document you may see (live, your own upload, or one you review). */
    async doc(id: string): Promise<LiveDoc | null> {
      const rows = await call<ShelfRow[]>(`/rest/v1/library_shelf?select=${SHELF}&id=eq.${encodeURIComponent(id)}&limit=1`);
      return rows?.[0] ? toLiveDoc(rows[0]) : null;
    },

    /** Your own uploads, newest first, with where each stands (in review, live, declined, removed). */
    async mine(): Promise<LiveDoc[]> {
      const rows = await call<ShelfRow[]>(`/rest/v1/library_shelf?select=${SHELF}&uploader_id=eq.${await me()}&order=created_at.desc&limit=50`);
      return (rows ?? []).map(toLiveDoc);
    },

    /** Courses with live documents on your campus. */
    async courses(p: { departmentId?: string | null; level?: string | null } = {}): Promise<LibraryCourse[]> {
      const rows = await rpc<CourseRow[]>('library_courses', { p_department: p.departmentId || null, p_level: p.level || null });
      return (rows ?? []).map(toCourse);
    },

    /** Your reading progress and offline copies, by document id. */
    async reading(): Promise<Record<string, ReadingState>> {
      const rows = await call<{ doc_id: string; progress: number | string; downloaded: boolean }[]>('/rest/v1/library_progress?select=doc_id,progress,downloaded');
      return Object.fromEntries((rows ?? []).map((r) => [r.doc_id, { progress: Number(r.progress) || 0, downloaded: !!r.downloaded }]));
    },

    async setProgress(docId: string, progress: number): Promise<void> {
      const value = Math.round(Math.min(1, Math.max(0, progress)) * 100) / 100;
      await call('/rest/v1/library_progress?on_conflict=doc_id,user_id', {
        method: 'POST',
        body: { doc_id: docId, user_id: await me(), progress: value },
        prefer: 'resolution=merge-duplicates,return=minimal',
      });
    },

    /** Your bookmarked documents (ids). */
    async saved(): Promise<string[]> {
      const rows = await call<{ doc_id: string }[]>('/rest/v1/library_saves?select=doc_id&order=saved_at.desc');
      return (rows ?? []).map((r) => r.doc_id);
    },

    async setSaved(docId: string, on: boolean): Promise<void> {
      if (on) {
        await call('/rest/v1/library_saves?on_conflict=doc_id,user_id', {
          method: 'POST',
          body: { doc_id: docId, user_id: await me() },
          prefer: 'resolution=ignore-duplicates,return=minimal',
        });
      } else {
        await call(`/rest/v1/library_saves?doc_id=eq.${encodeURIComponent(docId)}`, { method: 'DELETE', prefer: 'return=minimal' });
      }
    },

    /** Counts a download (once per person) and returns the document's download count. */
    async recordDownload(docId: string, offline = false): Promise<number> {
      return Number(await rpc<number>('record_library_download', { p_doc: docId, p_offline: offline })) || 0;
    },

    /** The phone no longer keeps an offline copy. */
    async forgetOffline(docId: string): Promise<void> {
      await call(`/rest/v1/library_progress?doc_id=eq.${encodeURIComponent(docId)}`, { method: 'PATCH', body: { downloaded: false }, prefer: 'return=minimal' });
    },

    /** Report a live document (reporting twice returns the same report). */
    report: (docId: string, reason: ReportReason, detail = '') => rpc<string>('report_library_doc', { p_doc: docId, p_reason: reason, p_detail: detail }),

    /** Uploads waiting for you to review, and (staff and the team) reported documents. */
    async queue(as: LibraryAs = 'staff'): Promise<ReviewItem[]> {
      return ((await rpc<QueueRow[]>('library_queue', {}, as)) ?? []).map(toReviewItem);
    },

    review: (docId: string, approve: boolean, note: string | null = null, as: LibraryAs = 'staff') =>
      rpc<DocStatus>('review_library_doc', { p_doc: docId, p_approve: approve, p_note: note }, as),

    takeDown: (docId: string, reason: string, as: LibraryAs = 'staff') => rpc<null>('take_down_library_doc', { p_doc: docId, p_reason: reason }, as),
    dismissReport: (reportId: string, note: string | null = null, as: LibraryAs = 'staff') => rpc<null>('dismiss_library_report', { p_report: reportId, p_note: note }, as),
    restore: (docId: string, note: string | null = null, as: LibraryAs = 'ops') => rpc<null>('restore_library_doc', { p_doc: docId, p_note: note }, as),
    appointRep: (userId: string, departmentId: string | null, as: LibraryAs = 'staff') => rpc<string>('appoint_library_rep', { p_user: userId, p_department: departmentId }, as),
    removeRep: (userId: string, departmentId: string | null, as: LibraryAs = 'staff') => rpc<null>('remove_library_rep', { p_user: userId, p_department: departmentId }, as),

    /** AI study help for one live document (supabase/functions/study-ai). */
    async study(docId: string, kind: StudyKind): Promise<StudyAnswer> {
      const data = await call<RawStudyAnswer>('/functions/v1/study-ai', { method: 'POST', body: { doc_id: docId, kind } });
      return toStudyAnswer(kind, data);
    },
  };
}

export type LibraryApi = ReturnType<typeof createLibraryApi>;

// ── Study answers ───────────────────────────────────────────────────────────────────────────

type RawStudyAnswer = {
  state?: string;
  content?: unknown;
  cached?: boolean;
  coverage?: number;
  used?: number | null;
  limit?: number | null;
  reason?: string;
};

const strings = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, max) : []);

/** What the model returned, as the app shows it. Throws `bad_answer` if it doesn't fit. */
export function toStudyContent(kind: StudyKind, raw: unknown): StudyContent {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (kind === 'summary') {
    const summary: StudySummary = { overview: typeof o.overview === 'string' ? o.overview : '', keyPoints: strings(o.keyPoints, 12), examTips: strings(o.examTips, 8) };
    if (!summary.overview && !summary.keyPoints.length) throw new LibraryError('bad_answer');
    return { kind, summary };
  }
  if (kind === 'flashcards') {
    const cards: Flashcard[] = (Array.isArray(o.cards) ? o.cards : [])
      .map((c) => (c && typeof c === 'object' ? (c as Record<string, unknown>) : {}))
      .filter((c) => typeof c.front === 'string' && typeof c.back === 'string' && c.front.trim() && c.back.trim())
      .map((c) => ({ front: String(c.front), back: String(c.back) }))
      .slice(0, 30);
    if (!cards.length) throw new LibraryError('bad_answer');
    return { kind, cards };
  }
  const questions: QuizQuestion[] = (Array.isArray(o.questions) ? o.questions : [])
    .map((q) => (q && typeof q === 'object' ? (q as Record<string, unknown>) : {}))
    .map((q) => ({ question: String(q.question ?? ''), options: strings(q.options, 6), answer: Number(q.answer), explanation: String(q.explanation ?? '') }))
    .filter((q) => q.question.trim() && q.options.length >= 2 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length)
    .slice(0, 20);
  if (!questions.length) throw new LibraryError('bad_answer');
  return { kind, questions };
}

export function toStudyAnswer(kind: StudyKind, raw: RawStudyAnswer | null): StudyAnswer {
  switch (raw?.state) {
    case 'ready':
      return {
        state: 'ready',
        content: toStudyContent(kind, raw.content),
        cached: !!raw.cached,
        coverage: typeof raw.coverage === 'number' ? Math.min(1, Math.max(0, raw.coverage)) : 1,
        used: typeof raw.used === 'number' ? raw.used : null,
        limit: typeof raw.limit === 'number' ? raw.limit : null,
      };
    case 'pending':
      return { state: 'pending' };
    case 'limit':
      return { state: 'limit', used: Number(raw.used) || 0, limit: Number(raw.limit) || 0 };
    case 'unavailable': {
      const reason = raw.reason === 'no_text' || raw.reason === 'not_allowed' || raw.reason === 'refused' ? raw.reason : 'not_live';
      return { state: 'unavailable', reason };
    }
    default:
      throw new LibraryError('bad_answer');
  }
}
