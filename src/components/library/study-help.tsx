import { LinearGradient } from 'expo-linear-gradient';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { Badge } from '@/components/ui/badge';
import { Chip } from '@/components/ui/chip';
import type { IconName } from '@/components/ui/icon';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useStudyHelp, type StudyState } from '@/hooks/use-library';
import type { Flashcard, QuizQuestion, StudyAnswer, StudyKind, StudySummary } from '@/lib/library';
import { fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const KINDS: { kind: StudyKind; label: string; icon: IconName }[] = [
  { kind: 'summary', label: 'Summarise', icon: 'list' },
  { kind: 'flashcards', label: 'Flashcards', icon: 'documents' },
  { kind: 'quiz', label: 'Quiz me', icon: 'help-circle' },
];

const white = (a: number) => `rgba(255,255,255,${a})`;

/**
 * Live AI study help on a document (study-ai through lib/library): a summary, flashcards or a short
 * quiz made from the file itself. Answers are shared: the first student to ask waits a few seconds,
 * everyone after gets it at once. Mock mode keeps the prototype's canned assistant instead.
 */
export function StudyHelp({ docId, title }: { docId: string; title: string }) {
  const { state, ask, asking } = useStudyHelp(docId);
  return (
    <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.card}>
      <View style={[styles.glow, { backgroundColor: palette.ember, width: 240, height: 240, right: -90, top: -110, opacity: 0.45 }]} />
      <Stripes color={white(0.045)} />
      <View style={styles.inline}>
        <Badge label="AI study assistant" tone="accent" icon="sparkles" />
      </View>
      <Text style={{ fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: '#fff' }}>Study smarter with this file</Text>
      <Text variant="small" style={{ color: white(0.8) }}>
        A summary, flashcards or a practice quiz made from “{title}”.
      </Text>
      <View style={[styles.inline, { flexWrap: 'wrap' }]}>
        {KINDS.map((k) => (
          <Chip key={k.kind} label={k.label} icon={k.icon} selected={state?.kind === k.kind} onPress={() => !asking && void ask(k.kind)} />
        ))}
      </View>
      {state && <Output key={`${state.kind}-${state.status}`} state={state} onRetry={() => void ask(state.kind)} />}
      <Text variant="small" style={{ color: white(0.6), fontSize: 11 }}>
        Made by AI from this file only. It can get things wrong — check against your notes.
      </Text>
    </LinearGradient>
  );
}

function Output({ state, onRetry }: { state: StudyState; onRetry: () => void }) {
  if (state.status === 'loading') {
    return (
      <Animated.View entering={FadeIn.duration(220)} style={styles.out}>
        <Text variant="small" style={{ color: '#fff' }}>
          Reading the file… the first answer for a file takes a few seconds.
        </Text>
      </Animated.View>
    );
  }
  if (state.status === 'error') return <Note text={state.message} onRetry={onRetry} />;
  return <Answer answer={state.answer} onRetry={onRetry} />;
}

function Answer({ answer, onRetry }: { answer: StudyAnswer; onRetry: () => void }) {
  switch (answer.state) {
    case 'pending':
      return <Note text="Still working on it — try again in a minute." onRetry={onRetry} />;
    case 'limit':
      return <Note text={`You’ve used today’s ${answer.limit} new AI answers. Answers someone already asked for still open — try another file, or come back tomorrow.`} />;
    case 'unavailable':
      return (
        <Note
          text={
            answer.reason === 'no_text'
              ? 'This file has no text the assistant can read — it may be a scan or a photo.'
              : answer.reason === 'refused'
                ? 'The assistant can’t help with this file.'
                : answer.reason === 'not_allowed'
                  ? 'AI study help is for verified students and staff on this campus.'
                  : 'This file isn’t in the library any more.'
          }
        />
      );
    case 'ready': {
      const { content } = answer;
      const notes = [
        answer.coverage < 1 ? `Made from the first ${Math.max(1, Math.round(answer.coverage * 100))}% of this file.` : null,
        !answer.cached && answer.used !== null && answer.limit !== null ? `${answer.used} of ${answer.limit} new AI answers used today.` : null,
      ].filter(Boolean);
      return (
        <Animated.View entering={FadeIn.duration(220)} style={{ gap: 10 }}>
          {content.kind === 'summary' && <Summary summary={content.summary} />}
          {content.kind === 'flashcards' && <Cards cards={content.cards} />}
          {content.kind === 'quiz' && <Quiz questions={content.questions} />}
          {notes.length > 0 && (
            <Text variant="small" style={{ color: white(0.65), fontSize: 11 }}>
              {notes.join(' ')}
            </Text>
          )}
        </Animated.View>
      );
    }
  }
}

