import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useMemo, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { useLayout } from '@/hooks/use-layout';

/** A real photo of Rivers State University. CC BY-SA photos must be credited on screen. */
type PhotoSlide = { kind: 'photo'; path: string; label: string; by: string; href: string };
/** A Campus Hub screen, shown in a phone. */
type FeatureSlide = { kind: 'feature'; shot: number; label: string };
type Slide = PhotoSlide | FeatureSlide;

const COMMONS = 'https://commons.wikimedia.org/wiki/File:';

/**
 * Only RSU's own campus (Wikimedia Commons, CC BY-SA 4.0, high resolution) and Campus Hub's own
 * screens. Swap in the university's official photography once the ICTC shares it.
 */
const SLIDES: Slide[] = [
  { kind: 'photo', path: 'f/f3/Main_Gate_into_RSU.jpg', label: 'Main gate, Rivers State University', by: 'Nellydieli', href: `${COMMONS}Main_Gate_into_RSU.jpg` },
  { kind: 'feature', shot: require('../../../assets/images/features/home.jpg'), label: 'Your campus, one home screen' },
  {
    kind: 'photo',
    path: 'a/a3/Some_students_at_the_Wiki_for_climate_and_Environmental_Literacy_Training_at_Rivers_State_University.jpg',
    label: 'Students at RSU',
    by: 'Ugwulebo',
    href: `${COMMONS}Some_students_at_the_Wiki_for_climate_and_Environmental_Literacy_Training_at_Rivers_State_University.jpg`,
  },
  { kind: 'feature', shot: require('../../../assets/images/features/market.jpg'), label: 'Shop every campus store' },
  { kind: 'photo', path: '2/26/Rivers_State_University_Social_Science_Building.jpg', label: 'Social Science building, RSU', by: 'Emmanuel Abere', href: `${COMMONS}Rivers_State_University_Social_Science_Building.jpg` },
  { kind: 'feature', shot: require('../../../assets/images/features/chats.jpg'), label: 'Chat with your class and friends' },
  {
    kind: 'photo',
    path: '3/33/Some_students_at_the_Wiki_for_Climate_and_Environmental_Literacy_Training_at_Rivers_State_University_%286%29.jpg',
    label: 'In class at RSU',
    by: 'Ugwulebo',
    href: `${COMMONS}Some_students_at_the_Wiki_for_Climate_and_Environmental_Literacy_Training_at_Rivers_State_University_(6).jpg`,
  },
  { kind: 'feature', shot: require('../../../assets/images/features/events.jpg'), label: 'Tickets for campus events' },
  { kind: 'photo', path: '3/3b/Faculty_of_Sciences%2C_Rivers_State_University.jpg', label: 'Faculty of Sciences, RSU', by: 'Michaelgodstimeake', href: `${COMMONS}Faculty_of_Sciences,_Rivers_State_University.jpg` },
  { kind: 'feature', shot: require('../../../assets/images/features/library.jpg'), label: 'Every past question, offline' },
  {
    kind: 'photo',
    path: '6/68/Some_students_at_the_Wiki_for_Climate_and_Environmental_Literacy_Training_at_Rivers_State_University_%285%29.jpg',
    label: 'Students at RSU',
    by: 'Ugwulebo',
    href: `${COMMONS}Some_students_at_the_Wiki_for_Climate_and_Environmental_Literacy_Training_at_Rivers_State_University_(5).jpg`,
  },
  { kind: 'feature', shot: require('../../../assets/images/features/trends.jpg'), label: 'What’s trending on campus' },
];

const HOLD_MS = 3000;
const FADE_MS = 800;

/** Wikimedia serves fixed thumbnail widths; 1920 is the largest every photo here has. */
const photoUri = (path: string, w: 1280 | 1920) => `https://upload.wikimedia.org/wikipedia/commons/thumb/${path}/${w}px-${path.split('/').pop()}`;

/**
 * The welcome hero's carousel: RSU campus photos alternating with Campus Hub screens, a new slide
 * every 3 seconds with an eased crossfade (no movement or zoom; it holds still for reduced motion).
 *
 * Desktop: photos fill the hero behind the copy; screens stand in a phone on the right.
 * Phones: a band at the top in the photos' own shape (4:3), so nothing is cropped hard or blurred,
 * with the copy underneath.
 */
