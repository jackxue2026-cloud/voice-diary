import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Alert, AppState, Linking, ScrollView, Switch, TextInput, View } from 'react-native';
import { addDays, dayKeyAt, isLateNight, onThisDayCandidates, parseDayKey, yearsBetween } from '../core/dates';
import { writeSidecars } from '../core/library';
import type { Mood, Recording } from '../core/model';
import { useApp } from '../platform/AppContext';
import { capturePlace } from '../platform/location';
import { LOW_WARN_BYTES, useDiaryRecorder } from '../platform/recorder';
import { Paths } from 'expo-file-system';
import { Button, Card, Screen, Sheet, Tap, TextButton, Toast, Txt } from '../ui/kit';
import { LiveDot, Meta, MoodPicker, Player, RecordButton, Waveform } from '../ui/parts';
import { radius, space, useTheme } from '../ui/theme';

/** Re-evaluate "today" when the app comes back or the clock crosses midnight. */
function useToday() {
  const [now, setNow] = useState(() => new Date());
  useFocusEffect(useCallback(() => setNow(new Date()), []));
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    const sub = AppState.addEventListener('change', (s: string) => s === 'active' && setNow(new Date()));
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);
  return now;
}

export default function Today() {
  const c = useTheme();
  const app = useApp();
  const { t, fmt, repo, fs, dataVersion, changed, notice, setNotice } = app;
  const now = useToday();
  const today = dayKeyAt(now);
  const lateNight = isLateNight(now);
  const yesterday = addDays(today, -1);
  const [asYesterday, setAsYesterday] = useState(false);
  const rec = useDiaryRecorder(fs, repo, changed);
  const [saved, setSaved] = useState<Recording | null>(null);
  const [problem, setProblem] = useState<'denied' | 'nospace' | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!lateNight) setAsYesterday(false);
  }, [lateNight]);

  const targetDay = lateNight && asYesterday ? yesterday : today;
  const todays = useMemo(() => repo.main(targetDay), [repo, targetDay, dataVersion]);
  const memories = useMemo(() => {
    const first = repo.stats().firstDay;
    if (!first) return [];
    return repo.mainsForDays(onThisDayCandidates(today, parseDayKey(first).year));
  }, [repo, today, dataVersion]);

  const lowSpace = rec.status === 'idle' && Paths.availableDiskSpace < LOW_WARN_BYTES;

  const begin = async () => {
    setProblem(null);
    const r = await rec.start(lateNight && asYesterday);
    if (r === 'ok') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    else if (r === 'denied') setProblem('denied');
    else if (r === 'nospace') setProblem('nospace');
    else setToast(t('common.tryAgain'));
  };

  const onBigButton = async () => {
    if (rec.status === 'idle') {
      if (todays) {
        Alert.alert(t('today.recordAgainTitle'), t('today.recordAgainBody'), [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('today.recordAgainOk'), onPress: begin },
        ]);
      } else begin();
      return;
    }
    if (rec.status === 'recording' || rec.status === 'paused') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const r = await rec.finish();
      if (r === 'too-short') setToast(t('today.tooShort'));
      else if (r) setSaved(r);
    }
  };

  const onCancel = () => {
    Alert.alert(t('today.cancelConfirmTitle'), t('today.cancelConfirmBody'), [
      { text: t('today.keepRecording'), style: 'cancel' },
      { text: t('today.cancelConfirmOk'), style: 'destructive', onPress: () => rec.cancel() },
    ]);
  };

  const active = rec.status !== 'idle' && rec.status !== 'finishing';
  const btnState = rec.status === 'recording' || rec.status === 'starting' ? 'recording' : rec.status === 'paused' ? 'paused' : 'idle';

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: space.lg, height: 48, alignItems: 'center' }}>
        {active ? <View /> : <TextButton label={t('memories.title')} onPress={() => router.push('/memories')} />}
        {active ? <View /> : <TextButton label={t('settings.title')} onPress={() => router.push('/settings')} />}
      </View>

      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.xl, paddingBottom: space.xxl }} scrollEnabled={!active}>
        <View style={{ marginTop: space.md }}>
          <Txt v="display">{fmt.headline(targetDay)}</Txt>
          <Txt v="body" color={c.sub} style={{ marginTop: 2 }}>
            {fmt.weekday(targetDay)}
          </Txt>
        </View>

        <View style={{ flex: 1, minHeight: 380, alignItems: 'center', justifyContent: 'center' }}>
          {active ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: space.xs }}>
                <LiveDot active={rec.status === 'recording'} />
                <Txt v="caption" color={c.sub}>
                  {rec.status === 'paused' ? t('today.paused') : t('today.recording')}
                </Txt>
              </View>
              <Txt v="mono" style={{ marginBottom: space.lg }} accessibilityLiveRegion="polite">
                {fmt.duration(rec.elapsedMs)}
              </Txt>
              <Waveform level={rec.level} active={rec.status === 'recording'} />
              <Txt v="caption" color={rec.interrupted || rec.stoppedForSpace ? c.accent : c.faint} style={{ textAlign: 'center', minHeight: 36, marginTop: space.md }}>
                {rec.stoppedForSpace ? t('today.noSpaceDuring') : rec.interrupted ? t('today.interrupted') : t('today.longRecording')}
              </Txt>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg }}>
                <SideButton label={t('today.cancel')} onPress={onCancel}>
                  <Txt v="heading" color={c.sub}>
                    ✕
                  </Txt>
                </SideButton>
                <RecordButton state={btnState} onPress={onBigButton} label={t('today.done')} />
                {rec.status === 'paused' ? (
                  <SideButton label={t('today.resume')} onPress={rec.resume}>
                    <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: c.accent }} />
                  </SideButton>
                ) : (
                  <SideButton label={t('today.pause')} onPress={rec.pause}>
                    <View style={{ flexDirection: 'row', gap: 5 }}>
                      <View style={{ width: 5, height: 18, borderRadius: 2, backgroundColor: c.ink }} />
                      <View style={{ width: 5, height: 18, borderRadius: 2, backgroundColor: c.ink }} />
                    </View>
                  </SideButton>
                )}
              </View>
              <Txt v="caption" color={c.faint} style={{ marginTop: space.xs }}>
                {t('today.tapToFinish')}
              </Txt>
            </>
          ) : todays ? (
            <View style={{ alignSelf: 'stretch' }}>
              <Card>
                <Txt v="caption" color={c.sub} style={{ marginBottom: space.md }}>
                  {t('today.yourVoiceToday')}
                </Txt>
                <Player rec={todays} />
                <View style={{ marginTop: space.md }}>
                  <Meta rec={todays} />
                </View>
                <Tap onPress={() => setSaved(todays)} style={{ marginTop: space.sm }}>
                  <Txt v="caption" color={c.faint}>
                    {todays.mood ? t('day.editMood') : t('save.howWasToday')} ›
                  </Txt>
                </Tap>
              </Card>
              <View style={{ alignItems: 'center', marginTop: space.xl }}>
                <TextButton label={t('today.recordAgain')} onPress={onBigButton} />
              </View>
            </View>
          ) : (
            <>
              <Txt v="title" style={{ textAlign: 'center' }}>
                {t('today.prompt')}
              </Txt>
              <Txt v="body" color={c.sub} style={{ textAlign: 'center', marginTop: space.xs, marginBottom: space.lg }}>
                {t('today.promptSub')}
              </Txt>
              <RecordButton state="idle" onPress={onBigButton} label={t('today.tapToRecord')} />
              <Txt v="caption" color={c.faint} style={{ marginTop: space.sm }}>
                {t('today.tapToRecord')}
              </Txt>
            </>
          )}

          {!active && lateNight && (!todays || asYesterday) && (
            <Tap
              onPress={() => setAsYesterday((v) => !v)}
              accessibilityRole="switch"
              accessibilityState={{ checked: asYesterday }}
              style={{ marginTop: space.lg, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: asYesterday ? c.accentSoft : 'transparent', borderWidth: 1, borderColor: asYesterday ? c.accentSoft : c.line }}
            >
              <Txt v="caption" color={asYesterday ? c.ink : c.sub}>
                {t('today.lateNight')} · {t('today.countAsYesterday', { date: fmt.monthDay(yesterday) })}
              </Txt>
            </Tap>
          )}

          {problem && (
            <View style={{ marginTop: space.lg, alignItems: 'center' }}>
              <Txt v="caption" color={c.accent} style={{ textAlign: 'center' }}>
                {problem === 'denied' ? t('permission.micDenied') : t('today.noSpace')}
              </Txt>
              {problem === 'denied' && <TextButton label={t('settings.openSettings')} onPress={() => Linking.openSettings()} color={c.ink} />}
            </View>
          )}
          {lowSpace && !problem && (
            <Txt v="caption" color={c.accent} style={{ marginTop: space.lg, textAlign: 'center' }}>
              {t('today.lowSpace')}
            </Txt>
          )}
        </View>

        {!active &&
          memories.map((m) => (
            <Tap key={m.id} onPress={() => router.push(`/day/${m.day}`)} style={{ marginTop: space.md }}>
              <Card style={{ backgroundColor: 'transparent', borderWidth: 1, borderColor: c.line }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: space.md }}>
                  <Txt v="heading">{t('today.onThisDay', { count: Math.max(1, yearsBetween(m.day, today)) })}</Txt>
                  <Txt v="caption" color={c.sub}>
                    {fmt.dayShort(m.day)}
                  </Txt>
                </View>
                <Player rec={m} compact />
                <View style={{ marginTop: space.sm }}>
                  <Meta rec={m} />
                </View>
              </Card>
            </Tap>
          ))}
      </ScrollView>

      <SaveSheet rec={saved} onClose={() => setSaved(null)} />
      <Toast text={toast ?? notice} onDone={() => (toast ? setToast(null) : setNotice(null))} />
    </Screen>
  );
}

