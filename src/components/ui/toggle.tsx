import { Platform, Switch } from 'react-native';

import { useTheme } from '@/theme/use-theme';

type Props = {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  /** Track colour when on (defaults to the brand colour). */
  onColor?: string;
  offColor?: string;
};

// react-native-web paints the "on" thumb teal unless it gets its own prop.
const webThumb = Platform.OS === 'web' ? { activeThumbColor: '#FFFFFF' } : {};

/** The app's on/off switch: brand track, white thumb on every platform. */
export function Toggle({ value, onValueChange, disabled, onColor, offColor }: Props) {
  const t = useTheme();
  return (
    <Switch
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      trackColor={{ true: onColor ?? t.primary, false: offColor ?? t.surfaceAlt }}
      thumbColor="#FFFFFF"
      {...webThumb}
    />
  );
}
