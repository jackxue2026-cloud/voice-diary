import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { monthGrid, parseDayKey, toDayKey, daysInMonth, type DayKey } from '../core/dates';
import { MOODS, type Mood, type Recording } from '../core/model';
import type { DaySummary } from '../core/repo';
import { useApp } from '../platform/AppContext';
import { useRecordingPlayer } from '../platform/player';
import { MoodDot, Tap, Txt } from './kit';
import { radius, space, useTheme } from './theme';

/**
 * The one big button, in the shape people already know from voice memos:
 * a ring with a solid center. The center is a circle when ready and morphs into
 * a rounded square (stop) while recording. Idle, only the ring breathes, gently.
 */
export function RecordButton({ state, onPress, label }: { state: 'idle' | 'recording' | 'paused'; level?: number; onPress(): void; label: string }) {
  const c = useTheme();
  const morph = useRef(new Animated.Value(state === 'idle' ? 0 : 1)).current;
  const breath = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(morph, { toValue: state === 'idle' ? 0 : 1, speed: 14, bounciness: 6, useNativeDriver: false }).start();
  }, [state]);

  useEffect(() => {
    if (state !== 'idle') {
      breath.stopAnimation();
      Animated.timing(breath, { toValue: 0, duration: 200, useNativeDriver: true }).start();
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration: 2400, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [state]);

  const RING = 112;
  const inner = morph.interpolate({ inputRange: [0, 1], outputRange: [88, 40] });
  const innerRadius = morph.interpolate({ inputRange: [0, 1], outputRange: [44, 10] });
  const halo = breath.interpolate({ inputRange: [0, 1], outputRange: [1, 1.22] });
  const haloOpacity = breath.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] });
  const scale = press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.93] });

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => Animated.spring(press, { toValue: 1, speed: 40, bounciness: 0, useNativeDriver: true }).start()}
      onPressOut={() => Animated.spring(press, { toValue: 0, speed: 20, bounciness: 8, useNativeDriver: true }).start()}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: RING * 1.6, height: RING * 1.6, alignItems: 'center', justifyContent: 'center' }}
    >
      {/* soft halo that breathes outward while waiting */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          width: RING,
          height: RING,
          borderRadius: RING / 2,
          borderWidth: 2,
          borderColor: c.accent,
          opacity: haloOpacity,
          transform: [{ scale: halo }],
        }}
      />
      <Animated.View
        style={{
          width: RING,
          height: RING,
          borderRadius: RING / 2,
          borderWidth: 4,
          borderColor: state === 'idle' ? c.line : c.accentSoft,
          backgroundColor: c.raised,
          alignItems: 'center',
          justifyContent: 'center',
          shadowColor: '#000',
          shadowOpacity: 0.08,
          shadowRadius: 14,
          shadowOffset: { width: 0, height: 6 },
          elevation: 3,
          transform: [{ scale }],
        }}
      >
        <Animated.View style={{ width: inner, height: inner, borderRadius: innerRadius, backgroundColor: c.accent }} />
      </Animated.View>
    </Pressable>
  );
}

/**
 * Your voice as a calm ribbon of bars scrolling right-to-left.
 * Rises quickly with sound, falls slowly, so it reads as speech, not noise.
 */
export function Waveform({ level, active, bars = 44 }: { level: number; active: boolean; bars?: number }) {
  const c = useTheme();
  const [hist, setHist] = useState<number[]>(() => Array(bars).fill(0));
  const smooth = useRef(0);
  const latest = useRef(level);
  latest.current = level;

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      const target = Math.pow(Math.max(0, Math.min(1, latest.current)), 1.3);
      // fast attack, slow release
      smooth.current = target > smooth.current ? smooth.current + (target - smooth.current) * 0.7 : smooth.current + (target - smooth.current) * 0.25;
      setHist((h) => [...h.slice(1), smooth.current]);
    }, 90);
    return () => clearInterval(id);
  }, [active]);

  const H = 64;
  return (
    <View style={{ height: H, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, opacity: active ? 1 : 0.45 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {hist.map((v, i) => {
        const fade = Math.min(1, (i + 1) / (bars * 0.35)); // older bars fade out on the left
        const h = 4 + v * (H - 4);
        return <View key={i} style={{ width: 3, height: h, borderRadius: 1.5, backgroundColor: c.accent, opacity: 0.25 + 0.75 * fade }} />;
      })}
    </View>
  );
}

/** Small red dot that pulses while recording. */
export function LiveDot({ active }: { active: boolean }) {
  const c = useTheme();
  const o = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!active) {
      o.stopAnimation();
      o.setValue(0.35);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(o, { toValue: 0.25, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(o, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active]);
  return <Animated.View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent, opacity: o }} />;
}

