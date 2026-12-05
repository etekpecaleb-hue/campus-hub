import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BizPage, Panel } from '@/components/business/ui';
import { BANNER_LOOK } from '@/components/campus-banner';
import { CampusTag, ConfirmSheet, fmt, HqBand, useInScope } from '@/components/hq/ui';
import { Cols, Status, Table } from '@/components/office/ictc/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { Field } from '@/components/ui/field';
import { Icon, type IconName } from '@/components/ui/icon';
import { SheetSection } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { toast } from '@/components/ui/toast';
import { SENDERS } from '@/data/announcements';
import { emptyMetrics, metrics, otherCampusNotices } from '@/data/hq';
import { useNow } from '@/hooks/use-now';
import { audienceLabel, estimateReach } from '@/lib/announcements';
import { timeAgo } from '@/lib/format';
import { useAnnouncements } from '@/store/announcements';
import { useHq } from '@/store/hq';
import { usePlatform, type Banner, type BannerAudience, type BannerTone } from '@/store/platform';
import { chapter } from '@/theme/chapter';
import { radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

const TONES: { key: BannerTone; label: string; icon: IconName }[] = [
  { key: 'info', label: 'Info', icon: 'information-circle-outline' },
  { key: 'warning', label: 'Warning', icon: 'warning-outline' },
  { key: 'critical', label: 'Critical', icon: 'alert-circle-outline' },
];
const AUDIENCES: { key: BannerAudience; label: string }[] = [
  { key: 'everyone', label: 'Everyone' },
  { key: 'students', label: 'Students' },
  { key: 'staff', label: 'Staff' },
  { key: 'vendors', label: 'Vendors' },
  { key: 'runners', label: 'Runners' },
];

/** A notice row the way it shows in the apps. */
function BannerPreview({ title, body, tone }: { title: string; body: string; tone: BannerTone }) {
  const t = useTheme();
  const look = BANNER_LOOK[tone];
  return (
    <View style={[styles.preview, { backgroundColor: t[look.bg] }]}>
      <Icon name={look.icon} size={18} color={look.fg} />
      <Text variant="small" style={{ flex: 1 }}>
        <Text variant="smallStrong" color={look.fg}>
          {title || 'Your headline'}.{' '}
        </Text>
        {body || 'One or two sentences students will see at the top of their home screen.'}
      </Text>
    </View>
  );
}

export function Messaging() {
  const now = useNow(60_000);
  const chapters = useHq((s) => s.chapters);
  const banners = usePlatform((s) => s.banners);
  const postBanner = useHq((s) => s.postBanner);
  const endBanner = useHq((s) => s.endBanner);
  const inScope = useInScope();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tone, setTone] = useState<BannerTone>('info');
  const [audience, setAudience] = useState<BannerAudience>('students');
  const [campuses, setCampuses] = useState<'all' | string[]>('all');
  const [confirming, setConfirming] = useState(false);

  const picked = campuses === 'all' ? chapters.filter((c) => c.status === 'live' || c.status === 'pilot').map((c) => c.id) : campuses;
  const reach = picked.reduce((n, id) => n + (metrics[id] ?? emptyMetrics).students, 0);
  const ready = title.trim().length >= 4 && body.trim().length >= 10 && (campuses === 'all' || campuses.length > 0);
  const toggleCampus = (id: string) => setCampuses((c) => (c === 'all' ? [id] : c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const live = banners.filter((b) => !b.endedAt && (b.campuses === 'all' || b.campuses.some((c) => inScope(c))));
  const ended = banners.filter((b) => b.endedAt).slice(0, 4);

  return (
    <BizPage>
      <HqBand eyebrow="Messaging" title="Banners, and every campus’s announcements" subtitle="Banners come from Campus Hub itself: outages, safety, new features. They show at the top of the apps on the campuses you pick. Each school’s own announcements are overseen below." />

      <Cols ratio={[1, 1]}>
        <Panel title="New banner">
          <Field label="Headline" value={title} onChangeText={setTitle} placeholder="e.g. Card payments may be slow tonight" maxLength={70} />
          <Field label="Message" value={body} onChangeText={setBody} placeholder="Say what’s happening and what people can do." multiline maxLength={220} />
          <SheetSection title="Tone">
            <View style={styles.wrap}>
              {TONES.map((x) => (
                <Chip key={x.key} label={x.label} icon={x.icon} selected={tone === x.key} onPress={() => setTone(x.key)} />
              ))}
            </View>
          </SheetSection>
          <SheetSection title="Campuses">
            <View style={styles.wrap}>
              <Chip label="All running campuses" icon="planet-outline" selected={campuses === 'all'} onPress={() => setCampuses('all')} />
              {chapters.map((c) => (
                <Chip key={c.id} label={c.short} selected={campuses !== 'all' && campuses.includes(c.id)} onPress={() => toggleCampus(c.id)} />
              ))}
            </View>
          </SheetSection>
          <SheetSection title="Who sees it">
            <View style={styles.wrap}>
              {AUDIENCES.map((a) => (
                <Chip key={a.key} label={a.label} selected={audience === a.key} onPress={() => setAudience(a.key)} />
              ))}
            </View>
          </SheetSection>
          <SheetSection title="Preview">
            <BannerPreview title={title.trim()} body={body.trim()} tone={tone} />
          </SheetSection>
          <Button title="Post banner" icon="megaphone-outline" variant="brand" disabled={!ready} onPress={() => setConfirming(true)} />
        </Panel>

        <Panel title="Live banners" action={<Status label={`${live.length} live`} tone={live.length ? 'violet' : 'neutral'} />}>
          {live.length ? live.map((b) => <BannerRow key={b.id} banner={b} now={now} onEnd={() => endBanner(b.id)} />) : <Text color="textMuted">No banners showing. The apps look normal.</Text>}
          {!!ended.length && (
            <View style={{ gap: 8 }}>
              <Text variant="caption" color="textFaint">
                Recently ended
              </Text>
              {ended.map((b) => (
                <BannerRow key={b.id} banner={b} now={now} />
              ))}
            </View>
          )}
        </Panel>
      </Cols>

      <CampusAnnouncements />

      {confirming && (
        <ConfirmSheet
          title="Post this banner?"
          body={`It shows at once on ${campuses === 'all' ? 'every running campus' : picked.map((id) => chapters.find((c) => c.id === id)?.short ?? id).join(', ')}, to ${AUDIENCES.find((a) => a.key === audience)?.label.toLowerCase()}.`}
          consequences={[`About ${fmt(reach)} students on ${picked.length === 1 ? 'that campus' : 'those campuses'}`, 'It stays until someone at HQ ends it']}
          confirmLabel="Post banner"
          danger={false}
          needReason={false}
          onConfirm={() => {
            postBanner({ title: title.trim(), body: body.trim(), tone, audience, campuses });
            toast('Banner posted', '📣');
            setTitle('');
            setBody('');
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </BizPage>
  );
}

function BannerRow({ banner: b, now, onEnd }: { banner: Banner; now: number; onEnd?: () => void }) {
  const t = useTheme();
  return (
    <View style={[styles.bannerRow, { borderColor: t.border, opacity: b.endedAt ? 0.6 : 1 }]}>
      <BannerPreview title={b.title} body={b.body} tone={b.tone} />
      <View style={styles.wrap}>
        {b.campuses === 'all' ? <CampusTag /> : b.campuses.map((c) => <CampusTag key={c} id={c} />)}
        <Badge label={AUDIENCES.find((a) => a.key === b.audience)?.label ?? b.audience} tone="neutral" />
        <Text variant="small" color="textFaint" style={{ flex: 1 }}>
          {b.by} · {timeAgo(b.at, now)}
          {b.endedAt ? ` · ended ${timeAgo(b.endedAt, now)}` : ''}
        </Text>
        {onEnd && (
          <Button
            title="End"
            icon="stop-circle-outline"
            size="sm"
            variant="secondary"
            onPress={() => {
              onEnd();
              toast('Banner ended', '🛑');
            }}
          />
        )}
      </View>
    </View>
  );
}

type Row = { id: string; campus: string; sender: string; title: string; audience: string; reach: number; at: number; urgent?: boolean };

/** Every campus's own announcements, with the power to withdraw one (it leaves students' Notices). */
function CampusAnnouncements() {
  const now = useNow(60_000);
  const items = useAnnouncements((s) => s.items);
  const withdrawn = usePlatform((s) => s.withdrawn);
  const withdraw = useHq((s) => s.withdrawNotice);
  const restore = useHq((s) => s.restoreNotice);
  const inScope = useInScope();
  const [pending, setPending] = useState<Row | null>(null);

  const rows: Row[] = [
    ...items.map((a) => ({ id: a.id, campus: chapter.id, sender: SENDERS[a.from].short, title: a.title, audience: audienceLabel(a.audience), reach: estimateReach(a.audience), at: a.at, urgent: a.urgent })),
    ...otherCampusNotices,
  ]
    .filter((r) => inScope(r.campus))
    .sort((a, b) => b.at - a.at);

  return (
    <Panel title="Campus announcements" action={<Text variant="small" color="textMuted">{rows.length} across campuses</Text>}>
      <Text variant="small" color="textMuted">
        Sent by each school’s ICTC and unions. HQ doesn’t edit them; it can withdraw one that breaks the rules (a scam link, the wrong audience), and the sender is told why.
      </Text>
      <Table
        columns={[{ label: 'Announcement', flex: 3 }, { label: 'Audience', flex: 2 }, { label: 'Reach', width: 70, align: 'right' }, { label: '', width: 120, align: 'right' }]}
        rows={rows.map((r) => {
          const gone = withdrawn[r.id];
          return {
            key: r.id,
            cells: [
              <View key="t" style={{ gap: 3, opacity: gone ? 0.6 : 1 }}>
                <View style={styles.wrap}>
                  {r.urgent && <Icon name="alert-circle" size={14} color="danger" />}
                  <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1, textDecorationLine: gone ? 'line-through' : 'none' }}>
                    {r.title}
                  </Text>
                </View>
                <View style={styles.wrap}>
                  <CampusTag id={r.campus} />
                  <Text variant="small" color="textMuted">
                    {r.sender} · {timeAgo(r.at, now)}
                  </Text>
                </View>
                {gone && (
                  <Text variant="small" color="danger">
                    Withdrawn: {gone.reason}
                  </Text>
                )}
              </View>,
              <Text key="a" variant="small" numberOfLines={2}>
                {r.audience}
              </Text>,
              <Text key="r" variant="smallStrong">
                {fmt(r.reach)}
              </Text>,
              gone ? (
                <Button
                  key="b"
                  title="Restore"
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    restore(r.id, r.title, r.campus);
                    toast('Back in students’ Notices', '↩️');
                  }}
                />
              ) : (
                <Button key="b" title="Withdraw" size="sm" variant="secondary" onPress={() => setPending(r)} />
              ),
            ],
          };
        })}
      />
      {pending && (
        <ConfirmSheet
          title="Withdraw this announcement?"
          body={`“${pending.title}” disappears from students’ Notices at once. ${pending.sender} is told why.`}
          confirmLabel="Withdraw"
          reasonLabel="Reason (the sender sees this)"
          reasonPlaceholder="e.g. The link goes to a phishing page"
          onConfirm={(reason) => {
            withdraw(pending.id, pending.title, pending.campus, reason);
            toast('Withdrawn from students’ Notices', '🙈');
          }}
          onClose={() => setPending(null)}
        />
      )}
    </Panel>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.lg },
  bannerRow: { gap: 8, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
});
