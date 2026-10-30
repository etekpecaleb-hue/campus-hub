import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { Icon, type IconName } from './icon';
import { Text } from './text';

export type SegmentOption<K extends string> = { key: K; label: string; sub?: string; icon?: IconName };

type Props<K extends string> = {
  options: SegmentOption<K>[];
  value: K;
  onChange: (key: K) => void;
};

const PAD = 4;

/** Segmented control with a sliding thumb. */
export function Segmented<K extends string>({ options, value, onChange }: Props<K>) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const segment = width > 0 ? (width - PAD * 2) / options.length : 0;
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const x = useSharedValue(0);

  useEffect(() => {
    x.set(withTiming(index * segment, { duration: 220, easing: Easing.out(Easing.cubic) }));
  }, [index, segment, x]);

  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const tall = options.some((o) => o.sub);

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.track, { backgroundColor: t.surfaceAlt, height: tall ? 64 : 44 }]}>
      {segment > 0 && (
        <Animated.View
          style={[
            styles.thumb,
            { width: segment, backgroundColor: t.surface, shadowColor: t.shadow },
            thumb,
          ]}
        />
      )}
      {options.map((o) => {
        const active = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={styles.option}>
            <View style={styles.labelRow}>
              {o.icon && <Icon name={o.icon} size={16} color={active ? 'primary' : 'textMuted'} />}
              <Text variant="smallStrong" color={active ? 'text' : 'textMuted'}>
                {o.label}
              </Text>
            </View>
            {o.sub && (
              <Text variant="small" color="textMuted" style={{ fontSize: 12 }}>
                {o.sub}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: radius.lg, padding: PAD },
  thumb: {
    position: 'absolute',
    top: PAD,
    bottom: PAD,
    left: PAD,
    borderRadius: radius.md,
    shadowOpacity: 1,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  option: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
