import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, LinearTransition } from 'react-native-reanimated';

import { Panel } from '@/components/business/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Tap } from '@/components/ui/tap';
import { toast } from '@/components/ui/toast';
import { Text } from '@/components/ui/text';
import { Toggle } from '@/components/ui/toggle';
import { useMyStoreHours, useMyStoreSwitches } from '@/hooks/use-live-vendor';
import { useNow } from '@/hooks/use-now';
import { zonedDate } from '@/lib/clock';
import { ALL_DAYS, dayLabel, fmtTime, isOvernight, openStatus, TIME_OPTIONS, todayKey, WEEK, WEEKDAYS, type DayKey } from '@/lib/hours';
import { useBusiness } from '@/store/business';
import { fonts, radius } from '@/theme/tokens';
import { useTheme } from '@/theme/use-theme';

type Picking = { day: DayKey; field: 'from' | 'to' } | null;

/**
 * Weekly opening hours: open/closed per day, opening & closing times
 * (overnight and 24-hour days included). Students see this on the storefront.
 */
export function HoursEditor({ collapsible }: { collapsible?: boolean }) {
  const t = useTheme();
  const hours = useMyStoreHours();
  const { open: accepting } = useMyStoreSwitches();
  const setDay = useBusiness((s) => s.setDay);
  const copyDay = useBusiness((s) => s.copyDay);
  const now = useNow(60_000);
  const [expanded, setExpanded] = useState(!collapsible);
  const [picking, setPicking] = useState<Picking>(null);

  const status = openStatus(hours, zonedDate(now));
  const today = todayKey(zonedDate(now));
  const liveOpen = status.open && accepting;

  const choose = (min: number) => {
    if (!picking) return;
    const day = hours[picking.day];
    const long = WEEK.find((w) => w.key === picking.day)!.long;
    const next = { ...day, [picking.field]: min, allDay: false };
    if (next.from === next.to) {
      toast('Opening and closing time can’t be the same — use “24h” for all day', '⏰');
      return;
    }
    setDay(picking.day, { [picking.field]: min, allDay: false });
    setPicking(null);
    toast(`${long}: ${dayLabel(next)}`, '🕘');
  };

  const statusBadge = <Badge label={liveOpen ? 'Open now' : status.open ? 'Paused' : 'Closed now'} tone={liveOpen ? 'success' : 'danger'} icon={liveOpen ? 'radio' : 'moon'} />;

  if (!expanded) {
    return (
      <Tap scaleTo={0.99} onPress={() => setExpanded(true)} style={[styles.summary, { backgroundColor: t.surface, borderColor: t.border }]} accessibilityLabel="Edit opening hours">
        <View style={[styles.summaryIcon, { backgroundColor: t.primarySoft }]}>
          <Icon name="time" size={20} color="primary" />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong">Opening hours</Text>
          <Text variant="small" color="textMuted">
            Today: {dayLabel(hours[today])}
          </Text>
        </View>
        {statusBadge}
        <Icon name="chevron-down" size={18} color="textMuted" />
      </Tap>
    );
  }

  return (
    <Panel
      title="Opening hours"
      action={
        <View style={styles.inline}>
          {statusBadge}
          {collapsible && (
            <Tap onPress={() => setExpanded(false)} accessibilityLabel="Collapse opening hours">
              <Icon name="chevron-up" size={18} color="textMuted" />
            </Tap>
          )}
        </View>
      }>
      <Text variant="small" color="textMuted">
        {status.open && !accepting ? 'Orders are paused from the top switch — students can still pre-order.' : `${status.text}.`} Tap a time to change it.
      </Text>

      <View style={{ gap: 6 }}>
        {WEEK.map(({ key, short, long }) => {
          const d = hours[key];
          const isToday = key === today;
          return (
            <Animated.View key={key} layout={LinearTransition} style={[styles.day, isToday && { backgroundColor: t.primarySoft }]}>
              <View style={styles.dayRow}>
                <View style={{ width: 50 }}>
                  <Text variant="bodyStrong">{short}</Text>
                  {isToday && (
                    <Text variant="caption" color="primary" style={{ fontSize: 9 }}>
                      Today
                    </Text>
                  )}
                </View>
                <Toggle
                  value={d.open}
                  onValueChange={(v) => {
                    setDay(key, { open: v });
                    setPicking(null);
                    toast(v ? `Open on ${long}s` : `Closed on ${long}s`, v ? '☀️' : '🌙');
                  }}
                  onColor={t.success}
                />
                {!d.open ? (
                  <Text color="textFaint" style={{ flex: 1 }}>
                    Closed all day
                  </Text>
                ) : d.allDay ? (
                  <Text variant="bodyStrong" style={{ flex: 1 }}>
                    Open 24 hours
                  </Text>
                ) : (
                  <View style={styles.times}>
                    <TimeButton
                      value={d.from}
                      active={picking?.day === key && picking.field === 'from'}
                      onPress={() => setPicking(picking?.day === key && picking.field === 'from' ? null : { day: key, field: 'from' })}
                    />
                    <Text color="textMuted">–</Text>
                    <TimeButton
                      value={d.to}
                      active={picking?.day === key && picking.field === 'to'}
                      onPress={() => setPicking(picking?.day === key && picking.field === 'to' ? null : { day: key, field: 'to' })}
                    />
                    {isOvernight(d) && d.to !== 0 && <Badge label="next day" tone="violet" />}
                  </View>
                )}
                {d.open && (
                  <Tap
                    onPress={() => {
                      setDay(key, { allDay: !d.allDay });
                      setPicking(null);
                    }}
                    accessibilityLabel={`Toggle 24 hours on ${long}`}
                    style={[styles.allDay, { borderColor: d.allDay ? t.primary : t.border, backgroundColor: d.allDay ? t.primary : 'transparent' }]}>
                    <Text variant="caption" style={{ fontSize: 10, color: d.allDay ? '#fff' : t.textMuted }}>
                      24h
                    </Text>
                  </Tap>
                )}
              </View>

              {picking?.day === key && (
                <Animated.View entering={FadeIn.duration(180)} style={{ gap: 8, paddingTop: 10 }}>
                  <Text variant="smallStrong" color="textMuted">
                    {picking.field === 'from' ? `Opens on ${long} at…` : `Closes on ${long} at…`}
                  </Text>
                  <View style={styles.chips}>
                    {TIME_OPTIONS.map((m) => {
                      const selected = d[picking.field] === m;
                      return (
                        <Tap
                          key={m}
                          scaleTo={0.94}
                          onPress={() => choose(m)}
                          style={[styles.timeChip, { borderColor: selected ? t.primary : t.border, backgroundColor: selected ? t.primary : t.surface }]}>
                          <Text variant="small" style={{ fontSize: 12, color: selected ? '#fff' : t.text, fontFamily: fonts.semibold }}>
                            {fmtTime(m)}
                          </Text>
                        </Tap>
                      );
                    })}
                  </View>
                </Animated.View>
              )}
            </Animated.View>
          );
        })}
      </View>

      <View style={[styles.inline, { flexWrap: 'wrap' }]}>
        <Button
          title="Copy Monday to weekdays"
          icon="copy-outline"
          size="sm"
          variant="secondary"
          onPress={() => {
            copyDay('mon', WEEKDAYS.filter((d) => d !== 'mon'));
            toast(`Mon–Fri: ${dayLabel(hours.mon)}`, '📋');
          }}
        />
        <Button
          title="Same hours every day"
          icon="calendar-outline"
          size="sm"
          variant="secondary"
          onPress={() => {
            copyDay('mon', ALL_DAYS.filter((d) => d !== 'mon'));
            toast(`Every day: ${dayLabel(hours.mon)}`, '📅');
          }}
        />
      </View>
      <View style={[styles.note, { backgroundColor: t.surfaceAlt }]}>
        <Icon name="eye-outline" size={15} color="textMuted" />
        <Text variant="small" color="textMuted" style={{ flex: 1 }}>
          Students see these hours on your storefront. Outside them, they can still pre-order for when you open.
        </Text>
      </View>
    </Panel>
  );
}

function TimeButton({ value, active, onPress }: { value: number; active: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Tap onPress={onPress} scaleTo={0.96} style={[styles.timeBtn, { borderColor: active ? t.primary : t.border, backgroundColor: active ? t.primarySoft : t.surface }]}>
      <Text variant="smallStrong" style={{ color: active ? t.primary : t.text }}>
        {fmtTime(value)}
      </Text>
      <Icon name="chevron-down" size={12} color={active ? 'primary' : 'textFaint'} />
    </Tap>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth },
  summaryIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  day: { borderRadius: radius.lg, paddingHorizontal: 10, paddingVertical: 8 },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  times: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  timeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingHorizontal: 10, borderRadius: radius.md, borderWidth: 1 },
  allDay: { height: 28, paddingHorizontal: 8, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  timeChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.md, borderWidth: 1 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: radius.md },
});