export function HeroBackdrop() {
  const { width, isDesktop } = useLayout();
  const reduced = useReducedMotion();
  // Desktop windows too narrow for a phone beside the copy show the photos only.
  const slides = useMemo(() => (isDesktop && width < 1100 ? SLIDES.filter((s) => s.kind === 'photo') : SLIDES), [isDesktop, width]);
  const size = isDesktop ? 1920 : 1280;
  const [{ active, prev }, setPair] = useState({ active: 0, prev: -1 });
  const n = slides.length;
  const current = active % n;

  // Warm the cache so every photo is ready before its turn.
  useEffect(() => {
    void Image.prefetch(slides.flatMap((s) => (s.kind === 'photo' ? [photoUri(s.path, size)] : [])));
  }, [slides, size]);

  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => setPair((p) => ({ active: (p.active + 1) % n, prev: p.active % n })), HOLD_MS);
    return () => clearInterval(id);
  }, [reduced, n]);

  const go = (i: number) => setPair((p) => (i === p.active ? p : { active: i, prev: p.active }));
  const slide = slides[current];
  const next = (current + 1) % n;

  const layers = slides.map((s, i) =>
    // The current slide, the one fading out, and the next one (mounted early so it's loaded).
    i === current || i === prev || i === next ? <Layer key={i} slide={s} size={size} visible={i === current} phone={isDesktop ? 'side' : 'center'} /> : null,
  );

  const footer = (
    <View style={[styles.footer, isDesktop ? { right: 24, top: 14 } : { left: 16, right: 16, bottom: 10 }]}>
      <View style={styles.dots}>
        {slides.map((s, i) => (
          <Tap key={i} onPress={() => go(i)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Show: ${s.label}`}>
            <View style={[styles.dot, i === current && styles.dotOn]} />
          </Tap>
        ))}
      </View>
      <Tap disabled={slide.kind !== 'photo'} onPress={() => slide.kind === 'photo' && Linking.openURL(slide.href)} accessibilityRole={slide.kind === 'photo' ? 'link' : undefined} style={{ flexShrink: 1 }}>
        <Text variant="small" numberOfLines={1} style={styles.credit}>
          {slide.label}
          {slide.kind === 'photo' ? ` · Photo: ${slide.by}, CC BY-SA 4.0` : ' · Campus Hub'}
        </Text>
      </Tap>
    </View>
  );

  if (!isDesktop) {
    return (
      <View style={{ width: '100%', aspectRatio: 4 / 3 }}>
        <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} pointerEvents="none">
          {layers}
          <LinearGradient colors={['rgba(11,20,48,0)', 'rgba(11,20,48,0.75)']} start={{ x: 0, y: 0.55 }} end={{ x: 0, y: 1 }} style={StyleSheet.absoluteFill} />
        </View>
        {footer}
      </View>
    );
  }

  return (
    <>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {layers}
        {/* Dark behind the copy on the left, clear on the right where the photo and the phone show. */}
        <LinearGradient colors={['rgba(11,20,48,0.9)', 'rgba(25,47,89,0.5)', 'rgba(42,31,94,0.08)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.3 }} style={StyleSheet.absoluteFill} />
      </View>
      {footer}
    </>
  );
}

function Layer({ slide, size, visible, phone }: { slide: Slide; size: 1280 | 1920; visible: boolean; phone: 'side' | 'center' }) {
  const opacity = useSharedValue(0);
  useEffect(() => {
    opacity.set(withTiming(visible ? 1 : 0, { duration: FADE_MS, easing: Easing.inOut(Easing.cubic) }));
  }, [visible, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      {slide.kind === 'photo' ? (
        <Image source={{ uri: photoUri(slide.path, size) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} cachePolicy="memory-disk" />
      ) : (
        <LinearGradient colors={['#0B1430', '#192F59', '#2A1F5E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, phone === 'side' ? styles.sideStage : styles.centerStage]}>
          <View style={[styles.phone, phone === 'side' ? { height: '84%' } : { height: '88%' }]}>
            <Image source={slide.shot} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" transition={0} />
          </View>
        </LinearGradient>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  footer: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 12, zIndex: 2 },
  dots: { flexDirection: 'row', gap: 5, flexShrink: 0 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.4)' },
  dotOn: { width: 18, backgroundColor: '#E8B923' },
  credit: { color: 'rgba(255,255,255,0.75)', fontSize: 11 },
  sideStage: { alignItems: 'flex-end', justifyContent: 'center', paddingRight: '9%' },
  centerStage: { alignItems: 'center', justifyContent: 'center' },
  phone: {
    aspectRatio: 390 / 844,
    borderRadius: 28,
    borderWidth: 6,
    borderColor: '#0A0E1A',
    overflow: 'hidden',
    backgroundColor: '#fff',
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 16 },
  },
});
