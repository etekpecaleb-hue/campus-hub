import * as DocumentPicker from 'expo-document-picker';
import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CampusBanner } from '@/components/campus-banner';
import { OrganiserEvents } from '@/components/organise/organiser-events';
import { ReviewList } from '@/components/library/review-list';
import { UploadSheet } from '@/components/library/upload-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon } from '@/components/ui/icon';
import { CircleButton } from '@/components/ui/layout';
import { Octagon } from '@/components/ui/octagon';
import { Photo } from '@/components/ui/photo';
import { Sheet } from '@/components/ui/sheet';
import { Tap } from '@/components/ui/tap';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { Grid } from '@/components/web/grid';
import { Page, PageHeader } from '@/components/web/page';
import { officeSpots, spotById } from '@/data/campus';
import { firstName, people } from '@/data/chat';
import { myCourses, staffMe, staffName, type Course } from '@/data/staff';
import { prepLabel } from '@/data/vendors';
import { useVendor, useVendors } from '@/hooks/use-catalogue';
import { useLayout } from '@/hooks/use-layout';
import { useOpenNow } from '@/hooks/use-live-vendor';
import { useNow } from '@/hooks/use-now';
import { isLive } from '@/lib/backend';
import { isLive } from '@/lib/backend/config';
import { zonedDate } from '@/lib/clock';
import { fromDocument, type LocalFile } from '@/lib/media';
import { useChats } from '@/store/chats';
import { useLibrary } from '@/store/library';
import { useNotifications } from '@/store/notifications';
import { useActiveOrder } from '@/store/orders';
import { useSession } from '@/store/session';
import { useStaff } from '@/store/staff';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const QUICK: { emoji: string; label: string; detail: string; href: Href }[] = [
  { emoji: '🍛', label: 'Lunch', detail: 'Campus kitchens', href: { pathname: '/market', params: { category: 'food' } } },
  { emoji: '☕', label: 'Coffee & drinks', detail: 'Hot or cold', href: { pathname: '/market', params: { category: 'drinks' } } },
  { emoji: '🖨️', label: 'Printing', detail: 'Handouts, course packs', href: { pathname: '/vendor/[id]', params: { id: 'printpro' } } },
  { emoji: '🛒', label: 'Office supplies', detail: 'Water, tissue, snacks', href: { pathname: '/market', params: { category: 'groceries' } } },
];

const HOURS = ['Mondays, 10 am–12 pm', 'Thursdays, 2–4 pm', 'Fridays, 12–2 pm'];

const TEMPLATES = ['Today’s class is cancelled', 'The venue has changed', 'The assignment deadline is extended', 'Test results are out'];

/**
 * The staff portal's home: lecturers and staff order to their office like students order to their
 * hostel (same Market, checkout and tracking), and lecturers reach their classes — announcements,
 * course material, office hours and checking the notes students upload.
 */
export function StaffHome() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { isDesktop } = useLayout();
  const now = useNow(60_000);
  const hour = zonedDate(now).getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const [posting, setPosting] = useState<Course | null>(null);

  const ordering = <OrderPanel />;
  const teaching = staffMe.teaches ? <TeachingPanel onPost={setPosting} /> : null;
  // Live mode: events this member of staff runs for their department (lib/tickets).
  const organising = isLive ? <OrganiserEvents portal="staff" host="staff" title="Events you run" /> : null;
  const sheet = posting && <PostSheet course={posting} onClose={() => setPosting(null)} />;

  if (isDesktop) {
    return (
      <Page>
        <PageHeader
          eyebrow="Staff portal"
          title={`${hello}, ${staffMe.title} ${staffMe.lastName}`}
          subtitle={`${staffMe.position} · ${staffMe.department}, ${staffMe.faculty}`}
          right={<Badge label="Verified staff" tone="trust" icon="shield-checkmark" />}
        />
        <View style={styles.cols}>
          <View style={{ flex: 3, gap: 22 }}>{ordering}</View>
          <View style={{ flex: 2, gap: 22 }}>
            {teaching}
            {organising}
            <AccountPanel />
          </View>
        </View>
        {sheet}
      </Page>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.background }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: insets.top + 10, paddingBottom: insets.bottom + 40, gap: 20 }}>
        <View style={styles.hero}>
          {router.canGoBack() && <CircleButton icon="chevron-back" label="Back" onPress={() => router.back()} />}
          <Octagon initials={staffMe.initials} size={54} />
          <View style={{ flex: 1 }}>
            <Text variant="caption" color="textMuted">
              Staff portal
            </Text>
            <Text variant="h3" numberOfLines={1}>
              {hello}, {staffMe.title} {staffMe.lastName}
            </Text>
            <Text variant="small" color="textMuted" numberOfLines={1}>
              {staffMe.position} · {staffMe.department}
            </Text>
          </View>
        </View>
        {ordering}
        {teaching}
        {organising}
        <AccountPanel />
      </ScrollView>
      {sheet}
    </View>
  );
}

