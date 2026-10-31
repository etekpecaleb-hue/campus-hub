import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useLayout } from '@/hooks/use-layout';
import { useOnChange } from '@/hooks/use-on-change';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { Glass } from './glass';
import { Icon, type IconName } from './icon';
import { Tap } from './tap';
import { Text } from './text';

export type SheetAction = {
  icon: IconName;
  label: string;
  /** Small line under the label, e.g. "Only you can see this". Also shown when asking to confirm. */
  detail?: string;
  danger?: boolean;
  /** Ask first: the sheet turns into this question, with Cancel and the action. */
  confirm?: string;
  onPress: () => void;
};

/** A light buzz when a long-press opens a menu (phones only). */
export function longPressHaptic() {
  if (Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
}

/** Right-click opens the same menu as a long-press on the web — desktop users expect it. Spread onto a `Tap`. */
export function contextMenu(open: () => void): object {
  if (Platform.OS !== 'web') return {};
  return {
    onContextMenu: (e: { preventDefault: () => void }) => {
      e.preventDefault();
      open();
    },
  };
}

/**
 * The long-press menu: a glass bottom sheet (a centred card on desktop) with an optional header
 * — reactions for messages, a preview for chats, posts and products — and a list of actions.
 * Choosing an action closes the sheet first, then runs it; actions with `confirm` ask first.
 */
export function ActionSheet({ visible, onClose, header, actions }: { visible: boolean; onClose: () => void; header?: ReactNode; actions: SheetAction[] }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const [asking, setAsking] = useState<SheetAction | null>(null);
  useOnChange(visible, (open) => {
    if (!open) setAsking(null);
  });
  if (!visible) return null;

  const close = () => {
    setAsking(null);
    onClose();
  };
  const run = (a: SheetAction) => {
    close();
    a.onPress();
  };

  return (
    <Modal visible transparent animationType="none" onRequestClose={close}>
      <Animated.View entering={FadeIn.duration(150)} style={[styles.scrim, { backgroundColor: t.overlay }, isDesktop && styles.scrimDesk]}>
        <Tap style={StyleSheet.absoluteFill} onPress={close} scaleTo={1} accessibilityLabel="Close menu" />
        <Animated.View entering={SlideInDown.duration(220)} style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) + 6 }, isDesktop && styles.sheetDesk]}>
          <Glass variant="sheet" bare style={StyleSheet.absoluteFill} />
          <View style={[styles.grabber, { backgroundColor: t.border }]} />
          {asking ? (
            <Animated.View entering={FadeIn.duration(180)} style={styles.confirm}>
              <View style={[styles.confirmIcon, { backgroundColor: asking.danger ? t.dangerSoft : t.surfaceAlt }]}>
                <Icon name={asking.icon} size={24} color={asking.danger ? 'danger' : 'text'} />
              </View>
              <Text variant="h3" style={{ textAlign: 'center' }}>
                {asking.confirm}
              </Text>
              {asking.detail && (
                <Text variant="small" color="textMuted" style={{ textAlign: 'center' }}>
                  {asking.detail}
                </Text>
              )}
              <View style={styles.confirmRow}>
                <Tap onPress={() => setAsking(null)} accessibilityRole="button" accessibilityLabel="Cancel" style={[styles.confirmBtn, { backgroundColor: t.surfaceAlt }]}>
                  <Text variant="bodyStrong">Cancel</Text>
                </Tap>
                <Tap
                  onPress={() => run(asking)}
                  accessibilityRole="button"
                  accessibilityLabel={asking.label}
                  style={[styles.confirmBtn, { backgroundColor: asking.danger ? t.danger : t.primary }]}>
                  <Text variant="bodyStrong" style={{ color: '#fff' }}>
                    {asking.label}
                  </Text>
                </Tap>
              </View>
            </Animated.View>
          ) : (
            <>
              {header}
              <ScrollView style={styles.list} bounces={false} showsVerticalScrollIndicator={false}>
                {actions.map((a, i) => (
                  <Tap
                    key={a.label}
                    scaleTo={0.99}
                    onPress={() => (a.confirm ? setAsking(a) : run(a))}
                    accessibilityRole="button"
                    accessibilityLabel={a.label}
                    style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.glassBorder }]}>
                    <View style={[styles.icon, { backgroundColor: a.danger ? t.dangerSoft : t.surfaceAlt }]}>
                      <Icon name={a.icon} size={18} color={a.danger ? 'danger' : 'text'} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text variant="bodyStrong" color={a.danger ? 'danger' : 'text'}>
                        {a.label}
                      </Text>
                      {a.detail && (
                        <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                          {a.detail}
                        </Text>
                      )}
                    </View>
                  </Tap>
                ))}
              </ScrollView>
            </>
          )}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'flex-end' },
  scrimDesk: { justifyContent: 'center', alignItems: 'center' },
  // Long menus scroll instead of running off the top of small phones.
  sheet: { maxHeight: '90%', borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, paddingHorizontal: 16, paddingTop: 10, gap: 8, overflow: 'hidden' },
  list: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  sheetDesk: { width: 420, borderRadius: radius.xxl },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11 },
  icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  confirm: { alignItems: 'center', gap: 8, paddingTop: 6, paddingBottom: 4 },
  confirmIcon: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  confirmRow: { flexDirection: 'row', gap: 10, alignSelf: 'stretch', marginTop: 10 },
  confirmBtn: { flex: 1, height: 48, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
