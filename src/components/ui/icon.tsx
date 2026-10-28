import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';

import type { ThemeColor } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

type Props = {
  name: IconName;
  size?: number;
  color?: ThemeColor;
  /** Raw color, overrides `color`. */
  tint?: string;
};

export function Icon({ name, size = 20, color = 'text', tint }: Props) {
  const t = useTheme();
  return <Ionicons name={name} size={size} color={tint ?? t[color]} />;
}
