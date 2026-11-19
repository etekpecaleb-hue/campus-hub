import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useOps } from '@/store/ops';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/**
 * What Campus Hub's team wants every student (and staff member) to see right now, set in the ops
 * console: deliveries paused campus-wide (and why), and a short notice. Nothing shows when there's
 * nothing to say.
 */
export function CampusBanner({ style }: { style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const paused = useOps((s) => s.deliveriesPaused);
  const reason = useOps((s) => s.pauseReason);
  const notice = useOps((s) => s.notice);
  if (!paused && !notice) return null;
  return (
    <View style={[{ gap: 8 }, style]}>
      {paused && (
        <View style={[styles.row, { backgroundColor: t.dangerSoft }]} accessibilityRole="alert">
          <Icon name="pause-circle" size={18} color="danger" />
          <Text variant="small" style={{ flex: 1 }}>
            <Text variant="smallStrong" color="danger">
              Deliveries are paused — {reason.toLowerCase()}.{' '}
            </Text>
            You can still order for pickup. We’ll tell you the moment runners are back.
          </Text>
        </View>
      )}
      {!!notice && (
        <View style={[styles.row, { backgroundColor: t.primarySoft }]}>
          <Icon name="megaphone" size={18} color="primary" />
          <Text variant="small" style={{ flex: 1 }}>
            <Text variant="smallStrong" color="primary">
              From Campus Hub:{' '}
            </Text>
            {notice}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.lg },
});