function Note({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <Animated.View entering={FadeIn.duration(220)} style={styles.out}>
      <Text variant="small" style={{ color: '#fff' }}>
        {text}
      </Text>
      {onRetry && (
        <Tap onPress={onRetry} style={[styles.option, { alignSelf: 'flex-start' }]} accessibilityRole="button">
          <Text variant="smallStrong" style={{ color: '#fff' }}>
            Try again
          </Text>
        </Tap>
      )}
    </Animated.View>
  );
}

function Summary({ summary }: { summary: StudySummary }) {
  return (
    <View style={styles.out}>
      {!!summary.overview && (
        <Text variant="small" style={{ color: '#fff' }}>
          {summary.overview}
        </Text>
      )}
      {summary.keyPoints.map((p) => (
        <Text key={p} variant="small" style={{ color: '#fff' }}>
          • {p}
        </Text>
      ))}
      {summary.examTips.length > 0 && (
        <>
          <Text variant="smallStrong" style={{ color: '#fff', marginTop: 4 }}>
            Revision tips
          </Text>
          {summary.examTips.map((p) => (
            <Text key={p} variant="small" style={{ color: white(0.9) }}>
              • {p}
            </Text>
          ))}
        </>
      )}
    </View>
  );
}

function Cards({ cards }: { cards: Flashcard[] }) {
  const [at, setAt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const card = cards[at];
  const go = (next: number) => {
    setAt(next);
    setFlipped(false);
  };
  return (
    <View style={styles.out}>
      <Tap onPress={() => setFlipped((f) => !f)} accessibilityRole="button" accessibilityLabel={flipped ? 'Show the question' : 'Show the answer'} style={styles.flash}>
        <Animated.View key={`${at}-${flipped}`} entering={FadeIn.duration(220)} style={{ gap: 6 }}>
          <Text variant="caption" style={{ color: white(0.6), fontSize: 10 }}>
            {flipped ? 'Answer' : 'Question'}
          </Text>
          <Text variant={flipped ? 'small' : 'smallStrong'} style={{ color: '#fff' }}>
            {flipped ? card.back : card.front}
          </Text>
        </Animated.View>
      </Tap>
      <View style={[styles.inline, { justifyContent: 'space-between' }]}>
        <Text variant="small" style={{ color: white(0.7), fontSize: 12 }}>
          Card {at + 1} of {cards.length} · tap to flip
        </Text>
        <View style={styles.inline}>
          {at > 0 && <Step label="Back" onPress={() => go(at - 1)} />}
          {at < cards.length - 1 && <Step label="Next" onPress={() => go(at + 1)} />}
        </View>
      </View>
    </View>
  );
}

function Quiz({ questions }: { questions: QuizQuestion[] }) {
  const t = useTheme();
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const done = at >= questions.length;

  if (done) {
    return (
      <View style={styles.out}>
        <Text variant="smallStrong" style={{ color: '#fff' }}>
          You got {score} of {questions.length}.
        </Text>
        <Step
          label="Try again"
          onPress={() => {
            setAt(0);
            setPicked(null);
            setScore(0);
          }}
        />
      </View>
    );
  }

  const q = questions[at];
  return (
    <Animated.View key={at} entering={FadeIn.duration(220)} style={styles.out}>
      <Text variant="smallStrong" style={{ color: '#fff' }}>
        Q{at + 1}. {q.question}
      </Text>
      {q.options.map((o, i) => {
        const shown = picked !== null;
        const right = i === q.answer;
        const border = shown && right ? t.success : shown && i === picked ? t.danger : 'transparent';
        return (
          <Tap
            key={`${i}-${o}`}
            disabled={shown}
            onPress={() => {
              setPicked(i);
              if (right) setScore((s) => s + 1);
            }}
            accessibilityRole="button"
            style={[styles.option, { borderWidth: 1, borderColor: border }]}>
            <Text variant="small" style={{ color: '#fff' }}>
              {String.fromCharCode(65 + i)}. {o}
            </Text>
          </Tap>
        );
      })}
      {picked !== null && (
        <>
          <Text variant="small" style={{ color: white(0.9) }}>
            {picked === q.answer ? 'Correct! ' : 'Not quite. '}
            {q.explanation}
          </Text>
          <Step
            label={at === questions.length - 1 ? 'See your score' : 'Next question'}
            onPress={() => {
              setAt(at + 1);
              setPicked(null);
            }}
          />
        </>
      )}
    </Animated.View>
  );
}

function Step({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Tap onPress={onPress} accessibilityRole="button" style={[styles.option, { alignSelf: 'flex-start' }]}>
      <Text variant="smallStrong" style={{ color: '#fff' }}>
        {label}
      </Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  card: { borderRadius: radius.xxl, padding: 20, gap: 12, overflow: 'hidden' },
  glow: { position: 'absolute', borderRadius: 999 },
  out: { gap: 8, backgroundColor: white(0.08), padding: 12, borderRadius: radius.lg },
  option: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md, backgroundColor: white(0.08) },
  flash: { minHeight: 96, justifyContent: 'center', padding: 14, borderRadius: radius.md, backgroundColor: white(0.06) },
});
