import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, View } from 'react-native';
import { dayKeyAt, daysInMonth, monthKey, toDayKey, type DayKey } from '../../core/dates';
import type { DaySummary } from '../../core/repo';
import { useApp } from '../../platform/AppContext';
import { Screen, Tap, TopBar, Txt } from '../../ui/kit';
import { MonthCalendar, RecRow } from '../../ui/parts';
import { space, useTheme } from '../../ui/theme';

export default function Month() {
  const c = useTheme();
  const { t, fmt, repo, dataVersion } = useApp();
  const { ym } = useLocalSearchParams<{ ym: string }>();
  const m = /^(\d{4})-(\d{2})$/.exec(ym ?? '');
  const year = m ? Number(m[1]) : new Date().getFullYear();
  const month = m ? Number(m[2]) : new Date().getMonth() + 1;
  const today = dayKeyAt(new Date());
  const from = toDayKey(year, month, 1);
  const to = toDayKey(year, month, daysInMonth(year, month));

  const days = useMemo(() => {
    const map = new Map<DayKey, DaySummary>();
    for (const s of repo.summaries(from, to)) map.set(s.day, s);
    return map;
  }, [repo, from, to, dataVersion]);
  const recs = useMemo(() => repo.mainsForDays([...days.keys()]), [days, repo]);

  const go = (delta: number) => {
    const d = new Date(Date.UTC(year, month - 1 + delta, 1));
    const key = monthKey(d.getUTCFullYear(), d.getUTCMonth() + 1);
    if (`${key}-01` > today) return;
    router.setParams({ ym: key });
  };
  const nextDisabled = monthKey(year, month) >= today.slice(0, 7);

  return (
    <Screen>
      <TopBar backLabel={t('memories.title')} />
      <FlatList
        data={recs}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xxl }}
        ListHeaderComponent={
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.lg }}>
              <Tap onPress={() => go(-1)} accessibilityLabel="previous month" style={{ padding: space.sm }}>
                <Txt v="title" color={c.sub}>
                  ‹
                </Txt>
              </Tap>
              <Txt v="title">{fmt.month(year, month)}</Txt>
              <Tap onPress={() => go(1)} disabled={nextDisabled} accessibilityLabel="next month" style={{ padding: space.sm }}>
                <Txt v="title" color={c.sub}>
                  ›
                </Txt>
              </Tap>
            </View>
            <MonthCalendar year={year} month={month} days={days} today={today} onDay={(d) => router.push(`/day/${d}`)} />
            <Txt v="caption" color={c.sub} style={{ marginTop: space.xl, marginBottom: space.xs }}>
              {t('memories.days', { count: recs.length })}
            </Txt>
          </View>
        }
        renderItem={({ item }) => <RecRow withinMonth rec={item} onPress={() => router.push(`/day/${item.day}`)} />}
      />
    </Screen>
  );
}