export function MoodPicker({ value, onChange, size = 40 }: { value: Mood | null; onChange(m: Mood | null): void; size?: number }) {
  const c = useTheme();
  const { t } = useApp();
  return (
    <View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {MOODS.map((m) => {
          const on = value === m;
          return (
            <Tap
              key={m}
              haptic
              onPress={() => onChange(on ? null : m)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={t(`mood.${m}`)}
              style={{ alignItems: 'center', width: size + 20 }}
            >
              <View
                style={{
                  width: size + 8,
                  height: size + 8,
                  borderRadius: (size + 8) / 2,
                  borderWidth: 2,
                  borderColor: on ? c.ink : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.mood[m], opacity: value && !on ? 0.45 : 1 }} />
              </View>
              <Txt v="caption" color={on ? c.ink : c.sub} style={{ marginTop: 4 }}>
                {t(`mood.${m}`)}
              </Txt>
            </Tap>
          );
        })}
      </View>
    </View>
  );
}

export function PlayButton({ playing, onPress, size = 52 }: { playing: boolean; onPress(): void; size?: number }) {
  const c = useTheme();
  const { t } = useApp();
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={playing ? t('player.pause') : t('player.play')}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center' }}>
        {playing ? (
          <View style={{ flexDirection: 'row', gap: size * 0.12 }}>
            <View style={{ width: size * 0.1, height: size * 0.34, backgroundColor: c.bg, borderRadius: 2 }} />
            <View style={{ width: size * 0.1, height: size * 0.34, backgroundColor: c.bg, borderRadius: 2 }} />
          </View>
        ) : (
          <View
            style={{
              marginLeft: size * 0.06,
              width: 0,
              height: 0,
              borderTopWidth: size * 0.17,
              borderBottomWidth: size * 0.17,
              borderLeftWidth: size * 0.28,
              borderTopColor: 'transparent',
              borderBottomColor: 'transparent',
              borderLeftColor: c.bg,
            }}
          />
        )}
      </View>
    </Tap>
  );
}

/** Play button + scrubbable progress + times + speed. */
export function Player({ rec, compact }: { rec: Recording; compact?: boolean }) {
  const c = useTheme();
  const { fmt, t } = useApp();
  const p = useRecordingPlayer(rec);
  const [w, setW] = useState(1);
  if (p.missing) {
    return (
      <Txt v="caption" color={c.danger}>
        {t('day.missingAudio')}
      </Txt>
    );
  }
  const frac = p.duration ? Math.min(1, p.position / p.duration) : 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
      <PlayButton playing={p.playing} onPress={p.toggle} size={compact ? 40 : 52} />
      <View style={{ flex: 1 }}>
        <Pressable
          onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
          onPress={(e) => p.seek((e.nativeEvent.locationX / w) * p.duration)}
          hitSlop={{ top: 14, bottom: 14 }}
          accessibilityRole="adjustable"
          accessibilityLabel={`${fmt.duration(p.position)} / ${fmt.duration(p.duration)}`}
          style={{ height: 20, justifyContent: 'center' }}
        >
          <View style={{ height: 4, borderRadius: 2, backgroundColor: c.line }}>
            <View style={{ width: `${frac * 100}%`, height: 4, borderRadius: 2, backgroundColor: c.ink }} />
          </View>
        </Pressable>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt v="caption" color={c.sub} style={{ fontVariant: ['tabular-nums'] }}>
            {fmt.duration(p.position)}
          </Txt>
          <Txt v="caption" color={c.sub} style={{ fontVariant: ['tabular-nums'] }}>
            {fmt.duration(p.duration)}
          </Txt>
        </View>
      </View>
      {!compact && (
        <Tap onPress={p.cycleRate} accessibilityRole="button" style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line }}>
          <Txt v="caption" color={c.sub}>
            {t('player.speed', { rate: p.rate })}
          </Txt>
        </Tap>
      )}
    </View>
  );
}

/** Mood dot + place line used in cards and rows. */
export function Meta({ rec }: { rec: Recording }) {
  const c = useTheme();
  const { t } = useApp();
  const bits: string[] = [];
  if (rec.mood) bits.push(rec.moodWord ? `${t(`mood.${rec.mood}`)} · ${rec.moodWord}` : t(`mood.${rec.mood}`));
  else if (rec.moodWord) bits.push(rec.moodWord);
  if (rec.place?.name) bits.push(rec.place.name);
  if (!bits.length) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {rec.mood ? <MoodDot color={c.mood[rec.mood]} /> : null}
      <Txt v="caption" color={c.sub} numberOfLines={1} style={{ flexShrink: 1 }}>
        {bits.join(' · ')}
      </Txt>
    </View>
  );
}

