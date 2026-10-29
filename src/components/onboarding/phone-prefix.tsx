import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/text';
import { useTheme } from '@/theme/use-theme';

/** "🇳🇬 +234" for phone fields — the flag is drawn because Windows has no flag emoji (it prints "NG"). */
export function PhonePrefix() {
  const t = useTheme();
  return (
    <View style={[styles.prefix, { borderColor: t.border }]}>
      <View style={styles.flag}>
        <View style={{ flex: 1, backgroundColor: '#008751' }} />
        <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />
        <View style={{ flex: 1, backgroundColor: '#008751' }} />
      </View>
      <Text variant="bodyStrong">+234</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  prefix: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 10, borderRightWidth: 1, height: 26 },
  flag: { flexDirection: 'row', width: 22, height: 15, borderRadius: 3, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.2)' },
});
