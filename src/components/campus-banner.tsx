import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useOps } from '@/store/ops';
import { bannerShows, usePlatform, type BannerTone } from '@/store/platform';
import { useStaffMode } from '@/store/session';
import { chapter } from '@/theme/chapter';
import { radius, type ThemeColor } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

/** How a CaChi HQ banner looks in the apps (and in HQ's preview). */
export const BANNER_LOOK: Record<BannerTone, { bg: ThemeColor; fg: ThemeColor; icon: IconName }> = {
  info: { bg: 'primarySoft', fg: 'primary', icon: 'information-circle' },
  warning: { bg: 'warningSoft', fg: 'warning', icon: 'warning' },
  critical: { bg: 'dangerSoft', fg: 'danger', icon: 'alert-circle' },
};

/**
 * What Campus Hub wants every student (and staff member) to see right now: deliveries paused
 * campus-wide (and why) and a short notice from the ops console, plus any banner CaChi HQ posted
 * for this campus. Nothing shows when there's nothing to say.
 */
export function CampusBanner({ style }: { style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const paused = useOps((s) => s.deliveriesPaused);
  const reason = useOps((s) => s.pauseReason);
  const notice = useOps((s) => s.notice);
  const staff = useStaffMode();
  const allBanners = usePlatform((s) => s.banners);
  const campusPause = usePlatform((s) => s.paused[chapter.id]);
  const banners = allBanners.filter((b) => bannerShows(b, chapter.id, staff ? 'staff' : 'students'));
  if (!paused && !notice && !banners.length && !campusPause) return null;
  return (
    <View style={[{ gap: 8 }, style]}>
      {campusPause && (
        <View style={[styles.row, { backgroundColor: t.dangerSoft }]} accessibilityRole="alert">
          <Icon name="pause-circle" size={18} color="danger" />
          <Text variant="small" style={{ flex: 1 }}>
            <Text variant="smallStrong" color="danger">
              Campus Hub is paused at {chapter.short}: {campusPause.reason.replace(/\.$/, '')}.{' '}
            </Text>
            Orders you’ve already paid for still arrive, and refunds still go out.
          </Text>
        </View>
      )}
      {banners.map((b) => {
        const look = BANNER_LOOK[b.tone];
        return (
          <View key={b.id} style={[styles.row, { backgroundColor: t[look.bg] }]} accessibilityRole={b.tone === 'critical' ? 'alert' : undefined}>
            <Icon name={look.icon} size={18} color={look.fg} />
            <Text variant="small" style={{ flex: 1 }}>
              <Text variant="smallStrong" color={look.fg}>
                {b.title}.{' '}
              </Text>
              {b.body}
            </Text>
          </View>
        );
      })}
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
