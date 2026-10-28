import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon } from '@/components/ui/icon';
import { Stripes } from '@/components/ui/stripes';
import { Text } from '@/components/ui/text';
import type { LibraryDoc } from '@/data/library';
import { fonts, gradients } from '@/theme/tokens';

/** Generated book cover: brand gradient, stripe texture and the course code set big. Zero image bytes. */
export function BookCover({ doc, width = 140, style }: { doc: LibraryDoc; width?: number; style?: StyleProp<ViewStyle> }) {
  const g = gradients[doc.cover];
  const height = Math.round(width * 1.38);
  const unit = width / 140;
  return (
    <View style={[styles.cover, { width, height, borderRadius: 12 * unit }, style]}>
      <LinearGradient colors={[g[0], g[1]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <Stripes color="rgba(255,255,255,0.08)" spacing={Math.max(8, 14 * unit)} thickness={Math.max(3, 6 * unit)} />
      <View style={[styles.spine, { width: 7 * unit }]} />
      <View style={[styles.body, { padding: 12 * unit, paddingLeft: 16 * unit }]}>
        <Text variant="caption" numberOfLines={1} style={{ color: 'rgba(255,255,255,0.85)', fontSize: Math.max(7, 9 * unit) }}>
          {doc.type}
        </Text>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <Text style={{ fontFamily: fonts.display, color: '#fff', fontSize: 25 * unit, lineHeight: 27 * unit }}>{doc.course}</Text>
          <Text numberOfLines={3} style={{ fontFamily: fonts.bold, color: 'rgba(255,255,255,0.92)', fontSize: Math.max(7, 10.5 * unit), lineHeight: Math.max(9, 13 * unit), marginTop: 4 * unit }}>
            {doc.courseTitle}
          </Text>
        </View>
        <View style={styles.footer}>
          {doc.verified && <Icon name="shield-checkmark" size={Math.max(9, 12 * unit)} tint="#fff" />}
          <Text numberOfLines={1} style={{ fontFamily: fonts.semibold, color: 'rgba(255,255,255,0.85)', fontSize: Math.max(7, 9 * unit), flex: 1 }}>
            {doc.session}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    overflow: 'hidden',
    shadowColor: '#3A1208',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  spine: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.18)' },
  body: { flex: 1 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
