import { router } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { dayKeyAt, monthKey, toDayKey, type DayKey } from '../core/dates';
import { MOODS, type Mood } from '../core/model';
import type { DaySummary } from '../core/repo';
import { useApp } from '../platform/AppContext';
import { MoodDot, Screen, Sheet, Tap, TextButton, TopBar, Txt } from '../ui/kit';
import { RecRow, YearGrid } from '../ui/parts';
import { radius, space, useTheme } from '../ui/theme';

export default function Memories() {
  const c = useTheme();
  const { t, fmt, repo, dataVersion } = useApp();
  const today = dayKeyAt(new Date());
  const thisYear = Number(today.slice(0, 4));
  const [mood, setMood] = useState<Mood | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [placeSheet, setPlaceSheet] = useState(false);

  const years = useMemo(() => {
    const ys = repo.years();
    if (!ys.find((y) => y.year === thisYear)) ys.unshift({ year: thisYear, count: 0 });
    return ys.sort((a, b) => b.year - a.year);
  }, [repo, dataVersion, thisYear]);

  const byYear = useMemo(() => {
    const m = new Map<number, Map<DayKey, DaySummary>>();
    for (const y of years) {
      const days = new Map<DayKey, DaySummary>();
      for (const s of repo.summaries(toDayKey(y.year, 1, 1), toDayKey(y.year, 12, 31))) days.set(s.day, s);
      m.set(y.year, days);
    }
    return m;
  }, [years, repo, dataVersion]);

  const places = useMemo(() => repo.places(), [repo, dataVersion]);
  const filtering = mood !== null || place !== null;
  const results = useMemo(() => (filtering ? repo.search({ mood, place }) : []), [filtering, mood, place, repo, dataVersion]);
  const total = years.reduce((n, y) => n + y.count, 0);

  const random = () => {
    const r = repo.randomMain(today);
    if (r) router.push(`/day/${r.day}`);
  };

  return (
    <Screen>
      <TopBar title={t('memories.title')} right={total > 1 ? <TextButton label={t('memories.randomDay')} onPress={random} /> : undefined} />

      {total === 0 ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl }}>
          <Txt v="body" color={c.sub} style={{ textAlign: 'center', lineHeight: 26 }}>
            {t('memories.empty')}
          </Txt>
        </View>
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingVertical: space.sm }}>
            {MOODS.map((m) => (
              <Chip key={m} on={mood === m} onPress={() => setMood(mood === m ? null : m)}>
                <MoodDot color={c.mood[m]} />
                <Txt v="caption" color={mood === m ? c.ink : c.sub}>
                  {t(`mood.${m}`)}
                </Txt>
              </Chip>
            ))}
            {places.length > 0 && (
              <Chip on={!!place} onPress={() => setPlaceSheet(true)}>
                <Txt v="caption" color={place ? c.ink : c.sub}>
                  {place ?? t('memories.allPlaces')} ▾
                </Txt>
              </Chip>
            )}
          </ScrollView>

          {filtering ? (
            <FlatList
              data={results}
              keyExtractor={(r) => r.id}
              contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xxl }}
              ListHeaderComponent={
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: space.sm }}>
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
              }
              renderItem={({ item }) => <RecRow rec={item} onPress={() => router.push(`/day/${item.day}`)} />}
            />
          ) : (
            <FlatList
              data={years}
              keyExtractor={(y) => String(y.year)}
              contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xxl }}
              initialNumToRender={2}
              renderItem={({ item }) => (
                <View style={{ marginTop: space.xl }}>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: space.md }}>
                    <Txt v="title">{fmt.year(item.year)}</Txt>
                    <Txt v="caption" color={c.sub}>
                      {t('memories.days', { count: item.count })}
                    </Txt>
                  </View>
                  <YearGrid
                    year={item.year}
                    days={byYear.get(item.year) ?? new Map()}
                    today={today}
                    onMonth={(m) => router.push(`/month/${monthKey(item.year, m)}`)}
                  />
                </View>
              )}
            />
          )}
        </>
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
            <Txt v="body" color={place ? c.ink : c.accent}>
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
              <Txt v="body" color={place === p.name ? c.accent : c.ink} style={{ flex: 1 }} numberOfLines={1}>
                {p.name}
              </Txt>
              <Txt v="caption" color={c.sub}>
                {p.count}
              </Txt>
            </Tap>
          ))}
        </ScrollView>
      </Sheet>
    </Screen>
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
        borderWidth: 1,
        borderColor: on ? c.ink : c.line,
        backgroundColor: on ? c.surface : 'transparent',
      }}
    >
      {children}
    </Tap>
  );
}
