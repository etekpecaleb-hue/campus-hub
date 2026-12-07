/**
 * Database rows → what screens show. Relative imports only (unit-tested in plain Node).
 */
import type { GradientName } from '../../theme/tokens';
import type { LibraryCourse, LiveDoc, ReportReason, ReviewItem, ShelfRow } from './types';

/** Covers white text sits on comfortably (the light gradients are left out). */
const COVERS: GradientName[] = ['ember', 'flame', 'blaze', 'magma', 'raspberry', 'coral', 'dusk', 'night'];

/** The same document always gets the same generated cover. */
export function coverFor(id: string): GradientName {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return COVERS[h % COVERS.length];
}

/** 'csc301', 'CSC-301' and 'csc  301' → 'CSC 301' (the database's library_course_code). */
export function courseCode(input: string): string {
  const m = input.match(/^\s*([A-Za-z]{2,4})\s*-?\s*(\d{3}[A-Za-z]?)\s*$/);
  return m ? `${m[1]} ${m[2]}`.toUpperCase() : input.trim().replace(/\s+/g, ' ').toUpperCase();
}

/** Megabytes with one decimal, the way the prototype shows sizes. */
export function megabytes(bytes: number | null | undefined): number {
  if (!bytes || bytes <= 0) return 0;
  return Math.max(0.1, Math.round((bytes / 1_048_576) * 10) / 10);
}

export function toLiveDoc(r: ShelfRow): LiveDoc {
  return {
    id: r.id,
    title: r.title,
    course: r.course_code,
    courseTitle: r.course_title ?? '',
    type: r.type,
    level: r.level,
    department: r.department ?? '',
    uploader: { name: r.uploader_name ?? 'A student', role: r.uploader_role },
    session: r.session ?? '',
    pages: r.pages ?? 0,
    sizeMB: megabytes(r.size_bytes),
    downloads: r.downloads ?? 0,
    // No ratings in live data yet; screens hide a zero rating.
    rating: 0,
    verified: !!r.verified,
    cover: coverFor(r.id),
    summary: r.summary ?? '',
    contents: r.contents ?? [],
    status: r.status,
    filePath: r.file_path,
    sizeBytes: r.size_bytes,
    reviewNote: r.review_note,
    uploaderId: r.uploader_id,
    departmentId: r.department_id,
    facultyId: r.faculty_id,
    createdAt: r.created_at,
  };
}

export type CourseRow = {
  course_code: string;
  course_title: string | null;
  department_id: string | null;
  level: string | null;
  docs: number | string;
  past_questions: number | string;
  downloads: number | string;
};

export function toCourse(r: CourseRow): LibraryCourse {
  return {
    code: r.course_code,
    title: r.course_title ?? '',
    departmentId: r.department_id,
    level: r.level,
    docs: Number(r.docs) || 0,
    pastQuestions: Number(r.past_questions) || 0,
    downloads: Number(r.downloads) || 0,
  };
}

export type QueueRow = {
  id: string;
  title: string;
  course_code: string;
  course_title: string | null;
  type: ReviewItem['type'];
  level: string;
  department: string | null;
  uploader_name: string | null;
  uploader_role: ReviewItem['uploaderRole'];
  pages: number | null;
  size_bytes: number | null;
  file_path: string;
  status: ReviewItem['status'];
  created_at: string;
  open_reports: number | string;
  report_reasons: ReportReason[] | null;
};

export function toReviewItem(r: QueueRow): ReviewItem {
  return {
    id: r.id,
    title: r.title,
    course: r.course_code,
    courseTitle: r.course_title,
    type: r.type,
    level: r.level,
    department: r.department,
    uploaderName: r.uploader_name,
    uploaderRole: r.uploader_role,
    pages: r.pages,
    sizeBytes: r.size_bytes,
    filePath: r.file_path,
    status: r.status,
    createdAt: r.created_at,
    openReports: Number(r.open_reports) || 0,
    reportReasons: r.report_reasons ?? [],
  };
}
