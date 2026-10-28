import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/use-theme';

export const PAGE_MAX_WIDTH = 1240;

/** Scrolling desktop page with a centred, max-width content column. */
export function Page({ children, contentStyle }: { children: ReactNode; contentStyle?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: t.background }} contentContainerStyle={styles.scroll}>
      <View style={[styles.content, contentStyle]}>{children}</View>
    </ScrollView>
  );
}

export function PageHeader({ eyebrow, title, subtitle, right }: { eyebrow?: string; title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <View style={styles.header}>
      <View style={{ flex: 1, gap: 4 }}>
        {eyebrow && (
          <Text variant="caption" color="textMuted">
            {eyebrow}
          </Text>
        )}
        <Text variant="display">{title}</Text>
        {subtitle && <Text color="textMuted">{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 32, paddingTop: 28, paddingBottom: 56 },
  content: { width: '100%', maxWidth: PAGE_MAX_WIDTH, alignSelf: 'center', gap: 32 },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: 16 },
});
