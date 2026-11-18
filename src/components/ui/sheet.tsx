import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLayout } from '@/hooks/use-layout';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { Glass } from './glass';
import { Icon } from './icon';
import { Tap } from './tap';
import { Text } from './text';

/**
 * A titled glass sheet for small screens of their own (settings, forms, lists): slides up from the
 * bottom on phones, a centred card on desktop. The body scrolls; `footer` stays pinned (e.g. Save).
 * Render it outside any pressable card — a press inside a Modal still bubbles to its React parent.
 */
export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(150)} style={[styles.scrim, { backgroundColor: t.overlay }, isDesktop && styles.scrimDesk]}>
        <Tap style={StyleSheet.absoluteFill} onPress={onClose} scaleTo={1} accessibilityLabel={`Close ${title}`} />
        <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={isDesktop ? styles.deskWrap : styles.phoneWrap} pointerEvents="box-none">
          <Animated.View entering={SlideInDown.duration(220)} style={[styles.sheet, isDesktop && styles.sheetDesk]}>
            <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
            <View style={styles.head}>
              {!isDesktop && <View style={[styles.grabber, { backgroundColor: t.border }]} />}
              <View style={styles.titleRow}>
                <Text variant="h3" style={{ flex: 1 }}>
                  {title}
                </Text>
                <Tap onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
                  <Icon name="close" size={22} color="textMuted" />
                </Tap>
              </View>
            </View>
            <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              {children}
            </ScrollView>
            {footer ? (
              <View style={[styles.footer, { borderTopColor: t.glassBorder, paddingBottom: isDesktop ? 16 : Math.max(insets.bottom, 12) }]}>{footer}</View>
            ) : (
              !isDesktop && <View style={{ height: Math.max(insets.bottom, 12) }} />
            )}
          </Animated.View>
        </KeyboardAvoidingView>
      </Animated.View>
    </Modal>
  );
}

/** A small heading inside a Sheet. */
export function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <Text variant="caption" color="textMuted">
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end' },
  scrimDesk: { justifyContent: 'center', alignItems: 'center' },
  phoneWrap: { flex: 1, justifyContent: 'flex-end' },
  deskWrap: { width: 520, maxWidth: '92%', maxHeight: '86%' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, overflow: 'hidden' },
  sheetDesk: { maxHeight: '100%', borderRadius: radius.xxl },
  head: { paddingHorizontal: 18, paddingTop: 10, gap: 8 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  scroll: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  body: { paddingHorizontal: 18, paddingTop: 6, paddingBottom: 18, gap: 22 },
  footer: { paddingHorizontal: 18, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
