import { FACULTIES, type Announcement, type Audience } from '@/data/announcements';

export type StudentProfile = { level: string; faculty: string; department: string; programme: 'undergraduate' | 'postgraduate' };

/** Is this announcement meant for this student? */
export function isForStudent(a: Announcement, s: StudentProfile) {
  const { programme, scope, targets } = a.audience;
  if (programme !== 'all' && programme !== s.programme) return false;
  if (scope === 'all') return true;
  if (scope === 'level') return targets.includes(s.level);
  if (scope === 'faculty') return targets.includes(s.faculty);
  return targets.includes(s.department);
}

const PROGRAMME = { all: 'All students', undergraduate: 'Undergraduates', postgraduate: 'Postgraduates' } as const;

/** "Everyone", "300L · Undergraduates", "Computer Science, Physics"… */
export function audienceLabel({ programme, scope, targets }: Audience) {
  if (scope === 'all') return programme === 'all' ? 'Whole school' : PROGRAMME[programme];
  const list = targets.length > 2 ? `${targets.slice(0, 2).join(', ')} +${targets.length - 2}` : targets.join(', ');
  return programme === 'all' ? list : `${list} · ${PROGRAMME[programme]}`;
}

/**
 * Rough reach for the composer ("about 4,200 students"). SAMPLE numbers for the prototype; the
 * real count comes from the student records the ICTC holds.
 */
const SAMPLE_TOTAL = { undergraduate: 28_000, postgraduate: 3_200 };
export function estimateReach({ programme, scope, targets }: Audience) {
  const base = programme === 'all' ? SAMPLE_TOTAL.undergraduate + SAMPLE_TOTAL.postgraduate : SAMPLE_TOTAL[programme];
  if (scope === 'all') return base;
  if (scope === 'level') return Math.round((base / 5) * targets.length);
  const departments = FACULTIES.reduce((n, f) => n + f.departments.length, 0);
  if (scope === 'faculty') {
    const share = targets.reduce((n, name) => n + (FACULTIES.find((f) => f.name === name)?.departments.length ?? 0), 0) / departments;
    return Math.round(base * share);
  }
  return Math.round((base / departments) * targets.length);
}
