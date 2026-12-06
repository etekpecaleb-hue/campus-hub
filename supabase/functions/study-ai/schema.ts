/**
 * What study-ai asks the model for, as JSON schemas for structured outputs (output_config.format),
 * and the check every answer passes before it is cached or sent. The shapes match what the app
 * reads (src/lib/library/types.ts: StudySummary, Flashcard, QuizQuestion), so a cached result goes
 * out exactly as it was stored.
 *
 * Structured outputs accept no length or count limits (minLength, maxItems, minimum…) and need
 * `additionalProperties: false` on every object, so the counts live in the prompt and in check().
 */

export type StudyKind = 'summary' | 'flashcards' | 'quiz';
export const KINDS: readonly StudyKind[] = ['summary', 'flashcards', 'quiz'];
export const isKind = (v: unknown): v is StudyKind => typeof v === 'string' && (KINDS as readonly string[]).includes(v);

const text = (description: string) => ({ type: 'string', description });
const list = (description: string, items: Record<string, unknown>) => ({ type: 'array', description, items });
const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

export const SCHEMAS: Record<StudyKind, Record<string, unknown>> = {
  summary: object({
    overview: text('Two to four sentences on what the document covers.'),
    keyPoints: list('The most important ideas, one sentence each.', text('One key point.')),
    examTips: list('Practical revision tips drawn from the document.', text('One tip.')),
  }),
  flashcards: object({
    cards: list(
      'Flashcards for the most important facts, terms and ideas.',
      object({ front: text('A short question or term.'), back: text('The answer, in one or two sentences.') }),
    ),
  }),
  quiz: object({
    questions: list(
      'Multiple-choice questions that test understanding of the document.',
      object({
        question: text('The question.'),
        options: list('Exactly four answer options.', text('One option.')),
        answer: { type: 'integer', description: 'Index (0 to 3) of the correct option.' },
        explanation: text('One or two sentences on why that answer is right, from the document.'),
      }),
    ),
  }),
};

/** How many items an answer must have to be worth keeping, and the most the app shows. */
export const COUNTS = {
  keyPoints: { min: 2, max: 10 },
  examTips: { min: 0, max: 6 },
  cards: { min: 4, max: 20 },
  questions: { min: 3, max: 12 },
} as const;

const clean = (v: unknown, max = 600) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const strings = (v: unknown, max: number, len?: number) => (Array.isArray(v) ? v.map((x) => clean(x, len)).filter(Boolean).slice(0, max) : []);
const records = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)) : []);

export type SummaryContent = { overview: string; keyPoints: string[]; examTips: string[] };
export type FlashcardsContent = { cards: { front: string; back: string }[] };
export type QuizContent = { questions: { question: string; options: string[]; answer: number; explanation: string }[] };
export type Content = SummaryContent | FlashcardsContent | QuizContent;

/** The model's answer, tidied and checked. Null when it doesn't hold enough to show. */
export function check(kind: StudyKind, raw: unknown): Content | null {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  if (kind === 'summary') {
    const content: SummaryContent = {
      overview: clean(o.overview, 1200),
      keyPoints: strings(o.keyPoints, COUNTS.keyPoints.max),
      examTips: strings(o.examTips, COUNTS.examTips.max),
    };
    return content.overview && content.keyPoints.length >= COUNTS.keyPoints.min ? content : null;
  }
  if (kind === 'flashcards') {
    const cards = records(o.cards)
      .map((c) => ({ front: clean(c.front, 300), back: clean(c.back) }))
      .filter((c) => c.front && c.back)
      .slice(0, COUNTS.cards.max);
    return cards.length >= COUNTS.cards.min ? { cards } : null;
  }
  const questions = records(o.questions)
    .map((q) => ({ question: clean(q.question), options: strings(q.options, 6, 300), answer: Number(q.answer), explanation: clean(q.explanation) }))
    // Two identical options would make the answer ambiguous.
    .filter((q) => q.question && q.options.length >= 2 && new Set(q.options.map((x) => x.toLowerCase())).size === q.options.length)
    .filter((q) => Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length)
    .slice(0, COUNTS.questions.max);
  return questions.length >= COUNTS.questions.min ? { questions } : null;
}