/** A year at a glance: 12 rows × up to 31 days, each cell the day's mood color. */
export function YearGrid({ year, days, onMonth, today }: { year: number; days: Map<DayKey, DaySummary>; onMonth(m: number): void; today: DayKey }) {
  const c = useTheme();
  const { fmt } = useApp();
  const [w, setW] = useState(0);
  const labelW = 34;
  const gap = 2;
  const cell = w ? Math.floor((w - labelW - gap * 30) / 31) : 0;
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {cell > 0 &&
        Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
          const n = daysInMonth(year, m);
          const future = toDayKey(year, m, 1) > today;
          return (
            <Tap key={m} onPress={() => onMonth(m)} disabled={future} accessibilityRole="button" accessibilityLabel={fmt.month(year, m)} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 3 }}>
              <Txt v="caption" color={c.sub} style={{ width: labelW, fontSize: 11 }}>
                {fmt.monthShort(m)}
              </Txt>
              <View style={{ flexDirection: 'row', gap }}>
                {Array.from({ length: n }, (_, d) => {
                  const key = toDayKey(year, m, d + 1);
                  const s = days.get(key);
                  const bg = s ? (s.mood ? c.mood[s.mood] : c.noMood) : key > today ? 'transparent' : c.empty;
                  return <View key={d} style={{ width: cell, height: cell, borderRadius: cell / 3, backgroundColor: bg }} />;
                })}
              </View>
            </Tap>
          );
        })}
    </View>
  );
}

export function MonthCalendar({ year, month, days, today, onDay }: { year: number; month: number; days: Map<DayKey, DaySummary>; today: DayKey; onDay(d: DayKey): void }) {
  const c = useTheme();
  const { fmt, firstWeekday } = useApp();
  const weeks = monthGrid(year, month, firstWeekday);
  return (
    <View>
      <View style={{ flexDirection: 'row', marginBottom: space.sm }}>
        {fmt.weekdayInitials(firstWeekday).map((w, i) => (
          <Txt key={i} v="caption" color={c.faint} style={{ flex: 1, textAlign: 'center' }}>
            {w}
          </Txt>
        ))}
      </View>
      {weeks.map((wk, i) => (
        <View key={i} style={{ flexDirection: 'row' }}>
          {wk.map((d, j) => {
            if (!d) return <View key={j} style={{ flex: 1, aspectRatio: 1 }} />;
            const s = days.get(d);
            const isToday = d === today;
            const dayNum = parseDayKey(d).day;
            const future = d > today;
            return (
              <Tap key={j} disabled={future} onPress={() => onDay(d)} accessibilityRole="button" accessibilityLabel={fmt.dayLong(d)} style={{ flex: 1, aspectRatio: 1, padding: 3 }}>
                <View
                  style={{
                    flex: 1,
                    borderRadius: 999,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: s ? (s.mood ? c.mood[s.mood] : c.noMood) : 'transparent',
                    borderWidth: isToday ? 1.5 : 0,
                    borderColor: c.ink,
                  }}
                >
                  <Txt v="body" color={s ? (s.mood ? c.onMood[s.mood] : '#FFFFFF') : future ? c.faint : c.sub} style={{ fontWeight: s ? '600' : '400', fontSize: 15 }}>
                    {dayNum}
                  </Txt>
                </View>
              </Tap>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** List row for a recording (search results, month list, trash). */
export function RecRow({ rec, onPress, right, sub, withinMonth }: { rec: Recording; onPress?(): void; right?: ReactNode; sub?: string; withinMonth?: boolean }) {
  const c = useTheme();
  const { fmt } = useApp();
  return (
    <Tap onPress={onPress} disabled={!onPress} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, gap: space.md }}>
      <View style={{ width: 10, height: 36, borderRadius: 5, backgroundColor: rec.mood ? c.mood[rec.mood] : c.noMood }} />
      <View style={{ flex: 1 }}>
        <Txt v="body">{withinMonth ? `${fmt.monthDay(rec.day)}  ${fmt.weekday(rec.day)}` : fmt.dayShort(rec.day)}</Txt>
        <Txt v="caption" color={c.sub} numberOfLines={1}>
          {[fmt.duration(rec.durationMs), rec.moodWord, rec.place?.name, sub].filter(Boolean).join(' · ')}
        </Txt>
      </View>
      {right}
    </Tap>
  );
}
