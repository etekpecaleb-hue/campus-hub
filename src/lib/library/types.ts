/**
 * The library's shapes: rows as the database returns them (supabase/migrations/20261207400001_library.sql),
 * what screens get, and AI study help results (supabase/functions/study-ai). Relative imports only:
 * the unit tests load this in plain Node.
 */
import type { DocType, LibraryDoc } from '../../data/library';

export type DocStatus = 'review' | 'live' | 'declined' | 'removed';
export type UploaderRole = LibraryDoc['uploader']['role'];
export type ReportReason = 'copyright' | 'wrong_course' | 'spam' | 'offensive' | 'other';
export type StudyKind = 'summary' | 'flashcards' | 'quiz';

/** Who a call acts for: `app` is the shared student/staff app (`session.as`); the staff portal reviews as `staff`. */
export type LibraryAs = 'app' | 'staff' | 'ops';

/** One row of the `library_shelf` view. */
export type ShelfRow = {
  id: string;
  campus_id: string;
  title: string;
  course_code: string;
  course_title: string | null;
  type: DocType;
  level: string;
  department_id: string | null;
  department: string | null;
  faculty_id: string | null;
  faculty: string | null;
  uploader_id: string;
  uploader_name: string | null;
  uploader_role: UploaderRole;
  session: string | null;
  pages: number | null;
  size_bytes: number | null;
  file_path: string;
  summary: string | null;
  contents: string[] | null;
  status: DocStatus;
  verified: boolean;
  downloads: number;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
};

/** A document as the app shows it: the prototype's LibraryDoc plus what only live data has. */
export type LiveDoc = LibraryDoc & {
  status: DocStatus;
  /** Path inside the private `library` bucket; its media ref is `library/<filePath>`. */
  filePath: string;
  sizeBytes: number | null;
  reviewNote: string | null;
  uploaderId: string;
  departmentId: string | null;
  facultyId: string | null;
  createdAt: string;
};

/** `library_courses()`: a course with live documents on your campus. */
export type LibraryCourse = {
  code: string;
  title: string;
  departmentId: string | null;
  level: string | null;
  docs: number;
  pastQuestions: number;
  downloads: number;
};

/** `library_queue()`: an upload to review, or (staff and the team) a live document with open reports. */
export type ReviewItem = {
  id: string;
  title: string;
  course: string;
  courseTitle: string | null;
  type: DocType;
  level: string;
  department: string | null;
  uploaderName: string | null;
  uploaderRole: UploaderRole;
  pages: number | null;
  sizeBytes: number | null;
  filePath: string;
  status: DocStatus;
  createdAt: string;
  openReports: number;
  reportReasons: ReportReason[];
};

export type SearchParams = {
  query?: string;
  course?: string | null;
  type?: DocType | null;
  level?: string | null;
  departmentId?: string | null;
  facultyId?: string | null;
  limit?: number;
  offset?: number;
};

/** Your reading state for one document (library_progress). */
export type ReadingState = { progress: number; downloaded: boolean };

// ── AI study help ───────────────────────────────────────────────────────────────────────────

export type StudySummary = { overview: string; keyPoints: string[]; examTips: string[] };
export type Flashcard = { front: string; back: string };
export type QuizQuestion = { question: string; options: string[]; answer: number; explanation: string };

export type StudyContent =
  | { kind: 'summary'; summary: StudySummary }
  | { kind: 'flashcards'; cards: Flashcard[] }
  | { kind: 'quiz'; questions: QuizQuestion[] };

/** What study-ai answers (and the mock, with canned content). */
export type StudyAnswer =
  | {
      state: 'ready';
      content: StudyContent;
      /** True when it came from the cache (someone asked before), so it cost nothing. */
      cached: boolean;
      /** How much of the document the model read: 1 = all of it. */
      coverage: number;
      /** Generations used today and the daily limit; null when not counted (cached or mock). */
      used: number | null;
      limit: number | null;
    }
  | { state: 'pending' }
  | { state: 'limit'; used: number; limit: number }
  | { state: 'unavailable'; reason: 'not_live' | 'no_text' | 'not_allowed' | 'refused' };

export class LibraryError extends Error {
  code: string;
  status: number;
  constructor(code: string, status = 0) {
    super(code);
    this.name = 'LibraryError';
    this.code = code;
    this.status = status;
  }
}

/** Words for a LibraryError code, for toasts. Never includes server text. */
export function libraryMessage(e: unknown): string {
  const code = e instanceof LibraryError ? e.code : '';
  switch (code) {
    case 'offline':
      return 'You’re offline — try again when you have signal.';
    case 'sign_in_required':
      return 'Sign in again to use the library.';
    case 'doc_not_found':
      return 'That document isn’t available any more.';
    case 'not_allowed':
      return 'You can’t do that here.';
    case 'not_in_review':
      return 'Someone already reviewed this one.';
    case 'reason_needed':
      return 'Add a short reason first.';
    case 'already_reported':
      return 'You already reported this. The library team will look at it.';
    case 'too_many_uploads':
      return 'That’s a lot of uploads for one day — try again tomorrow.';
    case 'over_cap':
      return 'Your downloads are full. Remove one to make room.';
    case 'low_space':
      return 'Your phone is almost full. Free some space and try again.';
    case 'download_failed':
      return 'The download didn’t finish. Try again.';
    default:
      return 'Something went wrong. Try again.';
  }
}

/** What screens call, in mock and live mode alike (lib/library/api.ts and mock.ts). */
export type LibraryService = {
  live: boolean;
  search(p?: SearchParams): Promise<LibraryDoc[]>;
  shelf(limit?: number): Promise<LibraryDoc[]>;
  doc(id: string): Promise<LibraryDoc | null>;
  mine(): Promise<LibraryDoc[]>;
  courses(p?: { departmentId?: string | null; level?: string | null }): Promise<LibraryCourse[]>;
  reading(): Promise<Record<string, ReadingState>>;
  setProgress(docId: string, progress: number): Promise<void>;
  saved(): Promise<string[]>;
  setSaved(docId: string, on: boolean): Promise<void>;
  recordDownload(docId: string, offline?: boolean): Promise<number>;
  forgetOffline(docId: string): Promise<void>;
  report(docId: string, reason: ReportReason, detail?: string): Promise<string>;
  queue(as?: LibraryAs): Promise<ReviewItem[]>;
  review(docId: string, approve: boolean, note?: string | null, as?: LibraryAs): Promise<DocStatus>;
  takeDown(docId: string, reason: string, as?: LibraryAs): Promise<unknown>;
  dismissReport(reportId: string, note?: string | null, as?: LibraryAs): Promise<unknown>;
  restore(docId: string, note?: string | null, as?: LibraryAs): Promise<unknown>;
  appointRep(userId: string, departmentId: string | null, as?: LibraryAs): Promise<string>;
  removeRep(userId: string, departmentId: string | null, as?: LibraryAs): Promise<unknown>;
  study(docId: string, kind: StudyKind): Promise<StudyAnswer>;
};

/** Live documents carry their file, status and review note; the prototype's samples don't. */
export function isLiveDoc(doc: LibraryDoc | null | undefined): doc is LiveDoc {
  return !!doc && 'filePath' in doc && 'status' in doc;
}
