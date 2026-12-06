import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { ChoiceCard, OnboardingFrame } from '@/components/onboarding/frame';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { Photo } from '@/components/ui/photo';
import { Stripes } from '@/components/ui/stripes';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { campus } from '@/data/campus';
import { photos } from '@/data/photos';
import { auth } from '@/lib/backend';
import { fromPicker, media, toRef, uploadError, uploadLabel, useUpload } from '@/lib/media';
import { useOnboarding } from '@/store/onboarding';
import { fonts, inkGlow, palette, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const DOMAIN = campus.studentEmailDomain;
const validLocalPart = (v: string) => /^[a-z0-9][a-z0-9._-]{2,}$/i.test(v);
// Schools format matric numbers differently: RSU/2023/CSC/0142, 2023/CSC/142 or plain 190404012.
const validMatric = (v: string) => /^([A-Z0-9]+\/){2,}[A-Z0-9]+$/.test(v) || /^\d{8,12}$/.test(v);

/** idle → sending → (email) sent → confirming; the matric path goes straight from sending to the next step. */
type Stage = 'idle' | 'sending' | 'sent' | 'confirming';

export default function SchoolStep() {
  const t = useTheme();
  const { method, email, matric, idCaptured, idCardPath, set } = useOnboarding();
  const [stage, setStage] = useState<Stage>('idle');
  // Live: the card photo taken on this device (shown while and after it uploads).
  const [idPhoto, setIdPhoto] = useState<string>();
  const { upload, progress } = useUpload();
  /** The link couldn't be sent (live mode): address taken, too many tries, offline. */
  const [problem, setProblem] = useState<string>();
  const inbox = method === 'email' && (stage === 'sent' || stage === 'confirming');
  const address = `${email}@${DOMAIN}`;

  const ready = method === 'email' ? validLocalPart(email) : validMatric(matric) && idCaptured;

  /** Live: photograph the card (or pick it, on the web) and upload it to your own private folder. */
  const captureCard = async () => {
    if (!media.live) {
      set({ idCaptured: true });
      return;
    }
    const camera = Platform.OS !== 'web' && (await ImagePicker.requestCameraPermissionsAsync()).granted;
    const res = camera ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    const asset = res.canceled ? undefined : res.assets[0];
    if (!asset) return;
    setIdPhoto(asset.uri);
    try {
      const up = await upload('id-card', fromPicker(asset), { as: 'student' });
      set({ idCaptured: true, idCardPath: up.path });
    } catch (e) {
      setIdPhoto(undefined);
      toast(uploadError(e), '⚠️');
    }
  };

  const retake = () => {
    // Live: the replaced photo is removed (allowed until the claim is under review).
    if (media.live && idCardPath) void media.remove(toRef('id-cards', idCardPath), 'student');
    setIdPhoto(undefined);
    set({ idCaptured: false, idCardPath: undefined });
  };

  const next = () => {
    router.push('/onboarding/profile');
    setStage('idle');
  };

  // Live: asks the server whether the one-time link was tapped. Mock: always yes, after a moment.
  const confirmEmail = async () => {
    setStage('confirming');
    const result = await auth.checkSchoolEmail(address, { mockDelayMs: 700 });
    if (!result.ok || !result.confirmed) {
      setStage('sent');
      toast(result.ok ? 'Not confirmed yet. Open the link in your school inbox, then tap again' : result.message, '📭');
      return;
    }
    set({ verified: true });
    toast('Student email confirmed', '✅');
    next();
  };

  const resend = async () => {
    const result = await auth.resendSchoolEmailLink(address);
    toast(result.ok ? `New link sent to ${address}` : result.message, result.ok ? '📨' : '⚠️');
  };

  const submit = async () => {
    if (!ready || stage !== 'idle') return;
    setProblem(undefined);
    setStage('sending');
    if (method === 'email') {
      const result = await auth.sendSchoolEmailLink(address, { mockDelayMs: 800 });
      if (!result.ok) {
        setStage('idle');
        setProblem(result.message);
        return;
      }
      setStage('sent');
    } else {
      setTimeout(() => {
        set({ verified: false });
        toast('ID sent for review — you’ll get your ✅ within 24 hours', '🪪');
        next();
      }, 900);
    }
  };

  const footer = inbox ? (
    <>
      <Button title="I’ve tapped the link" variant="brand" size="lg" full loading={stage === 'confirming'} onPress={confirmEmail} />
      <Button title="Resend link" variant="ghost" full onPress={resend} />
    </>
  ) : (
    <Button
      title={method === 'email' ? 'Send verification link' : 'Submit for review'}
      variant="brand"
      size="lg"
      full
      iconRight="arrow-forward"
      disabled={!ready}
      loading={stage === 'sending'}
      onPress={submit}
    />
  );

  return (
    <OnboardingFrame step={3} title="Confirm you’re a student" subtitle="Campus spaces are for verified students only — it keeps scammers and outsiders out." footer={footer}>
      <View style={[styles.campus, { backgroundColor: t.surface, borderColor: t.border }]}>
        <Photo id={photos.campusAerial} requestWidth={112} requestHeight={112} width={56} height={56} radius={16} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="bodyStrong">{campus.name}</Text>
          <Text variant="small" color="textMuted">
            {campus.short} · 4.8k students already here
          </Text>
        </View>
        <Badge label="Live" tone="success" icon="radio-button-on" />
      </View>
      <Text variant="small" color="textMuted" style={{ marginTop: -6 }}>
        Not your school?{' '}
        <Text variant="smallStrong" color="primary" onPress={() => toast('We’ll text you when Campus Hub reaches your school', '🎓')}>
          Join the waitlist
        </Text>
      </Text>

      <View style={{ gap: 10 }}>
        <ChoiceCard
          icon="mail-outline"
          title="School email"
          detail="Instant — we send a link to your student address"
          selected={method === 'email'}
          onPress={() => {
            set({ method: 'email' });
            setStage('idle');
          }}
        />
        <ChoiceCard
          icon="id-card-outline"
          title="Matric number + ID card"
          detail="No school email? Our team checks it, usually within 24 hours"
          selected={method === 'matric'}
          onPress={() => {
            set({ method: 'matric' });
            setStage('idle');
          }}
        />
      </View>

      {method === 'email' ? (
        !inbox ? (
          <Field
            label="Student email"
            value={email}
            onChangeText={(v) => {
              set({ email: v.split('@')[0].trim() });
              setProblem(undefined);
            }}
            placeholder="tobi.adeyemi"
            error={problem}
            autoFocus
            onSubmitEditing={submit}
            suffix={
              <Text variant="smallStrong" color="textMuted">
                @{DOMAIN}
              </Text>
            }
          />
        ) : (
          <Animated.View entering={FadeIn.duration(250)} style={[styles.inbox, { backgroundColor: t.primarySoft }]}>
            <View style={[styles.inboxIcon, { backgroundColor: t.primary }]}>
              <Icon name="mail-unread" size={22} tint="#fff" />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text variant="bodyStrong">Check your school inbox</Text>
              <Text variant="small" color="textMuted">
                We sent a link to{' '}
                <Text variant="smallStrong" color="text">
                  {email}@{DOMAIN}
                </Text>
                . Open it on this phone and you’re verified.
              </Text>
              <View style={styles.waiting}>
                <ActivityIndicator size="small" color={t.primary} />
                <Text variant="small" color="primary">
                  Waiting for you to tap the link…
                </Text>
              </View>
            </View>
          </Animated.View>
        )
      ) : (
        <View style={{ gap: 14 }}>
          <Field label="Matric number" value={matric} onChangeText={(v) => set({ matric: v.toUpperCase().replace(/\s/g, '') })} placeholder={`${campus.short}/2023/CSC/0142`} autoFocus />
          <View style={{ gap: 6 }}>
            <Text variant="smallStrong">Student ID card</Text>
            {media.live && idPhoto ? (
              <CardPhoto uri={idPhoto} progress={progress} onRetake={retake} />
            ) : idCaptured ? (
              <IdPreview onRetake={retake} />
            ) : (
              <CaptureTile onPress={captureCard} />
            )}
          </View>
        </View>
      )}

      <View style={[styles.note, { backgroundColor: t.trustSoft }]}>
        <Icon name="shield-checkmark" size={16} color="trust" />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          Only your department and level appear on your profile. Your matric number and ID card are never shown to other students.
        </Text>
      </View>
    </OnboardingFrame>
  );
}

function CaptureTile({ onPress }: { onPress: () => void }) {
  const t = useTheme();
  return (
    <Tap scaleTo={0.98} onPress={onPress} style={[styles.capture, { borderColor: t.border, backgroundColor: t.surface }]}>
      <View style={[styles.captureIcon, { backgroundColor: t.primarySoft }]}>
        <Icon name="camera" size={22} color="primary" />
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">Take a photo of the front</Text>
        <Text variant="small" color="textMuted">
          Flat surface, good light, all four corners in view
        </Text>
      </View>
    </Tap>
  );
}

/** Live: the photo of the card that was taken, while it uploads and once it's sent. */
function CardPhoto({ uri, progress, onRetake }: { uri: string; progress: number | null; onRetake: () => void }) {
  return (
    <Animated.View entering={FadeIn.duration(220)}>
      <Photo id={uri} requestWidth={640} requestHeight={404} width="100%" aspectRatio={1.586} radius={radius.xl} fallbackGradient="night">
        <View style={styles.cardShade}>
          <View style={styles.idFoot}>
            <View style={styles.inline}>
              {progress === null ? <Icon name="checkmark-circle" size={14} tint={palette.volt} /> : <ActivityIndicator size="small" color="#fff" />}
              <Text variant="small" style={{ color: '#fff' }}>
                {progress === null ? 'Sent securely for the ICTC to check' : uploadLabel(progress, '')}
              </Text>
            </View>
            {progress === null && (
              <Tap onPress={onRetake} style={styles.retake}>
                <Text variant="smallStrong" style={{ color: '#fff' }}>
                  Retake
                </Text>
              </Tap>
            )}
          </View>
        </View>
      </Photo>
    </Animated.View>
  );
}

/** What the captured card looks like (a mock — the prototype has no camera). */
function IdPreview({ onRetake }: { onRetake: () => void }) {
  const { firstName, lastName, matric, department } = useOnboarding();
  return (
    <Animated.View entering={FadeIn.duration(250)}>
      <LinearGradient colors={inkGlow} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.idCard}>
        <Stripes color="rgba(255,255,255,0.05)" />
        <View style={[styles.idBand, { backgroundColor: palette.ember }]} />
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <Photo id={photos.tobi} requestWidth={120} requestHeight={144} faces width={64} height={78} radius={10} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1, color: 'rgba(255,255,255,0.65)' }}>{campus.name.toUpperCase()}</Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 18, color: '#fff' }}>
              {firstName} {lastName}
            </Text>
            <Text variant="small" style={{ color: 'rgba(255,255,255,0.8)' }}>
              {department}
            </Text>
            <Text style={{ fontFamily: fonts.bold, fontSize: 12, color: palette.volt, marginTop: 2 }}>{matric || `${campus.short}/2023/CSC/0142`}</Text>
          </View>
        </View>
        <View style={styles.idFoot}>
          <View style={styles.inline}>
            <Icon name="checkmark-circle" size={14} tint={palette.volt} />
            <Text variant="small" style={{ color: '#fff' }}>
              Photo is sharp and readable
            </Text>
          </View>
          <Tap onPress={onRetake} style={styles.retake}>
            <Text variant="smallStrong" style={{ color: '#fff' }}>
              Retake
            </Text>
          </Tap>
        </View>
      </LinearGradient>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  campus: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.xl, borderWidth: 1 },
  inbox: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: radius.xl },
  inboxIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  capture: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: radius.xl, borderWidth: 1.5, borderStyle: 'dashed' },
  captureIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  idCard: { borderRadius: radius.xl, padding: 16, paddingTop: 22, gap: 14, overflow: 'hidden' },
  idBand: { position: 'absolute', top: 0, left: 0, right: 0, height: 6 },
  idFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardShade: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end', padding: 12, backgroundColor: 'rgba(0,0,0,0.28)' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  retake: { paddingHorizontal: 12, height: 30, borderRadius: radius.pill, backgroundColor: 'rgba(255,255,255,0.14)', justifyContent: 'center' },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: radius.lg, alignItems: 'flex-start' },
});
