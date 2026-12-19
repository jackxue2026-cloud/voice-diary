import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addDays, dayKeyAt, daysInMonth, monthKey, toDayKey, type DayKey } from '../../core/dates';
import { MOODS, type Mood } from '../../core/model';
import type { DaySummary } from '../../core/repo';
import { useApp } from '../../platform/AppContext';
import { ChevronIcon, PinIcon, ShuffleIcon, MoodFace } from '../../ui/icons';
import { Sheet, Tap, TextButton, Txt } from '../../ui/kit';
import { MiniPlayer, MonthCalendar, RecRow, YearGrid } from '../../ui/parts';
import { radius, space, useTheme } from '../../ui/theme';

export default function Memories() {
  const c = useTheme();
  const { t, fmt, repo, dataVersion } = useApp();
  const insets = useSafeAreaInsets();
  const today = dayKeyAt(new Date());
  const thisYear = Number(today.slice(0, 4));
  const [mood, setMood] = useState<Mood | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [placeSheet, setPlaceSheet] = useState(false);
  const [ym, setYm] = useState(() => ({ y: thisYear, m: Number(today.slice(5, 7)) }));
  const [selected, setSelected] = useState<DayKey | null>(null);

  const years = useMemo(() => {
    const ys = repo.years();
    if (!ys.find((y) => y.year === thisYear)) ys.unshift({ year: thisYear, count: 0 });
    return ys.sort((a, b) => b.year - a.year);
  }, [repo, dataVersion, thisYear]);

  const all = useMemo(() => {
    const first = repo.stats().firstDay;
    return first ? repo.summaries(first, today) : [];
  }, [repo, dataVersion, today]);

  const byYear = useMemo(() => {
    const m = new Map<number, Map<DayKey, DaySummary>>();
    for (const y of years) m.set(y.year, new Map());
    for (const s of all) m.get(Number(s.day.slice(0, 4)))?.set(s.day, s);
    return m;
  }, [years, all]);

  const stats = useMemo(() => {
    let best = 0;
    let run = 0;
    let prev: DayKey | null = null;
    let ms = 0;
    for (const s of all) {
      run = prev && addDays(prev, 1) === s.day ? run + 1 : 1;
      best = Math.max(best, run);
      prev = s.day;
      ms += s.durationMs;
    }
    return { days: all.length, best, hours: ms / 3_600_000 };
  }, [all]);

  const monthDays = useMemo(() => {
    const from = toDayKey(ym.y, ym.m, 1);
    const to = toDayKey(ym.y, ym.m, daysInMonth(ym.y, ym.m));
    const map = new Map<DayKey, DaySummary>();
    for (const s of all) if (s.day >= from && s.day <= to) map.set(s.day, s);
    return map;
  }, [all, ym]);

  // Show the chosen day, or the latest recorded day in the month.
  const shownDay = selected && monthDays.has(selected) ? selected : [...monthDays.keys()].sort().pop() ?? null;
  const shownRecs = useMemo(() => (shownDay ? repo.mains(shownDay) : []), [repo, shownDay, dataVersion]);
  const shown = shownRecs[0] ?? null;
  const shownSum = shownDay ? monthDays.get(shownDay) : undefined;

  const places = useMemo(() => repo.places(), [repo, dataVersion]);
  const filtering = mood !== null || place !== null;
  const results = useMemo(() => (filtering ? repo.search({ mood, place }) : []), [filtering, mood, place, repo, dataVersion]);
  const atThisMonth = ym.y === thisYear && ym.m === Number(today.slice(5, 7));

  const go = (delta: number) => {
    const d = new Date(Date.UTC(ym.y, ym.m - 1 + delta, 1));
    setYm({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 });
    setSelected(null);
  };

  const random = () => {
    const r = repo.randomMain(today);
    if (r) router.push(`/day/${r.day}`);
  };

  const header = (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingTop: space.md }}>
        <Txt v="large">{t('memories.title')}</Txt>
        {stats.days > 1 && (
          <Tap onPress={random} accessibilityRole="button" accessibilityLabel={t('memories.randomDay')} style={{ padding: 10, marginBottom: -2 }}>
            <ShuffleIcon color={c.ink} />
          </Tap>
        )}
      </View>
      {stats.days > 0 && (
        <View style={{ flexDirection: 'row', gap: 10, marginTop: space.lg }}>
          {[
            [String(stats.days), t('memories.statDays')],
            [String(stats.best), t('memories.statStreak')],
            [stats.hours >= 10 ? String(Math.round(stats.hours)) : stats.hours.toFixed(1), t('memories.statHours')],
          ].map(([n, l]) => (
            <View key={l} style={{ flex: 1, backgroundColor: c.surface, borderRadius: radius.md, paddingVertical: 12, paddingHorizontal: 14 }}>
              <Txt v="title" style={{ fontSize: 22, letterSpacing: -0.3, fontVariant: ['tabular-nums'] }}>{n}</Txt>
              <Txt v="small" color={c.sub} style={{ marginTop: 2 }} numberOfLines={1}>{l}</Txt>
            </View>
          ))}
        </View>
      )}
      {stats.days > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.xl, marginTop: space.lg }} contentContainerStyle={{ paddingHorizontal: space.xl, gap: space.sm }}>
          {MOODS.map((m) => (
            <Chip key={m} on={mood === m} onPress={() => setMood(mood === m ? null : m)}>
              <MoodFace mood={m} size={15} color={mood === m ? c.bg : c.ink} />
              <Txt v="caption" style={{ fontWeight: '500' }} color={mood === m ? c.bg : c.ink}>
                {t(`mood.${m}`)}
              </Txt>
            </Chip>
          ))}
          {places.length > 0 && (
            <Chip on={!!place} onPress={() => setPlaceSheet(true)}>
              <PinIcon color={place ? c.bg : c.ink} size={12} />
              <Txt v="caption" style={{ fontWeight: '500' }} color={place ? c.bg : c.ink}>
                {place ?? t('memories.allPlaces')}
              </Txt>
            </Chip>
          )}
        </ScrollView>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      {stats.days === 0 ? (
        <View style={{ flex: 1, paddingHorizontal: space.xl }}>
          {header}
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Txt v="body" color={c.sub} style={{ textAlign: 'center', lineHeight: 26 }}>
              {t('memories.empty')}
            </Txt>
          </View>
        </View>
      ) : filtering ? (
        <FlatList
          data={results}
          keyExtractor={(r) => r.id}
          contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xxl }}
          ListHeaderComponent={
            <View>
              {header}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.md }}>
                <Txt v="caption" color={c.sub}>
                  {results.length ? t('memories.results', { count: results.length }) : t('memories.noResults')}
                </Txt>
                <TextButton
                  label={t('memories.clearFilter')}
                  onPress={() => {
                    setMood(null);
                    setPlace(null);
                  }}
                />
              </View>
            </View>
          }
          renderItem={({ item }) => <RecRow rec={item} onPress={() => router.push(`/day/${item.day}`)} />}
        />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xxl }}>
          {header}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xl, marginBottom: space.md }}>
            <Txt v="title" style={{ fontSize: 19 }}>{fmt.month(ym.y, ym.m)}</Txt>
            <View style={{ flexDirection: 'row' }}>
              <Tap onPress={() => go(-1)} accessibilityLabel="‹" style={{ padding: 10 }}>
                <ChevronIcon dir="left" color={c.ink} size={20} />
              </Tap>
              <Tap onPress={() => go(1)} disabled={atThisMonth} accessibilityLabel="›" style={{ padding: 10 }}>
                <ChevronIcon color={atThisMonth ? c.faint : c.ink} size={20} />
              </Tap>
            </View>
          </View>
          <View style={{ marginHorizontal: -10 }}>
            <MonthCalendar year={ym.y} month={ym.m} days={monthDays} today={today} selected={shownDay} onDay={(d) => (monthDays.has(d) ? setSelected(d) : router.push(`/day/${d}`))} />
          </View>
          {shown && (
            <Tap onPress={() => router.push(`/day/${shown.day}`)} style={{ marginTop: space.sm, backgroundColor: c.surface, borderRadius: radius.lg, padding: 16, paddingLeft: 18 }}>
              <MiniPlayer
                key={shown.day}
                recs={shownRecs}
                header={
                  <Txt v="label" style={{ fontWeight: '600' }}>
                    {fmt.monthDay(shown.day)} · {fmt.weekday(shown.day)}
                  </Txt>
                }
                footer={
                  <Txt v="small" color={c.sub} numberOfLines={1}>
                    {[
                      shownRecs.length > 1 ? t('day.clips', { count: shownRecs.length, total: fmt.duration(shownSum?.durationMs ?? 0) }) : fmt.duration(shown.durationMs),
                      shownSum?.mood ? t(`mood.${shownSum.mood}`) : null,
                      shownRecs.find((r) => r.place)?.place?.name,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Txt>
                }
              />
            </Tap>
          )}

          <Txt v="title" style={{ fontSize: 19, marginTop: space.xxl }}>{t('memories.byYear')}</Txt>
          {years.map((y) => (
            <View key={y.year} style={{ marginTop: space.lg }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: space.sm }}>
                <Txt v="heading">{fmt.year(y.year)}</Txt>
                <Txt v="caption" color={c.sub}>
                  {t('memories.days', { count: y.count })}
                </Txt>
              </View>
              <YearGrid year={y.year} days={byYear.get(y.year) ?? new Map()} today={today} onMonth={(m) => router.push(`/month/${monthKey(y.year, m)}`)} />
            </View>
          ))}
        </ScrollView>
      )}

      <Sheet visible={placeSheet} onClose={() => setPlaceSheet(false)}>
        <ScrollView style={{ maxHeight: 420 }}>
          <Tap
            onPress={() => {
              setPlace(null);
              setPlaceSheet(false);
            }}
            style={{ paddingVertical: 12 }}
          >
            <Txt v="body" style={{ fontWeight: place ? '400' : '600' }}>
              {t('memories.allPlaces')}
            </Txt>
          </Tap>
          {places.map((p) => (
            <Tap
              key={p.name}
              onPress={() => {
                setPlace(p.name);
                setPlaceSheet(false);
              }}
              style={{ paddingVertical: 12, flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }}
            >
              <Txt v="body" style={{ flex: 1, fontWeight: place === p.name ? '600' : '400' }} numberOfLines={1}>
                {p.name}
              </Txt>
              <Txt v="caption" color={c.sub}>
                {p.count}
              </Txt>
            </Tap>
          ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

function Chip({ on, onPress, children }: { on: boolean; onPress(): void; children: ReactNode }) {
  const c = useTheme();
  return (
    <Tap
      onPress={onPress}
      haptic
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 7,
        paddingHorizontal: 12,
        borderRadius: radius.pill,
        backgroundColor: on ? c.ink : c.surface,
      }}
    >
      {children}
    </Tap>
  );
}
