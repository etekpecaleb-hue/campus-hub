import { StyleSheet, Text as RNText } from 'react-native';

import { contextMenu } from '@/components/ui/action-sheet';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

import { Icon, type IconName } from './icon';
import { Tap } from './tap';
import { Text } from './text';

type Props = {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  /** Long-press (right-click on the web), e.g. to edit a chat list. */
  onLongPress?: () => void;
  emoji?: string;
  icon?: IconName;
};

export function Chip({ label, selected, onPress, onLongPress, emoji, icon }: Props) {
  const t = useTheme();
  return (
    <Tap
      haptic
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      {...(onLongPress ? contextMenu(onLongPress) : {})}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? t.inverse : t.surface,
          borderColor: selected ? t.inverse : t.border,
        },
      ]}>
      {emoji && <RNText style={styles.emoji}>{emoji}</RNText>}
      {icon && <Icon name={icon} size={14} tint={selected ? t.onInverse : t.text} />}
      <Text variant="smallStrong" style={{ color: selected ? t.onInverse : t.text }}>
        {label}
      </Text>
    </Tap>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 38,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  emoji: { fontSize: 15 },
});