/** After saving: optional mood, word and place. Everything is already saved; this only adds detail. */
function SaveSheet({ rec, onClose }: { rec: Recording | null; onClose(): void }) {
  const c = useTheme();
  const { t, repo, fs, changed } = useApp();
  const [mood, setMood] = useState<Mood | null>(null);
  const [word, setWord] = useState('');
  const [placeOn, setPlaceOn] = useState(false);
  const [placeState, setPlaceState] = useState<'idle' | 'locating' | 'done' | 'denied' | 'unavailable'>('idle');
  const [placeName, setPlaceName] = useState<string | null>(null);
  const isNew = rec ? Date.now() - rec.updatedAt < 60_000 : false;

  useEffect(() => {
    if (!rec) return;
    setMood(rec.mood);
    setWord(rec.moodWord ?? '');
    setPlaceName(rec.place?.name ?? null);
    const def = repo.getSetting('locationDefault') === 'on';
    const on = !!rec.place || (isNew && def);
    setPlaceOn(on);
    setPlaceState(rec.place ? 'done' : 'idle');
    if (on && !rec.place) locate(rec);
  }, [rec?.id]);

  const persist = async (changedRecs: Recording[]) => {
    await writeSidecars(fs, changedRecs);
    changed();
  };

  const locate = async (r: Recording) => {
    setPlaceState('locating');
    const res = await capturePlace();
    if (res.ok) {
      await persist(repo.setPlace(r.id, res.place));
      setPlaceName(res.place.name);
      setPlaceState('done');
    } else {
      setPlaceState(res.reason);
      setPlaceOn(false);
    }
  };

  if (!rec) return null;

  const togglePlace = async (v: boolean) => {
    setPlaceOn(v);
    if (v) locate(rec);
    else {
      await persist(repo.setPlace(rec.id, null));
      setPlaceName(null);
      setPlaceState('idle');
    }
  };

  const close = async () => {
    const w = word.trim();
    if (w !== (rec.moodWord ?? '')) await persist(repo.setMood(rec.id, mood, w));
    onClose();
  };

  const discard = () => {
    Alert.alert(t('save.discardTitle'), t('save.discardBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('save.discard'),
        style: 'destructive',
        onPress: async () => {
          await persist(repo.discardTake(rec.id));
          onClose();
        },
      },
    ]);
  };

  const placeText =
    placeState === 'locating'
      ? t('save.placeLocating')
      : placeState === 'denied'
        ? t('save.placeDenied')
        : placeState === 'unavailable'
          ? t('save.placeUnknown')
          : placeName ?? (placeOn && rec.place ? `${rec.place.lat?.toFixed(2)}, ${rec.place.lon?.toFixed(2)}` : t('settings.locationHint'));

  return (
    <Sheet visible={!!rec} onClose={close}>
      {isNew && (
        <Txt v="caption" color={c.sub} style={{ marginBottom: space.md }}>
          ✓ {t('save.saved')}
        </Txt>
      )}
      <Player rec={rec} compact />
      <Txt v="heading" style={{ marginTop: space.xl, marginBottom: space.md }}>
        {t('save.howWasToday')}
      </Txt>
      <MoodPicker
        value={mood}
        onChange={async (m) => {
          setMood(m);
          await persist(repo.setMood(rec.id, m));
        }}
      />
      <TextInput
        value={word}
        onChangeText={setWord}
        placeholder={t('save.oneWord')}
        placeholderTextColor={c.faint}
        maxLength={40}
        returnKeyType="done"
        style={{ marginTop: space.lg, fontSize: 16, color: c.ink, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.line }}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.lg }}>
        <View style={{ flex: 1 }}>
          <Txt v="body">{t('save.addPlace')}</Txt>
          <Txt v="caption" color={placeState === 'denied' || placeState === 'unavailable' ? c.accent : c.sub} numberOfLines={1}>
            {placeText}
          </Txt>
        </View>
        <Switch value={placeOn} onValueChange={togglePlace} />
      </View>
      {placeState === 'denied' && <TextButton label={t('settings.openSettings')} onPress={() => Linking.openSettings()} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xl }}>
        {isNew ? <TextButton label={t('save.discard')} onPress={discard} color={c.danger} /> : <View />}
        <Button label={t('save.finish')} onPress={close} />
      </View>
    </Sheet>
  );
}

/** Small round secondary control with a caption, flanking the main button. */
function SideButton({ label, onPress, children }: { label: string; onPress(): void; children: ReactNode }) {
  const c = useTheme();
  return (
    <Tap onPress={onPress} haptic accessibilityRole="button" accessibilityLabel={label} style={{ alignItems: 'center', width: 64 }}>
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.line }}>
        {children}
      </View>
      <Txt v="caption" color={c.sub} style={{ marginTop: 6 }}>
        {label}
      </Txt>
    </Tap>
  );
}
