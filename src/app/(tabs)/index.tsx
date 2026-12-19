import * as Haptics from 'expo-haptics';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, AppState, Linking, ScrollView, StyleSheet, Switch, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { holdCenterY } from '../../ui/holdLayout';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { addDays, dayKeyAt, isLateNight, onThisDayCandidates, parseDayKey, yearsBetween } from '../../core/dates';
import { writeSidecars } from '../../core/library';
import { MAX_PER_DAY, type Mood, type Recording } from '../../core/model';
import { useApp } from '../../platform/AppContext';
import { capturePlace } from '../../platform/location';
import { ensureMic, LOW_WARN_BYTES, useDiaryRecorder } from '../../platform/recorder';
import { stopAllPlayback } from '../../platform/playback';
import { Paths } from 'expo-file-system';
import { setImmersive } from '../../ui/chrome';
import { CloseIcon, MicIcon, MoodFace, PauseIcon } from '../../ui/icons';
import { Button, Sheet, Tap, TextButton, Toast, Txt } from '../../ui/kit';
import { HOLD_BOX, HOLD_SIZE, HoldButton, LiveDot, MiniPlayer, MoodPicker, VoiceThread, type HoldMode } from '../../ui/parts';
import { DARK, radius, space, useTheme } from '../../ui/theme';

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

const TAB_BAR = 84;