function Section({ title, action, children }: { title: string; action?: { label: string; onPress: () => void }; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.inline}>
        <Text variant="h3" style={{ flex: 1 }}>
          {title}
        </Text>
        {action && (
          <Tap onPress={action.onPress} hitSlop={8} accessibilityRole="button">
            <Text variant="smallStrong" color="primary">
              {action.label} →
            </Text>
          </Tap>
        )}
      </View>
      {children}
    </View>
  );
}

/** Where deliveries go, what's open, quick ways in, and trays for meetings. */
function OrderPanel() {
  const t = useTheme();
  const office = useStaff((s) => s.officeSpotId);
  const setOffice = useStaff((s) => s.setOffice);
  const statusOf = useOpenNow();
  const active = useActiveOrder();
  const activeVendor = useVendor(active?.vendorId);
  const vendors = useVendors();
  const spot = spotById(office);
  const open = vendors.filter((v) => (v.category === 'food' || v.category === 'drinks') && statusOf(v).open).slice(0, 4);

  return (
    <>
      <CampusBanner />
      <Card style={{ gap: 12 }}>
        <View style={styles.inline}>
          <View style={[styles.badgeIcon, { backgroundColor: t.primarySoft }]}>
            <Icon name="location" size={18} color="primary" />
          </View>
          <View style={{ flex: 1 }}>
            <Text variant="title">Deliveries come to {spot?.id === 'office-cs' ? 'your office' : spot?.label}</Text>
            <Text variant="small" color="textMuted">
              {spot?.detail} · sealed bag, Trusted runners for food
            </Text>
          </View>
        </View>
        <View style={styles.wrap}>
          {officeSpots.map((s) => (
            <Chip
              key={s.id}
              label={s.label}
              icon="location-outline"
              selected={office === s.id}
              onPress={() => {
                setOffice(s.id);
                toast(`Deliveries now go to ${s.detail}`, '📍');
              }}
            />
          ))}
        </View>
      </Card>

      {active && (
        <Tap onPress={() => router.push({ pathname: '/order/[id]', params: { id: active.id } })} accessibilityRole="button" style={[styles.live, { backgroundColor: t.successSoft }]}>
          <Icon name="bicycle" size={20} color="success" />
          <Text variant="bodyStrong" style={{ flex: 1 }}>
            Order {active.id} from {activeVendor?.name} — track it
          </Text>
          <Icon name="chevron-forward" size={18} color="success" />
        </Tap>
      )}

      <Section title="Order to your office">
        <Grid minItemWidth={150} gap={12}>
          {QUICK.map((q) => (
            <Tap key={q.label} hoverLift scaleTo={0.98} onPress={() => router.push(q.href)} accessibilityRole="button" style={[styles.quick, { backgroundColor: t.surface, borderColor: t.border }]}>
              <Text style={{ fontSize: 26 }}>{q.emoji}</Text>
              <Text variant="bodyStrong">{q.label}</Text>
              <Text variant="small" color="textMuted">
                {q.detail}
              </Text>
            </Tap>
          ))}
        </Grid>
      </Section>

      <Section title="Open now" action={{ label: 'All stores', onPress: () => router.push({ pathname: '/market', params: { tab: 'stores' } }) }}>
        {open.length ? (
          <Grid minItemWidth={220} gap={12}>
            {open.map((v) => (
              <Tap
                key={v.id}
                hoverLift
                scaleTo={0.98}
                onPress={() => router.push({ pathname: '/vendor/[id]', params: { id: v.id } })}
                accessibilityRole="button"
                accessibilityLabel={v.name}
                style={[styles.vendor, { backgroundColor: t.surface, borderColor: t.border }]}>
                <Photo id={v.cover} requestWidth={440} requestHeight={220} height={104} fallbackEmoji={v.emoji} />
                <View style={{ padding: 12, gap: 2 }}>
                  <Text variant="bodyStrong" numberOfLines={1}>
                    {v.name}
                  </Text>
                  <Text variant="small" color="textMuted" numberOfLines={1}>
                    {prepLabel(v)} · ★ {v.rating.toFixed(1)} · {v.location}
                  </Text>
                </View>
              </Tap>
            ))}
          </Grid>
        ) : (
          <Text color="textMuted">The kitchens are closed right now — you can still pre-order for when they open.</Text>
        )}
      </Section>

      <Card style={styles.meeting}>
        <Text style={{ fontSize: 30 }}>🍱</Text>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="title">Meeting or departmental event?</Text>
          <Text variant="small" color="textMuted">
            Order trays for the whole room. Each store is its own sealed bag, brought to {spot?.id === 'office-cs' ? 'your office' : spot?.label}.
          </Text>
        </View>
        <Button title="See trays" size="sm" variant="secondary" onPress={() => router.push({ pathname: '/vendor/[id]', params: { id: 'iya-basira' } })} />
      </Card>
    </>
  );
}

