import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { photoUrl } from '@/data/photos';
import { useLayout } from '@/hooks/use-layout';
import { useSettings } from '@/store/settings';

type Slide = {
  /** A full URL (Wikimedia Commons) or an Unsplash photo id. */
  src: string;
  label: string;
  /** CC BY-SA photos must be credited: photographer, licence and a link to the source. */
  credit?: { by: string; license: string; href: string };
};

const commons = (path: string, width: number) => `https://upload.wikimedia.org/wikipedia/commons/thumb/${path}/${width}px-${path.split('/').pop()}`;

/**
 * The welcome hero's backdrop: real photos of Rivers State University (Wikimedia Commons,
 * CC BY-SA 4.0, credited on screen) alternating with students, a lecture, food and events (Unsplash licence).
 * Swap in the university's own photography once the ICTC shares it.
 */
const SLIDES: Slide[] = [
  {
    src: 'commons:2/26/Rivers_State_University_Social_Science_Building.jpg',
    label: 'Social Science building, RSU',
    credit: { by: 'Emmanuel Abere', license: 'CC BY-SA 4.0', href: 'https://commons.wikimedia.org/wiki/File:Rivers_State_University_Social_Science_Building.jpg' },
  },
  { src: 'photo-1655720348590-c739c860beed', label: 'Students between classes' },
  { src: 'photo-1665332195309-9d75071138f0', label: 'Food to your hostel' },
  {
    src: 'commons:3/3b/Faculty_of_Sciences%2C_Rivers_State_University.jpg',
    label: 'Faculty of Sciences, RSU',
    credit: { by: 'Michaelgodstimeake', license: 'CC BY-SA 4.0', href: 'https://commons.wikimedia.org/wiki/File:Faculty_of_Sciences,_Rivers_State_University.jpg' },
  },
  { src: 'photo-1736066330610-c102cab4e942', label: 'In the lecture hall' },
  { src: 'photo-1560172859-9db9c0b99820', label: 'Campus events' },
  {
    src: 'commons:a/a7/Rivers_state_university%2C_Port_Harcourt.jpg',
    label: 'Rivers State University, Port Harcourt',
    credit: { by: 'Umasoyee', license: 'CC BY-SA 4.0', href: 'https://commons.wikimedia.org/wiki/File:Rivers_state_university,_Port_Harcourt.jpg' },
  },
  { src: 'photo-1584012961506-b6fc4c9f3105', label: 'Students together on campus' },
  { src: 'photo-1758525860449-fa3602fceb31', label: 'Studying together' },
];

const HOLD_MS = 6000;
const FADE_MS = 1400;

function uri(src: string, width: number, saver: boolean) {
  if (src.startsWith('commons:')) return commons(src.slice('commons:'.length), saver ? 960 : width >= 1200 ? 1920 : 1280);
  return photoUrl(src, { width: Math.min(width, 1400), height: Math.round(Math.min(width, 1400) * 0.62), saver });
}

/**
 * Slow crossfade between campus photos behind the hero, under a dark wash so the headline keeps
 * its contrast. Only the current and previous photo are mounted (phones on data don't load all
 * six). No movement or zoom, and it holds still when the system asks for reduced motion.
 */
export function HeroBackdrop() {
  const { width, isDesktop } = useLayout();
  const saver = useSettings((s) => s.dataSaver);
  const reduced = useReducedMotion();
  const [{ active, prev }, setPair] = useState({ active: 0, prev: -1 });

  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => setPair((p) => ({ active: (p.active + 1) % SLIDES.length, prev: p.active })), HOLD_MS);
    return () => clearInterval(id);
  }, [reduced]);

  const go = (i: number) => setPair((p) => (i === p.active ? p : { active: i, prev: p.active }));
  const slide = SLIDES[active];

  return (
    <>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {SLIDES.map((s, i) => (i === active || i === prev ? <Layer key={s.src} uri={uri(s.src, width, saver)} visible={i === active} whole={!isDesktop} /> : null))}
        {/* Darker on the text side (left on desktop, everywhere on phones), so the copy always reads. */}
        <LinearGradient
          colors={isDesktop ? ['rgba(11,20,48,0.9)', 'rgba(25,47,89,0.5)', 'rgba(42,31,94,0.1)'] : ['rgba(11,20,48,0.8)', 'rgba(25,47,89,0.55)', 'rgba(42,31,94,0.72)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: isDesktop ? 0.3 : 1 }}
          style={StyleSheet.absoluteFill}
        />
      </View>
      <View style={[styles.footer, isDesktop ? { right: 24, top: 14 } : { left: 20, right: 20, top: 10 }]}>
        <View style={styles.dots}>
          {SLIDES.map((s, i) => (
            <Tap key={s.src} onPress={() => go(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Show photo: ${s.label}`}>
              <View style={[styles.dot, i === active && styles.dotOn]} />
            </Tap>
          ))}
        </View>
        <Tap
          disabled={!slide.credit}
          onPress={() => slide.credit && Linking.openURL(slide.credit.href)}
          accessibilityRole={slide.credit ? 'link' : undefined}
          style={{ flexShrink: 1 }}>
          <Text variant="small" numberOfLines={1} style={styles.credit}>
            {slide.label}
            {slide.credit ? ` · Photo: ${slide.credit.by}, ${slide.credit.license}` : ''}
          </Text>
        </Tap>
      </View>
    </>
  );
}

/**
 * `whole` (phones): the hero is tall and narrow there, so filling it would crop a wide photo to a
 * sliver. Instead the whole photo shows at full width, over a blurred copy of itself that fills the rest.
 */
function Layer({ uri: source, visible, whole }: { uri: string; visible: boolean; whole?: boolean }) {
  const opacity = useSharedValue(0);
  useEffect(() => {
    opacity.set(withTiming(visible ? 1 : 0, { duration: FADE_MS }));
  }, [visible, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Image source={{ uri: source }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={whole ? 24 : 0} transition={0} />
      {whole && <Image source={{ uri: source }} style={StyleSheet.absoluteFill} contentFit="contain" contentPosition="center" transition={0} />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  footer: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 12, zIndex: 2 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.35)' },
  dotOn: { width: 20, backgroundColor: '#E8B923' },
  credit: { color: 'rgba(255,255,255,0.6)', fontSize: 11 },
});