export default function Today() {
  const c = useTheme();
  const app = useApp();
  const { t, fmt, repo, dataVersion, changed, notice, setNotice, fs } = app;
  const now = useToday();
  const today = dayKeyAt(now);
  const lateNight = isLateNight(now);
  const yesterday = addDays(today, -1);
  const [asYesterday, setAsYesterday] = useState(false);
  const rec = useDiaryRecorder(fs, repo, changed);
  const [saved, setSaved] = useState<Recording | null>(null);
  const [problem, setProblem] = useState<'denied' | 'nospace' | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  /** Swipe-to-delete, like Voice Memos: no confirmation, it goes to Recently Deleted. */
  const removeClip = async (r: Recording, redo = false) => {
    await writeSidecars(fs, repo.remove(r.id));
    changed();
    setToast(t(redo ? 'today.redoReady' : 'today.deleted'));
  };
  const [holding, setHolding] = useState(false);
  const [listTop, setListTop] = useState<number | null>(null);
  const [listH, setListH] = useState<number | null>(null);
  const [locked, setLocked] = useState(false);
  const [cancelArmed, setCancelArmed] = useState(false);
  const starting = useRef<Promise<unknown> | null>(null);
  const releasedEarly = useRef<null | 'save' | 'cancel'>(null);
  const { height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!lateNight) setAsYesterday(false);
  }, [lateNight]);

  const targetDay = lateNight && asYesterday ? yesterday : today;
  const todays = useMemo(() => repo.mains(targetDay), [repo, targetDay, dataVersion]);
  const full = todays.length >= MAX_PER_DAY;
  const dayMood = useMemo(() => repo.dayMood(targetDay), [repo, targetDay, dataVersion]);
  const [moodSheet, setMoodSheet] = useState(false);
  const memory = useMemo(() => {
    const first = repo.stats().firstDay;
    if (!first) return null;
    const hit = repo.mainsForDays(onThisDayCandidates(today, parseDayKey(first).year))[0];
    return hit ? repo.mains(hit.day) : null;
  }, [repo, today, dataVersion]);

  const active = holding || locked || rec.status !== 'idle';
  useEffect(() => setImmersive(active), [active]);
  useEffect(() => () => setImmersive(false), []);
  const dark = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(dark, { toValue: active ? 1 : 0, duration: active ? 180 : 320, useNativeDriver: true }).start();
  }, [active]);

  const lowSpace = rec.status === 'idle' && Paths.availableDiskSpace < LOW_WARN_BYTES;

  const finish = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    const r = await rec.finish();
    setLocked(false);
    if (r === 'too-short') setToast(t('today.holdTooShort'));
    else if (r) setSaved(r);
  };

  // If the app leaves the foreground while a finger is still on the button (call, Control Center,
  // home swipe), iOS may never deliver the touch release. Treat it as letting go: keep what was said.
  const holdRef = useRef({ holding: false, locked: false, end: (_: boolean) => {} });
  holdRef.current.holding = holding;
  holdRef.current.locked = locked;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s: string) => {
      const h = holdRef.current;
      if (s !== 'active' && h.holding && !h.locked) h.end(false);
    });
    return () => sub.remove();
  }, []);

  const onHoldStart = async () => {
    if (starting.current) return;
    stopAllPlayback();
    setProblem(null);
    setHolding(true);
    releasedEarly.current = null;
    const run = (async () => {
      const mic = await ensureMic();
      if (mic !== 'granted') {
        setHolding(false);
        if (mic === 'denied') setProblem('denied');
        else setToast(t('today.holdAgain'));
        return;
      }
      const r = await rec.start(lateNight && asYesterday);
      if (r !== 'ok') {
        setHolding(false);
        if (r === 'denied') setProblem('denied');
        else if (r === 'nospace') setProblem('nospace');
        else setToast(t('common.tryAgain'));
        return;
      }
      // Let go while we were still starting?
      if (releasedEarly.current === 'cancel') await rec.cancel();
      else if (releasedEarly.current === 'save') await finish();
    })();
    starting.current = run;
    await run;
    starting.current = null;
  };

  const onHoldEnd = async (cancelled: boolean) => {
    setHolding(false);
    setCancelArmed(false);
    if (starting.current) {
      releasedEarly.current = cancelled ? 'cancel' : 'save';
      return;
    }
    if (rec.status === 'idle') return;
    if (cancelled) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      await rec.cancel();
    } else await finish();
  };
  holdRef.current.end = onHoldEnd;

  const onLock = () => {
    setLocked(true);
    setHolding(false);
  };

  const cancelLocked = () => {
    Alert.alert(t('today.cancelConfirmTitle'), t('today.cancelConfirmBody'), [
      { text: t('today.keepRecording'), style: 'cancel' },
      {
        text: t('today.cancelConfirmOk'),
        style: 'destructive',
        onPress: async () => {
          await rec.cancel();
          setLocked(false);
        },
      },
    ]);
  };

  const mode: HoldMode = locked ? (rec.status === 'paused' ? 'paused' : 'locked') : holding || rec.status === 'recording' || rec.status === 'starting' ? 'holding' : 'idle';
  const showButton = active || !full;

  // The button never moves while your finger is on it, so it sits at the same spot in every state.
  const usable = H - insets.top;
  const cy = holdCenterY({ H, top: insets.top, tabBar: TAB_BAR, holdSize: HOLD_SIZE, listTop, listH });
  const captionTop = cy + HOLD_SIZE / 2 + 36;
  const tabTop = H - TAB_BAR;
  const cardRoom = tabTop - (captionTop + 64) - 16;
  // On short screens (iPhone SE) the clip list would run under the button; cap it and let it scroll.
  const listMax = listTop == null ? undefined : Math.max(72, cy - HOLD_SIZE / 2 - 20 - listTop);
  const fg = active ? DARK.ink : c.ink;
  const sub = active ? DARK.sub : c.sub;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={active ? 'light' : 'auto'} />
      <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: H, backgroundColor: '#07070A', opacity: dark }}>
        {/* a deep red glow rising from behind the button */}
        <Svg width="100%" height={H}>
          <Defs>
            <RadialGradient id="bgGlow" cx="50%" cy={`${Math.round((cy / H) * 100)}%`} rx="85%" ry="55%">
              <Stop offset="0" stopColor="#3A0B10" />
              <Stop offset="0.45" stopColor="#14070A" />
              <Stop offset="1" stopColor="#07070A" />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height={H} fill="url(#bgGlow)" />
        </Svg>
      </Animated.View>

      {/* header */}
      <View style={{ paddingTop: insets.top + 18, paddingHorizontal: space.xl }}>
        {active ? (
          <View style={{ alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <LiveDot active={rec.status === 'recording'} />
              <Txt v="label" color={rec.status === 'paused' ? DARK.sub : '#FF6B62'}>
                {rec.status === 'paused' ? t('today.paused') : todays.length ? t('today.recordingNth', { n: todays.length + 1 }) : t('today.recording')}
              </Txt>
            </View>
            <Txt v="timer" color={DARK.ink} style={{ fontSize: 76, marginTop: 4 }} accessibilityLiveRegion="polite">
              {fmt.duration(rec.elapsedMs)}
            </Txt>
            {(rec.interrupted || rec.stoppedForSpace) && (
              <Txt v="caption" color="#FF6B62" style={{ textAlign: 'center', marginTop: 6 }}>
                {rec.stoppedForSpace ? t('today.noSpaceDuring') : t('today.interrupted')}
              </Txt>
            )}
          </View>
        ) : (
          <>
            <Txt v="label" color={c.sub}>
              {fmt.monthDay(targetDay)} · {fmt.weekday(targetDay)}
            </Txt>
            <Txt v="large" style={{ marginTop: 6 }}>
              {full ? t('today.headlineFull') : todays.length ? t('today.headlineSome', { count: todays.length }) : t('today.headlineEmpty')}
            </Txt>
            {todays.length > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 }}>
                {Array.from({ length: MAX_PER_DAY }, (_, i) => (
                  <View key={i} style={{ width: i < todays.length ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: i < todays.length ? c.ink : c.line }} />
                ))}
                <Txt v="caption" color={c.sub} style={{ marginLeft: 6, flex: 1 }} numberOfLines={1}>
                  {full ? t('today.full') : t('today.left', { count: MAX_PER_DAY - todays.length })}
                </Txt>
                <Tap onPress={() => setMoodSheet(true)} haptic accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: c.surface }}>
                  {dayMood.mood ? <MoodFace mood={dayMood.mood} size={18} /> : null}
                  <Txt v="caption" style={{ fontWeight: '500' }} numberOfLines={1}>
                    {dayMood.mood || dayMood.word ? [dayMood.mood ? t(`mood.${dayMood.mood}`) : null, dayMood.word].filter(Boolean).join(' · ') : t('today.addMood')}
                  </Txt>
                </Tap>
              </View>
            )}
          </>
        )}
      </View>

      {/* today's recordings so far */}
      {!active && todays.length > 0 && (
        <View
          onLayout={(e) => setListTop(e.nativeEvent.layout.y)}
          style={{ marginHorizontal: space.lg, marginTop: space.lg, maxHeight: showButton ? listMax : undefined }}
        >
          <ScrollView bounces={false} showsVerticalScrollIndicator={false} scrollEnabled={showButton} onContentSizeChange={(_, h) => setListH(h)}>
          <VoiceThread
            recs={todays}
            actions={(r) => [
              { label: t('today.redo'), color: '#8E8E93', onPress: () => removeClip(r, true) },
              { label: t('today.remove'), color: c.danger, onPress: () => removeClip(r) },
            ]}
          />
          </ScrollView>
          {showButton && listMax != null && listH != null && listH > listMax && (
            <Svg pointerEvents="none" width="100%" height={28} style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
              <Defs>
                <LinearGradient id="listFade" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={c.bg} stopOpacity={0} />
                  <Stop offset="1" stopColor={c.bg} stopOpacity={1} />
                </LinearGradient>
              </Defs>
              <Rect width="100%" height={28} fill="url(#listFade)" />
            </Svg>
          )}
        </View>
      )}

      {/* the button */}
      {showButton && (
        <View style={{ position: 'absolute', left: 0, right: 0, top: cy - HOLD_BOX / 2, alignItems: 'center' }} pointerEvents="box-none">
          <HoldButton
            mode={mode}
            level={rec.level}
            label={t('today.holdToTalk')}
            lockLabel={t('today.slideToLock')}
            onHoldStart={onHoldStart}
            onHoldEnd={onHoldEnd}
            onLock={onLock}
            onTap={finish}
            onCancelArmed={setCancelArmed}
          />
        </View>
      )}

      {/* captions under the button */}
      <View style={{ position: 'absolute', left: space.xl, right: space.xl, top: showButton ? captionTop : cy + 40, alignItems: 'center' }} pointerEvents="box-none">
        {!showButton ? null : mode === 'idle' ? (
          <>
            <Txt v="heading">{todays.length ? t('today.holdMore') : t('today.holdToTalk')}</Txt>
            <Txt v="caption" color={c.sub} style={{ marginTop: 6 }}>
              {t('today.holdHint')}
            </Txt>
          </>
        ) : mode === 'holding' ? null : (
          <>
            <Txt v="caption" color={DARK.sub}>{t('today.lockedHint')}</Txt>
            <View style={{ flexDirection: 'row', gap: 56, marginTop: space.lg }}>
              <RoundButton label={t('today.cancel')} onPress={cancelLocked}>
                <CloseIcon color={DARK.ink} />
              </RoundButton>
              <RoundButton label={rec.status === 'paused' ? t('today.resume') : t('today.pause')} onPress={rec.status === 'paused' ? rec.resume : rec.pause}>
                {rec.status === 'paused' ? <MicIcon color={DARK.ink} size={20} strokeWidth={2} filled /> : <PauseIcon color={DARK.ink} size={18} />}
              </RoundButton>
            </View>
          </>
        )}

        {!active && lateNight && (!todays.length || asYesterday) && (
          <Tap
            onPress={() => setAsYesterday((v) => !v)}
            accessibilityRole="switch"
            accessibilityState={{ checked: asYesterday }}
            style={{ marginTop: space.lg, paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: asYesterday ? c.ink : c.surface }}
          >
            <Txt v="caption" color={asYesterday ? c.bg : c.sub}>
              {t('today.lateNight')} · {t('today.countAsYesterday', { date: fmt.monthDay(yesterday) })}
            </Txt>
          </Tap>
        )}
        {problem && (
          <View style={{ marginTop: space.md, alignItems: 'center' }}>
            <Txt v="caption" color={c.danger} style={{ textAlign: 'center' }}>
              {problem === 'denied' ? t('permission.micDenied') : t('today.noSpace')}
            </Txt>
            {problem === 'denied' && <TextButton label={t('settings.openSettings')} onPress={() => Linking.openSettings()} color={c.ink} bold />}
          </View>
        )}
        {lowSpace && !problem && (
          <Txt v="caption" color={c.danger} style={{ marginTop: space.md, textAlign: 'center' }}>
            {t('today.lowSpace')}
          </Txt>
        )}
      </View>

      {/* while holding: what letting go will do */}
      {mode === 'holding' && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 26, alignItems: 'center' }}>
          <Txt v="label" color={cancelArmed ? '#FF6B62' : '#C6C7CD'}>
            {cancelArmed ? t('today.releaseToCancel') : `${t('today.releaseToSave')}   ·   `}
            {!cancelArmed && <Txt v="label" color={DARK.sub}>{t('today.slideToCancel')}</Txt>}
          </Txt>
        </View>
      )}

      {/* a year ago today */}
      {!active && memory && !problem && cardRoom >= 96 && todays.length < 2 && (
        <Tap onPress={() => router.push(`/day/${memory[0].day}`)} style={{ position: 'absolute', left: space.lg, right: space.lg, bottom: 16, backgroundColor: c.surface, borderRadius: radius.lg, padding: 16, paddingLeft: 18 }}>
          <MiniPlayer
            recs={memory}
            header={
              <Txt v="small" color={c.sub} style={{ fontWeight: '600' }} numberOfLines={1}>
                {t('today.onThisDay', { count: Math.max(1, yearsBetween(memory[0].day, today)) })} · {fmt.dayShort(memory[0].day)}
              </Txt>
            }
            footer={
              <Txt v="small" color={c.sub} numberOfLines={1}>
                {[fmt.duration(memory.reduce((n, r) => n + r.durationMs, 0)), memory.length > 1 ? t('day.clips', { count: memory.length, total: '' }).replace(/ · .*$/, '') : null, memory.find((r) => r.mood)?.mood ? t(`mood.${memory.find((r) => r.mood)!.mood}`) : null, memory.find((r) => r.place)?.place?.name]
                  .filter(Boolean)
                  .join(' · ')}
              </Txt>
            }
          />
        </Tap>
      )}

      <SaveSheet rec={saved} onClose={(msg) => { setSaved(null); if (msg) setToast(msg); }} />
      <DayMoodSheet day={moodSheet ? targetDay : null} onClose={() => setMoodSheet(false)} />
      <Toast text={toast ?? notice} onDone={() => (toast ? setToast(null) : setNotice(null))} />
    </View>
  );
}

