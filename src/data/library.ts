import type { GradientName } from '@/theme/tokens';

export type DocType = 'Past questions' | 'Lecture notes' | 'Textbook' | 'Handout' | 'Project';

export const DOC_TYPES: DocType[] = ['Past questions', 'Lecture notes', 'Textbook', 'Handout', 'Project'];

export type LibraryDoc = {
  id: string;
  title: string;
  course: string;
  courseTitle: string;
  type: DocType;
  level: string;
  department: string;
  uploader: { name: string; role: 'Lecturer' | 'Class Rep' | 'Student' | 'Library' };
  session: string;
  pages: number;
  sizeMB: number;
  downloads: number;
  rating: number;
  /** Checked by the department or library before going live. */
  verified: boolean;
  cover: GradientName;
  summary: string;
  contents: string[];
};

/** The student's courses this semester (CSC 300L, second semester). */
/** Exams coming up for the signed-in student's courses (from the exam timetable). */
export const upcomingExams = [
  { code: 'CSC 305', title: 'Operating Systems', inDays: 9, venue: 'Convocation Arena' },
  { code: 'CSC 301', title: 'Data Structures', inDays: 16, venue: 'Lecture theatre' },
];

export const myCourses = [
  { code: 'CSC 301', title: 'Data Structures' },
  { code: 'CSC 303', title: 'Database Design' },
  { code: 'CSC 305', title: 'Operating Systems' },
  { code: 'CSC 307', title: 'Computer Networks' },
  { code: 'MTH 301', title: 'Linear Algebra' },
  { code: 'GST 301', title: 'Entrepreneurship' },
];

export const docs: LibraryDoc[] = [
  {
    id: 'csc305-pq',
    title: 'CSC 305 Past Questions (2019–2024)',
    course: 'CSC 305',
    courseTitle: 'Operating Systems',
    type: 'Past questions',
    level: '300L',
    department: 'Computer Science',
    uploader: { name: 'Femi Adebayo', role: 'Class Rep' },
    session: '2019–2024',
    pages: 48,
    sizeMB: 3.2,
    downloads: 2140,
    rating: 4.9,
    verified: true,
    cover: 'ember',
    summary: 'Six years of exam and test papers with the most-repeated topics marked: scheduling, deadlocks, memory management and file systems.',
    contents: ['2023/24 Second semester exam', '2022/23 Second semester exam', 'CA tests 2019–2023', 'Most repeated questions', 'Marking guide notes'],
  },
  {
    id: 'csc301-notes',
    title: 'Data Structures — Complete Lecture Notes',
    course: 'CSC 301',
    courseTitle: 'Data Structures',
    type: 'Lecture notes',
    level: '300L',
    department: 'Computer Science',
    uploader: { name: 'Dr. N. Okonkwo', role: 'Lecturer' },
    session: '2025/2026',
    pages: 120,
    sizeMB: 5.8,
    downloads: 1480,
    rating: 4.8,
    verified: true,
    cover: 'dusk',
    summary: 'Arrays, linked lists, stacks, queues, trees, heaps, hashing and graphs — with worked examples and pseudocode for every algorithm.',
    contents: ['Complexity & Big-O', 'Linked lists', 'Stacks & queues', 'Trees & BSTs', 'Heaps & priority queues', 'Hashing', 'Graphs & traversals'],
  },
  {
    id: 'csc305-notes',
    title: 'Operating Systems — Scheduling & Deadlocks',
    course: 'CSC 305',
    courseTitle: 'Operating Systems',
    type: 'Lecture notes',
    level: '300L',
    department: 'Computer Science',
    uploader: { name: 'Dr. A. Bello', role: 'Lecturer' },
    session: '2025/2026',
    pages: 64,
    sizeMB: 2.9,
    downloads: 960,
    rating: 4.7,
    verified: true,
    cover: 'magma',
    summary: 'CPU scheduling (FCFS, SJF, Round Robin, priority), process synchronisation, and deadlock detection & avoidance with the Banker’s algorithm.',
    contents: ['Processes & threads', 'CPU scheduling', 'Synchronisation', 'Deadlocks', 'Banker’s algorithm'],
  },
  {
    id: 'csc303-handout',
    title: 'Database Design Handout — Normalisation',
    course: 'CSC 303',
    courseTitle: 'Database Design',
    type: 'Handout',
    level: '300L',
    department: 'Computer Science',
    uploader: { name: 'Dr. K. Musa', role: 'Lecturer' },
    session: '2025/2026',
    pages: 24,
    sizeMB: 1.1,
    downloads: 740,
    rating: 4.6,
    verified: true,
    cover: 'flame',
    summary: 'Functional dependencies, 1NF to BCNF with worked examples, and a checklist for exam questions on normalisation.',
    contents: ['Functional dependencies', '1NF, 2NF, 3NF', 'BCNF', 'Worked examples'],
  },
  {
    id: 'csc307-pq',
    title: 'CSC 307 Computer Networks Past Questions',
    course: 'CSC 307',
    courseTitle: 'Computer Networks',
    type: 'Past questions',
    level: '300L',
    department: 'Computer Science',
    uploader: { name: 'Femi Adebayo', role: 'Class Rep' },
    session: '2020–2024',
    pages: 32,
    sizeMB: 2.0,
    downloads: 1190,
    rating: 4.8,
    verified: true,
    cover: 'raspberry',
    summary: 'OSI & TCP/IP models, subnetting drills, routing algorithms and past exam answers outlines.',
    contents: ['OSI & TCP/IP', 'Subnetting drills', 'Routing', 'Exam papers 2020–2024'],
  },
  {
    id: 'mth301-pq',
    title: 'MTH 301 Linear Algebra Past Questions',
    course: 'MTH 301',
    courseTitle: 'Linear Algebra',
    type: 'Past questions',
    level: '300L',
    department: 'Mathematics',
    uploader: { name: 'Ngozi Eze', role: 'Student' },
    session: '2018–2024',
    pages: 36,
    sizeMB: 2.4,
    downloads: 1620,
    rating: 4.7,
    verified: true,
    cover: 'gold',
    summary: 'Matrices, determinants, vector spaces, eigenvalues and eigenvectors — seven years of papers.',
    contents: ['Matrices', 'Determinants', 'Vector spaces', 'Eigenvalues', 'Exam papers'],
  },
  {
    id: 'gst301-text',
    title: 'GST 301: Entrepreneurship Studies',
    course: 'GST 301',
    courseTitle: 'Entrepreneurship',
    type: 'Textbook',
    level: '300L',
    department: 'General Studies',
    uploader: { name: 'University Library', role: 'Library' },
    session: '3rd edition',
    pages: 210,
    sizeMB: 9.4,
    downloads: 3020,
    rating: 4.4,
    verified: true,
    cover: 'coral',
    summary: 'The official GST textbook: business ideas, feasibility studies, financing a small business in Nigeria and case studies.',
    contents: ['Ideas & opportunity', 'Feasibility studies', 'Financing', 'Marketing', 'Nigerian case studies'],
  },
  {
    id: 'fyp-food',
    title: 'Final Year Project: Campus Food Delivery System',
    course: 'CSC 499',
    courseTitle: 'Final Year Project',
    type: 'Project',
    level: '400L',
    department: 'Computer Science',
    uploader: { name: 'Chidi Okafor', role: 'Student' },
    session: '2025',
    pages: 92,
    sizeMB: 4.6,
    downloads: 410,
    rating: 4.9,
    verified: true,
    cover: 'night',
    summary: 'A full project write-up: requirements, system design, implementation and testing of an offline-first ordering app.',
    contents: ['Introduction', 'Literature review', 'System design', 'Implementation', 'Testing & results'],
  },
  {
    id: 'csc311-notes',
    title: 'Software Engineering — Notes & Diagrams',
    course: 'CSC 311',
    courseTitle: 'Software Engineering',
    type: 'Lecture notes',
    level: '300L',
    department: 'Computer Science',
    uploader: { name: 'Kemi Alade', role: 'Student' },
    session: '2025/2026',
    pages: 58,
    sizeMB: 3.0,
    downloads: 530,
    rating: 4.5,
    verified: false,
    cover: 'blaze',
    summary: 'SDLC models, UML diagrams, requirements engineering and testing — summarised with clean diagrams.',
    contents: ['SDLC models', 'Requirements', 'UML', 'Testing'],
  },
];