/** For lecturers: the classes you teach, office hours, and notes students sent for checking. */
function TeachingPanel({ onPost }: { onPost: (course: Course) => void }) {
  const t = useTheme();
  const bookings = useStaff((s) => s.bookings);
  const answer = useStaff((s) => s.answer);
  const reviews = useStaff((s) => s.reviews);
  const review = useStaff((s) => s.review);
  const hours = useStaff((s) => s.hours);
  const setHours = useStaff((s) => s.setHours);
  const addUpload = useLibrary((s) => s.addUpload);
  // Live: the picked file goes through the upload sheet to the E-Library (staff uploads go live at once).
  const [sharing, setSharing] = useState<{ file: { name: string; sizeMB?: number }; local: LocalFile; course: string } | null>(null);

  const share = async (course: Course) => {
    const res = await DocumentPicker.getDocumentAsync({
      type: [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ],
      copyToCacheDirectory: true,
    });
    const asset = res.canceled ? undefined : res.assets[0];
    if (!asset) return;
    if (isLive) {
      setSharing({ file: { name: asset.name, sizeMB: asset.size ? asset.size / 1_048_576 : undefined }, local: fromDocument(asset), course: course.code });
      return;
    }
    // A lecturer's own material needs no checking: it goes live at once.
    addUpload({ title: asset.name.replace(/\.[a-z0-9]+$/i, ''), course: course.code, type: 'Lecture notes', source: 'file', sizeMB: asset.size ? asset.size / 1_048_576 : undefined }, 'live');
    toast(`Shared with ${course.code} in the E-Library`, '📚');
  };

  return (
    <>
      <Section title="Your courses">
        {myCourses.map((c) => (
          <Card key={c.code} style={{ gap: 10 }}>
            <View>
              <Text variant="title">
                {c.code} · {c.title}
              </Text>
              <Text variant="small" color="textMuted">
                {c.students.toLocaleString()} students · next: {c.next}
              </Text>
            </View>
            <View style={styles.wrap}>
              <Button title="Post to class" icon="megaphone-outline" size="sm" variant="brand" onPress={() => onPost(c)} />
              <Button title="Share material" icon="document-attach-outline" size="sm" variant="secondary" onPress={() => share(c)} />
            </View>
          </Card>
        ))}
      </Section>

      <Section title="Office hours">
        <Card style={{ gap: 12 }}>
          <View style={styles.inline}>
            <Icon name="time-outline" size={18} color="primary" />
            <Text variant="bodyStrong" style={{ flex: 1 }}>
              {hours}
            </Text>
          </View>
          <View style={styles.wrap}>
            {HOURS.map((h) => (
              <Chip
                key={h}
                label={h}
                selected={hours === h}
                onPress={() => {
                  setHours(h);
                  toast('Office hours updated — students see them when they ask for a slot', '🗓️');
                }}
              />
            ))}
          </View>
          {bookings.map((b) => {
            const person = people[b.personId];
            return (
              <View key={b.id} style={[styles.request, { borderTopColor: t.border }]}>
                <Octagon photo={person?.avatar} initials={person?.initials ?? '?'} size={38} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text variant="bodyStrong">
                    {person?.name ?? 'A student'} · {b.when}
                  </Text>
                  <Text variant="small" color="textMuted">
                    {b.reason}
                  </Text>
                  {b.status === 'new' ? (
                    <View style={[styles.wrap, { marginTop: 6 }]}>
                      <Button
                        title="Accept"
                        size="sm"
                        variant="brand"
                        onPress={() => {
                          answer(b.id, 'accepted');
                          toast(`${firstName(b.personId)} gets a confirmation for ${b.when}`, '✅');
                        }}
                      />
                      <Button
                        title="Decline"
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          answer(b.id, 'declined');
                          toast(`${firstName(b.personId)} is asked to pick another slot`, '🗓️');
                        }}
                      />
                    </View>
                  ) : (
                    <Badge label={b.status === 'accepted' ? 'Accepted' : 'Declined'} tone={b.status === 'accepted' ? 'success' : 'neutral'} style={{ alignSelf: 'flex-start', marginTop: 6 }} />
                  )}
                </View>
              </View>
            );
          })}
        </Card>
      </Section>

      <Section title="Notes to check">
        <Card style={{ gap: 12 }}>
          <Text variant="small" color="textMuted">
            {isLive
              ? 'Students upload notes for your courses. Approved notes go live in the E-Library; files students report show here too.'
              : 'Students upload notes for your courses. Approved notes go live in the E-Library, and the student earns credit when classmates download them.'}
          </Text>
          {isLive && <ReviewList />}
          {!isLive && reviews.map((r) => {
            const person = people[r.personId];
            return (
              <View key={r.id} style={[styles.request, { borderTopColor: t.border }]}>
                <View style={[styles.badgeIcon, { backgroundColor: t.primarySoft }]}>
                  <Icon name="document-text" size={18} color="primary" />
                </View>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text variant="bodyStrong">{r.title}</Text>
                  <Text variant="small" color="textMuted">
                    {person?.name ?? 'A student'} · {r.pages} pages
                  </Text>
                  {r.status === 'review' ? (
                    <View style={[styles.wrap, { marginTop: 6 }]}>
                      <Button
                        title="Approve"
                        icon="checkmark"
                        size="sm"
                        variant="brand"
                        onPress={() => {
                          review(r.id, true);
                          toast(`Live in the E-Library — ${firstName(r.personId)} earns credit on downloads`, '📚');
                        }}
                      />
                      <Button
                        title="Decline"
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          review(r.id, false);
                          toast(`${firstName(r.personId)} is told it needs another look`, '📝');
                        }}
                      />
                    </View>
                  ) : (
                    <Badge label={r.status === 'live' ? 'Live in the E-Library' : 'Sent back'} tone={r.status === 'live' ? 'success' : 'neutral'} style={{ alignSelf: 'flex-start', marginTop: 6 }} />
                  )}
                </View>
              </View>
            );
          })}
        </Card>
      </Section>
      {sharing && <UploadSheet file={sharing.file} local={sharing.local} initialCourse={sharing.course} as="staff" onClose={() => setSharing(null)} />}
    </>
  );
}

