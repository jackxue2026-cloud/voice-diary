import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { dayKeyAt, formatOffset, isValidDayKey, utcOffsetMinutes } from '../../core/dates';
import { writeSidecars } from '../../core/library';
import type { Recording } from '../../core/model';
import { useApp } from '../../platform/AppContext';
import { MoodDot, Screen, Tap, TextButton, Txt } from '../../ui/kit';
import { BackIcon, ChevronIcon, PinIcon } from '../../ui/icons';
import { MiniPlayer, MoodPicker, Player } from '../../ui/parts';
import { radius, space, useTheme } from '../../ui/theme';

export default function Day() {
  const c = useTheme();
  const { t, fmt, repo, fs, dataVersion, changed } = useApp();
  const params = useLocalSearchParams<{ day: string }>();
  const day = isValidDayKey(params.day) ? params.day : dayKeyAt(new Date());
  const versions = useMemo(() => repo.dayVersions(day), [repo, day, dataVersion]);
  const main = versions.find((v) => v.role === 'main') ?? null;
  const alts = versions.filter((v) => v.role === 'alt');
  const prev = useMemo(() => repo.adjacentDay(day, -1), [repo, day, dataVersion]);
  const next = useMemo(() => repo.adjacentDay(day, 1), [repo, day, dataVersion]);

  const persist = async (recs: Recording[]) => {
    await writeSidecars(fs, recs);
    changed();
  };

  const del = (r: Recording) =>
    Alert.alert(t('day.deleteTitle'), t('day.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('day.deleteOk'), style: 'destructive', onPress: () => persist(repo.remove(r.id)) },
    ]);

  const replaced = useMemo(() => repo.replacedTakes(day), [repo, day, dataVersion]);

  return (
    <Screen>
      <View style={{ height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm }}>
        <Tap onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel={t('common.back')} style={{ padding: 8 }}>
          <BackIcon color={c.ink} />
        </Tap>
        <View style={{ flexDirection: 'row' }}>
          <Tap onPress={() => prev && router.setParams({ day: prev })} disabled={!prev} accessibilityLabel={t('day.prev')} style={{ padding: 10 }}>
            <ChevronIcon dir="left" color={prev ? c.ink : c.faint} size={20} />
          </Tap>
          <Tap onPress={() => next && router.setParams({ day: next })} disabled={!next} accessibilityLabel={t('day.next')} style={{ padding: 10 }}>
            <ChevronIcon color={next ? c.ink : c.faint} size={20} />
          </Tap>
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xxl }}>
        <Txt v="label" color={c.sub} style={{ marginTop: space.sm }}>
          {fmt.weekday(day)}
        </Txt>
        <Txt v="large" style={{ marginTop: 2 }}>
          {fmt.dayShort(day)}
        </Txt>

        {!main ? (
          <Txt v="body" color={c.sub} style={{ textAlign: 'center', marginTop: 80 }}>
            {t('memories.noRecording')}
          </Txt>
        ) : (
          <>
            <Chips rec={main} />
            <View style={{ marginTop: 48 }}>
              <Player key={main.id} rec={main} />
            </View>

            <Txt v="heading" style={{ marginTop: space.xxl, marginBottom: space.md }}>
              {t('day.editMood')}
            </Txt>
            <MoodPicker value={main.mood} onChange={(m) => persist(repo.setMood(main.id, m))} size={34} />
            <MoodWord key={main.id} rec={main} onSave={(w) => persist(repo.setMood(main.id, main.mood, w))} />

            {alts.length > 0 && (
              <View style={{ marginTop: space.xxl }}>
                <Txt v="heading" style={{ marginBottom: space.md }}>
                  {t('day.otherVersions')}
                </Txt>
                {alts.map((a) => (
                  <View key={a.id} style={{ marginBottom: space.md, backgroundColor: c.surface, borderRadius: radius.lg, padding: space.lg }}>
                    <MiniPlayer rec={a} footer={<Txt v="small" color={c.sub}>{fmt.time(a.createdAt, a.utcOffset)} · {fmt.duration(a.durationMs)}</Txt>} />
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm }}>
                      <TextButton label={t('day.makeMain')} onPress={() => persist(repo.makeMain(a.id))} color={c.ink} bold />
                      <TextButton label={t('day.delete')} onPress={() => del(a)} color={c.danger} />
                    </View>
                  </View>
                ))}
              </View>
            )}

            {replaced.length > 0 && (
              <Tap onPress={() => router.push('/trash')} style={{ marginTop: space.xxl, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Txt v="label" style={{ fontWeight: '600' }}>{t('day.replacedCount', { count: replaced.length })}</Txt>
                  <Txt v="small" color={c.sub} style={{ marginTop: 4 }}>{t('day.replacedHint')}</Txt>
                </View>
                <ChevronIcon color={c.faint} />
              </Tap>
            )}

            <View style={{ alignItems: 'center', marginTop: space.xxl }}>
              <TextButton label={t('day.delete')} onPress={() => del(main)} color={c.danger} />
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

function Chips({ rec }: { rec: Recording }) {
  const c = useTheme();
  const { t, fmt } = useApp();
  const here = utcOffsetMinutes(new Date(rec.createdAt));
  const time = fmt.time(rec.createdAt, rec.utcOffset) + (here === rec.utcOffset ? '' : ` (${formatOffset(rec.utcOffset)})`);
  const chip = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 6, paddingVertical: 6, paddingHorizontal: 11, borderRadius: radius.pill, backgroundColor: c.surface };
  const place = rec.place?.name ?? (rec.place?.lat != null ? `${rec.place.lat.toFixed(3)}, ${rec.place.lon?.toFixed(3)}` : null);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: space.lg }}>
      {rec.mood && (
        <View style={chip}>
          <MoodDot color={c.mood[rec.mood]} size={9} />
          <Txt v="caption" style={{ fontWeight: '500' }}>{rec.moodWord ? `${t(`mood.${rec.mood}`)} · ${rec.moodWord}` : t(`mood.${rec.mood}`)}</Txt>
        </View>
      )}
      {place && (
        <View style={chip}>
          <PinIcon color={c.ink} />
          <Txt v="caption" style={{ fontWeight: '500' }} numberOfLines={1}>{place}</Txt>
        </View>
      )}
      <View style={chip}>
        <Txt v="caption" style={{ fontWeight: '500', fontVariant: ['tabular-nums'] }}>{time} · {fmt.duration(rec.durationMs)}</Txt>
      </View>
    </View>
  );
}

function MoodWord({ rec, onSave }: { rec: Recording; onSave(w: string): void }) {
  const c = useTheme();
  const { t } = useApp();
  const [w, setW] = useState(rec.moodWord ?? '');
  return (
    <TextInput
      value={w}
      onChangeText={setW}
      onEndEditing={() => w.trim() !== (rec.moodWord ?? '') && onSave(w)}
      placeholder={t('save.oneWord')}
      placeholderTextColor={c.faint}
      maxLength={40}
      returnKeyType="done"
      style={{ marginTop: space.lg, fontSize: 16, color: c.ink, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.line }}
    />
  );
}