export const docById = (id: string) => docs.find((d) => d.id === id);

/** Free plan download quota per month (Plus & Max are unlimited). */
export const FREE_DOWNLOADS_PER_MONTH = 5;

/** Mock page content for the reader. */
export function readerPages(doc: LibraryDoc): { heading: string; lines: string[] }[] {
  if (doc.type === 'Past questions') {
    return [
      {
        heading: `CRESTVIEW UNIVERSITY · DEPARTMENT OF ${doc.department.toUpperCase()}`,
        lines: [
          `${doc.course}: ${doc.courseTitle.toUpperCase()}`,
          '2023/2024 Second Semester Examination',
          'Instructions: Answer any FOUR questions. Time allowed: 2½ hours.',
          '',
          '1. (a) Define a process and explain how it differs from a thread. (5 marks)',
          '   (b) With the aid of a diagram, describe the five-state process model. (10 marks)',
          '',
          '2. (a) Distinguish between preemptive and non-preemptive scheduling. (4 marks)',
          '   (b) Five processes arrive at time 0 with burst times 10, 1, 2, 1 and 5. Compute the average waiting time under FCFS, SJF and Round Robin (q = 2). (11 marks)',
        ],
      },
      {
        heading: 'Questions 3 – 6',
        lines: [
          '3. (a) State the four necessary conditions for deadlock. (4 marks)',
          '   (b) Explain the Banker’s algorithm and apply it to the allocation table provided. (11 marks)',
          '',
          '4. Explain paging and segmentation. What problem does a TLB solve? (15 marks)',
          '',
          '5. Compare contiguous, linked and indexed file allocation. (15 marks)',
          '',
          '6. Write short notes on: (i) thrashing (ii) semaphores (iii) context switching. (15 marks)',
        ],
      },
      {
        heading: 'Most repeated topics (2019–2024)',
        lines: ['🔥 CPU scheduling calculations — appeared 6/6 years', '🔥 Deadlock conditions & Banker’s algorithm — 5/6 years', 'Paging & TLB — 4/6 years', 'Semaphores — 3/6 years'],
      },
    ];
  }
  return doc.contents.slice(0, 3).map((chapter, i) => ({
    heading: `Chapter ${i + 1} · ${chapter}`,
    lines: [
      `${doc.summary}`,
      '',
      `This chapter covers ${chapter.toLowerCase()} for ${doc.course} (${doc.courseTitle}). Key definitions are highlighted, and every section ends with practice questions similar to past exams.`,
      '',
      '• Definitions and core ideas',
      '• Worked example with step-by-step solution',
      '• Common exam mistakes to avoid',
      '• Practice questions',
    ],
  }));
}
