import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, ScrollView, TextInput, View } from 'react-native';
import { dayKeyAt, formatOffset, isValidDayKey, utcOffsetMinutes } from '../../core/dates';
import { writeSidecars } from '../../core/library';
import type { Recording } from '../../core/model';
import { useApp } from '../../platform/AppContext';
import { Card, Screen, Tap, TextButton, TopBar, Txt } from '../../ui/kit';
import { MoodPicker, Player } from '../../ui/parts';
import { space, useTheme } from '../../ui/theme';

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

  return (
    <Screen>
      <TopBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.xl, paddingBottom: space.xxl }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Tap onPress={() => prev && router.setParams({ day: prev })} disabled={!prev} accessibilityLabel={t('day.prev')} style={{ padding: space.sm, marginLeft: -space.sm }}>
            <Txt v="title" color={c.sub}>
              ‹
            </Txt>
          </Tap>
          <View style={{ alignItems: 'center', flex: 1 }}>
            <Txt v="title">{fmt.headline(day)}</Txt>
            <Txt v="caption" color={c.sub}>
              {fmt.year(Number(day.slice(0, 4)))} · {fmt.weekday(day)}
            </Txt>
          </View>
          <Tap onPress={() => next && router.setParams({ day: next })} disabled={!next} accessibilityLabel={t('day.next')} style={{ padding: space.sm, marginRight: -space.sm }}>
            <Txt v="title" color={c.sub}>
              ›
            </Txt>
          </Tap>
        </View>

        {!main ? (
          <Txt v="body" color={c.sub} style={{ textAlign: 'center', marginTop: 80 }}>
            {t('memories.noRecording')}
          </Txt>
        ) : (
          <>
            <Card style={{ marginTop: space.xl }}>
              <Player rec={main} />
              <Details rec={main} />
            </Card>

            <Txt v="heading" style={{ marginTop: space.xl, marginBottom: space.md }}>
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
                  <Card key={a.id} style={{ marginBottom: space.md }}>
                    <Player rec={a} compact />
                    <Details rec={a} />
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.sm }}>
                      <TextButton label={t('day.makeMain')} onPress={() => persist(repo.makeMain(a.id))} color={c.ink} />
                      <TextButton label={t('day.delete')} onPress={() => del(a)} color={c.danger} />
                    </View>
                  </Card>
                ))}
              </View>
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

function Details({ rec }: { rec: Recording }) {
  const c = useTheme();
  const { t, fmt } = useApp();
  const here = utcOffsetMinutes(new Date(rec.createdAt));
  const time = fmt.time(rec.createdAt, rec.utcOffset);
  const when = here === rec.utcOffset ? t('day.recordedAt', { time }) : t('day.recordedAtZone', { time, offset: formatOffset(rec.utcOffset) });
  return (
    <View style={{ marginTop: space.lg, gap: 6 }}>
      <Txt v="caption" color={c.sub}>
        {when} · {fmt.duration(rec.durationMs)}
      </Txt>
      <Txt v="caption" color={c.sub}>
        {rec.place?.name ?? (rec.place?.lat != null ? `${rec.place.lat.toFixed(3)}, ${rec.place.lon?.toFixed(3)}` : t('day.noPlace'))}
      </Txt>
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
