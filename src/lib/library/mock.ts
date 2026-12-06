/**
 * The library in mock mode: the prototype's sample documents (src/data/library) and canned AI study
 * help, the same content the document screen shows. Nothing leaves the phone. Reading state, saves
 * and offline copies stay in the prototype's store (store/library), so these calls are no-ops.
 * Relative imports only (unit-tested in plain Node).
 */
import { docById, docs, type LibraryDoc } from '../../data/library';
import type { LibraryCourse, ReadingState, ReportReason, ReviewItem, SearchParams, StudyAnswer, StudyContent, StudyKind } from './types';

/** The prototype's search: type, course, and the words in the title, course code or course title. */
export function searchSample(p: SearchParams = {}, list: LibraryDoc[] = docs): LibraryDoc[] {
  const q = (p.query ?? '').trim().toLowerCase();
  return list.filter(
    (d) => (!p.type || d.type === p.type) && (!p.course || d.course === p.course) && (!q || `${d.title} ${d.course} ${d.courseTitle}`.toLowerCase().includes(q)),
  );
}

/** Canned study help, as the prototype's study assistant shows it. */
export const CANNED_STUDY: Record<StudyKind, StudyContent> = {
  summary: {
    kind: 'summary',
    summary: {
      overview: 'The topics this paper keeps coming back to, and how to answer them.',
      keyPoints: [
        'CPU scheduling sums appear every year — practise FCFS, SJF and Round Robin.',
        'Learn the 4 deadlock conditions by heart; Banker’s algorithm is usually 10+ marks.',
        'Paging + TLB questions favour short definitions with a diagram.',
      ],
      examTips: ['Show your working for scheduling sums: Gantt chart first, then the averages.'],
    },
  },
  quiz: {
    kind: 'quiz',
    questions: [
      {
        question: 'Which scheduling algorithm can cause starvation?',
        options: ['FCFS', 'Round Robin', 'SJF', 'All of the above'],
        answer: 2,
        explanation: 'Long jobs can wait forever under SJF.',
      },
    ],
  },
  flashcards: {
    kind: 'flashcards',
    cards: [
      { front: 'The four conditions for deadlock', back: 'Mutual exclusion, hold and wait, no preemption, circular wait.' },
      { front: 'What a TLB does', back: 'Caches recent page-table entries so most address translations skip the page table.' },
      { front: 'Round Robin in one line', back: 'Each process runs for one time quantum, then goes to the back of the ready queue.' },
    ],
  },
};

export function createMockLibrary() {
  return {
    live: false as const,
    search: async (p: SearchParams = {}) => searchSample(p),
    shelf: async () => docs,
    doc: async (id: string) => docById(id) ?? null,
    mine: async (): Promise<LibraryDoc[]> => [],
    async courses(): Promise<LibraryCourse[]> {
      const by = new Map<string, LibraryCourse>();
      for (const d of docs) {
        const c = by.get(d.course) ?? { code: d.course, title: d.courseTitle, departmentId: null, level: d.level, docs: 0, pastQuestions: 0, downloads: 0 };
        c.docs += 1;
        c.pastQuestions += d.type === 'Past questions' ? 1 : 0;
        c.downloads += d.downloads;
        by.set(d.course, c);
      }
      return [...by.values()].sort((a, b) => a.code.localeCompare(b.code));
    },
    reading: async (): Promise<Record<string, ReadingState>> => ({}),
    setProgress: async (_docId: string, _progress: number) => {},
    saved: async (): Promise<string[]> => [],
    setSaved: async (_docId: string, _on: boolean) => {},
    recordDownload: async (docId: string) => docById(docId)?.downloads ?? 0,
    forgetOffline: async (_docId: string) => {},
    report: async (_docId: string, _reason: ReportReason, _detail = '') => 'sample-report',
    queue: async (): Promise<ReviewItem[]> => [],
    review: async (_docId: string, approve: boolean) => (approve ? 'live' : 'declined') as 'live' | 'declined',
    takeDown: async () => null,
    dismissReport: async () => null,
    restore: async () => null,
    appointRep: async () => 'sample-rep',
    removeRep: async () => null,
    study: async (_docId: string, kind: StudyKind): Promise<StudyAnswer> => ({
      state: 'ready',
      content: CANNED_STUDY[kind],
      cached: true,
      coverage: 1,
      used: null,
      limit: null,
    }),
  };
}

export type MockLibrary = ReturnType<typeof createMockLibrary>;
