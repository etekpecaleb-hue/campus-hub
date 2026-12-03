import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { chapter } from '@/theme/chapter';
import { fonts } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * The chapter lockup: the university's crest on a white tile, "campus hub", and "RSU Chapter"
 * under it with a gold rule. CaChi Cloud's byline (`ByCaChi`) stays on the same screens, so every
 * place that shows the school also shows who makes the app.
 *
 * The crest is the school's own file, never redrawn or recoloured. `iconOnly` drops the words for
 * the collapsed sidebar.
 */
export function ChapterLogo({
  size = 36,
  onDark,
  iconOnly,
  title = 18,
}: {
  size?: number;
  onDark?: boolean;
  iconOnly?: boolean;
  title?: number;
}) {
  const t = useTheme();
  const ink = onDark ? '#FFFFFF' : t.text;
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={`Campus Hub, ${chapter.name} chapter`}>
      <View style={[styles.tile, { width: size, height: size, borderRadius: size * 0.28 }]}>
        <Image source={chapter.crest} style={{ width: size * 0.84, height: size * 0.84 }} contentFit="contain" />
      </View>
      {!iconOnly && (
        <View>
          <Text style={{ fontFamily: fonts.display, fontSize: title, lineHeight: title * 1.08, color: ink }}>campus hub</Text>
          <View style={styles.chapterRow}>
            <View style={[styles.rule, { backgroundColor: chapter.colors.gold }]} />
            <Text style={{ fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.8, color: onDark ? 'rgba(255,255,255,0.75)' : t.textMuted }}>
              {`${chapter.short} CHAPTER`}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tile: {
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(14,21,48,0.08)',
  },
  chapterRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
  rule: { width: 14, height: 3, borderRadius: 2 },
});