/** Who you are here, how you pay, and the way out (or back to your student account). */
function AccountPanel() {
  const studentToo = useSession((s) => s.student);
  const shopAs = useSession((s) => s.shopAs);
  const signOut = useSession((s) => s.signOut);
  return (
    <Card style={{ gap: 12 }}>
      <View style={styles.inline}>
        <Octagon initials={staffMe.initials} size={44} />
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">{staffName}</Text>
          <Text variant="small" color="textMuted">
            Staff ID {staffMe.staffId} · verified
          </Text>
        </View>
      </View>
      <Text variant="small" color="textMuted">
        You pay for orders like anyone else — the standard fees, no staff subscription. Students and runners never see your phone number.
      </Text>
      {studentToo && (
        <Button
          title="Switch to your student account"
          icon="swap-horizontal"
          size="sm"
          variant="secondary"
          onPress={() => {
            shopAs('student');
            router.replace('/');
          }}
        />
      )}
      <Button
        title="Log out of the staff portal"
        icon="log-out-outline"
        size="sm"
        variant="ghost"
        onPress={() => {
          signOut('staff');
          router.replace(Platform.OS === 'web' ? '/welcome' : '/me');
        }}
      />
    </Card>
  );
}

/** An announcement to a class group, posted with your name and the official mark. */
function PostSheet({ course, onClose }: { course: Course; onClose: () => void }) {
  const postAs = useChats((s) => s.postAs);
  const notify = useNotifications((s) => s.push);
  const [text, setText] = useState('');
  const send = () => {
    const value = text.trim();
    if (!value) return;
    postAs(course.chatId, staffMe.id, value);
    // What your students see on their side.
    notify({ kind: 'campus', icon: 'megaphone', actor: staffMe.id, title: `${staffName} posted in ${course.code}`, body: value, href: { pathname: '/chat/[id]', params: { id: course.chatId } } });
    toast(`Posted to ${course.code} — ${course.students.toLocaleString()} students notified`, '📣');
    onClose();
  };
  return (
    <Sheet
      title={`Post to ${course.code}`}
      onClose={onClose}
      footer={<Button title="Post to the class" icon="megaphone" variant="brand" full disabled={!text.trim()} onPress={send} />}>
      <Text variant="small" color="textMuted">
        Goes to the {course.code} class group with your name and the official mark, and every student gets a notification.
      </Text>
      <Field label="Message" value={text} onChangeText={setText} placeholder="e.g. Tomorrow’s lecture moves to LT 1, same time." multiline maxLength={600} />
      <View style={styles.wrap}>
        {TEMPLATES.map((tpl) => (
          <Chip key={tpl} label={tpl} onPress={() => setText(tpl)} />
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badgeIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.lg },
  quick: { gap: 4, padding: 14, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth },
  vendor: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  meeting: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  request: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
});