/** Today's mood: one choice for the whole day, however many recordings it has. */
function DayMoodSheet({ day, onClose }: { day: string | null; onClose(): void }) {
  const c = useTheme();
  const { t, repo, fs, changed } = useApp();
  const [mood, setMood] = useState<Mood | null>(null);
  const [word, setWord] = useState('');
  useEffect(() => {
    if (!day) return;
    const dm = repo.dayMood(day);
    setMood(dm.mood);
    setWord(dm.word ?? '');
  }, [day]);
  if (!day) return null;
  const save = async (m: Mood | null, w?: string) => {
    await writeSidecars(fs, repo.setDayMood(day, m, w));
    changed();
  };
  const close = async () => {
    if (word.trim() !== (repo.dayMood(day).word ?? '')) await save(mood, word);
    onClose();
  };
  return (
    <Sheet visible onClose={close}>
      <Txt v="heading" style={{ marginBottom: space.md }}>
        {t('save.howWasToday')}
      </Txt>
      <MoodPicker
        value={mood}
        onChange={(m) => {
          setMood(m);
          save(m);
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
      <View style={{ alignItems: 'flex-end', marginTop: space.xl }}>
        <Button label={t('save.finish')} onPress={close} />
      </View>
    </Sheet>
  );
}

function RoundButton({ label, onPress, children }: { label: string; onPress(): void; children: React.ReactNode }) {
  return (
    <Tap onPress={onPress} haptic accessibilityRole="button" accessibilityLabel={label} style={{ alignItems: 'center' }}>
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' }}>{children}</View>
      <Txt v="small" color={DARK.sub} style={{ marginTop: 6 }}>
        {label}
      </Txt>
    </Tap>
  );
}

/** After saving: optional mood, word and place. Everything is already saved; this only adds detail. */
function SaveSheet({ rec, onClose }: { rec: Recording | null; onClose(msg?: string): void }) {
  const c = useTheme();
  const { t, repo, fs, changed } = useApp();
  const [mood, setMood] = useState<Mood | null>(null);
  const [word, setWord] = useState('');
  const [placeOn, setPlaceOn] = useState(false);
  const [placeState, setPlaceState] = useState<'idle' | 'locating' | 'done' | 'denied' | 'unavailable'>('idle');
  const [placeName, setPlaceName] = useState<string | null>(null);
  const isNew = rec ? Date.now() - rec.updatedAt < 60_000 : false;
  // Mood is per day: only ask when today doesn't have one yet.
  const [askMood, setAskMood] = useState(true);

  useEffect(() => {
    if (!rec) return;
    const dm = repo.dayMood(rec.day);
    setAskMood(!dm.mood && !dm.word);
    setMood(dm.mood);
    setWord(dm.word ?? '');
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
    if (askMood && w !== (repo.dayMood(rec.day).word ?? '')) await persist(repo.setDayMood(rec.day, mood, w));
    onClose();
  };

  /** Just recorded and not happy with it: drop it (to Recently Deleted) and go straight back to the button. */
  const redo = async () => {
    await persist(repo.discardTake(rec.id));
    onClose(t('today.redoReady'));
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
      <MiniPlayer rec={rec} />
      {askMood ? (
        <>
          <Txt v="heading" style={{ marginTop: space.xl, marginBottom: space.md }}>
            {t('save.howWasToday')}
          </Txt>
          <MoodPicker
            value={mood}
            onChange={async (m) => {
              setMood(m);
              await persist(repo.setDayMood(rec.day, m));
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
        </>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: space.lg }}>
          {mood ? <MoodFace mood={mood} size={18} /> : null}
          <Txt v="caption" color={c.sub}>
            {t('save.moodKept', { mood: [mood ? t(`mood.${mood}`) : null, word || null].filter(Boolean).join(' · ') })}
          </Txt>
        </View>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.lg }}>
        <View style={{ flex: 1 }}>
          <Txt v="body">{t('save.addPlace')}</Txt>
          <Txt v="caption" color={placeState === 'denied' || placeState === 'unavailable' ? c.danger : c.sub} numberOfLines={1}>
            {placeText}
          </Txt>
        </View>
        <Switch value={placeOn} onValueChange={togglePlace} />
      </View>
      {placeState === 'denied' && <TextButton label={t('settings.openSettings')} onPress={() => Linking.openSettings()} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.xl }}>
        {isNew ? <Button kind="quiet" label={t('save.redo')} onPress={redo} /> : <View />}
        <Button label={t('save.finish')} onPress={close} />
      </View>
    </Sheet>
  );
}

