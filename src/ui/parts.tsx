import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Haptics from 'expo-haptics';
import { AccessibilityActionEvent, Animated, Easing, PanResponder, StyleSheet, View } from 'react-native';
import { monthGrid, parseDayKey, toDayKey, daysInMonth, type DayKey } from '../core/dates';
import { MOODS, type Mood, type Recording } from '../core/model';
import { peaksFor } from '../core/peaks';
import type { DaySummary } from '../core/repo';
import { useApp } from '../platform/AppContext';
import { useRecordingPlayer } from '../platform/player';
import Svg, { Circle, Defs, Line, LinearGradient, RadialGradient, Stop } from 'react-native-svg';
import { LockIcon, MicIcon, MoodFace, PauseIcon, PlayIcon, SkipIcon } from './icons';
import { Tap, Txt } from './kit';
import { DARK, radius, space, useTheme } from './theme';

export type HoldMode = 'idle' | 'holding' | 'locked' | 'paused';

const LOCK_DISTANCE = 90;
const CANCEL_DISTANCE = 110;
export const HOLD_SIZE = 124;
export const HOLD_BOX = 300;

/**
 * Press and hold to talk; release to save.
 * While held: the button swells with your voice and rings ripple outward.
 * Slide up to the lock to keep recording hands-free; slide left to throw the take away.
 */
export function HoldButton({
  mode,
  level,
  label,
  lockLabel,
  onHoldStart,
  onHoldEnd,
  onLock,
  onTap,
  onCancelArmed,
}: {
  mode: HoldMode;
  level: number;
  label: string;
  lockLabel: string;
  onHoldStart(): void;
  /** cancelled = the finger was slid left past the cancel point before letting go */
  onHoldEnd(cancelled: boolean): void;
  onLock(): void;
  onTap(): void;
  onCancelArmed(armed: boolean): void;
}) {
  const c = useTheme();
  const press = useRef(new Animated.Value(0)).current; // 0 rest → 1 held
  const lift = useRef(new Animated.Value(0)).current; // 0..1 toward the lock
  const slide = useRef(new Animated.Value(0)).current; // px, ≤ 0
  const lvl = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;
  const ripple = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const locked = useRef(false);
  const armed = useRef(false);
  const cb = useRef({ onHoldStart, onHoldEnd, onLock, onTap, onCancelArmed });
  cb.current = { onHoldStart, onHoldEnd, onLock, onTap, onCancelArmed };

  const live = mode === 'holding' || mode === 'locked';

  useEffect(() => {
    Animated.spring(press, { toValue: mode === 'holding' ? 1 : 0, speed: 20, bounciness: mode === 'holding' ? 7 : 3, useNativeDriver: true }).start();
    if (mode !== 'holding') {
      Animated.parallel([
        Animated.timing(lift, { toValue: 0, duration: 180, useNativeDriver: true }),
        Animated.spring(slide, { toValue: 0, speed: 18, bounciness: 4, useNativeDriver: true }),
      ]).start();
    }
  }, [mode]);

  useEffect(() => {
    Animated.timing(lvl, { toValue: live ? level : 0, duration: 100, useNativeDriver: true }).start();
  }, [level, live]);

  // Idle: a slow breath around the button, so it reads as "press me".
  useEffect(() => {
    if (mode !== 'idle') return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [mode]);

  // Recording: three rings ripple outward, staggered.
  useEffect(() => {
    if (!live) {
      ripple.forEach((r) => {
        r.stopAnimation();
        r.setValue(0);
      });
      return;
    }
    const loops = ripple.map((r, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 700),
          Animated.timing(r, { toValue: 1, duration: 2100, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(r, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [live]);

  const setArmed = (v: boolean) => {
    if (armed.current === v) return;
    armed.current = v;
    if (v) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    cb.current.onCancelArmed(v);
  };

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        const m = modeRef.current;
        if (m === 'locked' || m === 'paused') return; // a tap on the stop button
        locked.current = false;
        armed.current = false;
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        cb.current.onHoldStart();
      },
      onPanResponderMove: (_, g) => {
        if (modeRef.current !== 'holding' || locked.current) return;
        const up = Math.max(0, Math.min(1, -g.dy / LOCK_DISTANCE));
        const left = Math.min(0, Math.max(-CANCEL_DISTANCE * 1.3, g.dx));
        // Whichever direction dominates wins, so a sloppy slide doesn't do both.
        if (-g.dx > -g.dy) {
          lift.setValue(0);
          slide.setValue(left);
          setArmed(-left >= CANCEL_DISTANCE);
        } else {
          slide.setValue(0);
          setArmed(false);
          lift.setValue(up);
          if (up >= 1) {
            locked.current = true;
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            cb.current.onLock();
          }
        }
      },
      onPanResponderRelease: () => {
        const m = modeRef.current;
        if (m === 'locked' || m === 'paused') {
          if (!locked.current) cb.current.onTap();
          locked.current = false;
          return;
        }
        if (!locked.current) cb.current.onHoldEnd(armed.current);
        locked.current = false;
        setArmed(false);
      },
      onPanResponderTerminate: () => {
        if (!locked.current && modeRef.current === 'holding') cb.current.onHoldEnd(armed.current);
        locked.current = false;
        setArmed(false);
      },
    }),
  ).current;

  const scale = Animated.add(press.interpolate({ inputRange: [0, 1], outputRange: [1, 1.07] }), Animated.multiply(lvl, 0.1));
  const liftY = lift.interpolate({ inputRange: [0, 1], outputRange: [0, -LOCK_DISTANCE * 0.45] });
  const stop = mode === 'locked' || mode === 'paused';

  return (
    <View style={{ width: HOLD_BOX, height: HOLD_BOX, alignItems: 'center', justifyContent: 'center' }}>
      {/* idle halo */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          width: 184,
          height: 184,
          borderRadius: 92,
          backgroundColor: c.rec,
          opacity: Animated.multiply(breathe.interpolate({ inputRange: [0, 1], outputRange: [0.05, 0.09] }), press.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })),
          transform: [{ scale: breathe.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.02] }) }],
        }}
      />
      <Animated.View pointerEvents="none" style={{ position: 'absolute', width: HOLD_BOX, height: HOLD_BOX, transform: [{ translateX: slide }] }}>
        <RadialWave level={level} active={live} />
      </Animated.View>
      {ripple.map((r, i) => (
        <Animated.View
          key={i}
          pointerEvents="none"
          style={{
            position: 'absolute',
            width: HOLD_SIZE,
            height: HOLD_SIZE,
            borderRadius: HOLD_SIZE / 2,
            borderWidth: 1.5,
            borderColor: c.rec,
            backgroundColor: c.rec,
            opacity: r.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.14, 0] }),
            transform: [{ translateX: slide }, { scale: Animated.add(r.interpolate({ inputRange: [0, 1], outputRange: [1, 2.3] }), Animated.multiply(lvl, 0.3)) }],
          }}
        />
      ))}

      {/* lock target, appears above the button while holding */}
      <Animated.View
        pointerEvents="none"
        style={{ position: 'absolute', top: -122, alignItems: 'center', opacity: mode === 'holding' ? press : 0, transform: [{ translateY: press.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] }}
      >
        <View style={{ width: 52, height: 92, borderRadius: 26, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', paddingTop: 14 }}>
          <Animated.View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 92, backgroundColor: 'rgba(255,255,255,0.16)', transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [92, 0] }) }] }} />
          <LockIcon color="#FFFFFF" size={20} />
          <Animated.View style={{ marginTop: 16, opacity: lift.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }) }}>
            <Txt v="small" color="rgba(255,255,255,0.6)">︿</Txt>
          </Animated.View>
        </View>
        <Txt v="small" color={DARK.sub} style={{ marginTop: 8 }}>
          {lockLabel}
        </Txt>
      </Animated.View>

      <View
        {...responder.panHandlers}
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        style={{ width: HOLD_SIZE + 40, height: HOLD_SIZE + 40, alignItems: 'center', justifyContent: 'center' }}
      >
        <Animated.View
          pointerEvents="none"
          style={{
            width: HOLD_SIZE,
            height: HOLD_SIZE,
            borderRadius: HOLD_SIZE / 2,
            backgroundColor: c.rec,
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'visible',
            shadowColor: c.rec,
            shadowOpacity: live ? 0.6 : 0.35,
            shadowRadius: live ? 28 : 16,
            shadowOffset: { width: 0, height: live ? 0 : 10 },
            elevation: 8,
            transform: [{ translateX: slide }, { translateY: liftY }, { scale }],
          }}
        >
          {stop ? <View style={{ width: 34, height: 34, borderRadius: 8, backgroundColor: '#FFFFFF' }} /> : <MicIcon color="#FFFFFF" size={42} strokeWidth={2} filled />}
        </Animated.View>
      </View>
    </View>
  );
}

/**
 * A ring of bars around the record button that leaps outward with your voice:
 * red to pink, with a soft glow behind. Calm when you're quiet, alive when you speak.
 */
export function RadialWave({ level, active, size = HOLD_BOX, inner = HOLD_SIZE / 2 + 14, bars = 72 }: { level: number; active: boolean; size?: number; inner?: number; bars?: number }) {
  const [, setFrame] = useState(0);
  const smooth = useRef(0);
  const latest = useRef(level);
  latest.current = level;
  const lens = useRef<number[]>(Array(bars).fill(0));
  // Each bar has its own slowly drifting "voice shape", so the ring ripples instead of pulsing as one.
  const phase = useMemo(() => Array.from({ length: bars }, (_, i) => [Math.sin(i * 12.9898) * 43758.5453 % 1, (i * 0.37) % 1]), [bars]);

  useEffect(() => {
    if (!active) {
      lens.current = lens.current.map(() => 0);
      setFrame((f) => f + 1);
      return;
    }
    const id = setInterval(() => {
      const target = Math.pow(Math.max(0, Math.min(1, latest.current)), 0.75);
      smooth.current += (target - smooth.current) * (target > smooth.current ? 0.6 : 0.18);
      const tm = Date.now() / 1000;
      const max = size / 2 - inner - 6;
      lens.current = lens.current.map((prev, i) => {
        const a = (i / bars) * Math.PI * 2;
        const shape = 0.45 + 0.55 * Math.abs(Math.sin(a * 3 + tm * 1.7 + phase[i][0] * 6) * Math.cos(a * 2 - tm * 1.1 + phase[i][1] * 6));
        const want = 6 + max * Math.min(1, smooth.current * shape * 1.35 * (0.7 + Math.random() * 0.6));
        return prev + (want - prev) * (want > prev ? 0.65 : 0.25);
      });
      setFrame((f) => f + 1);
    }, 50);
    return () => clearInterval(id);
  }, [active, size, inner, bars]);

  const c0 = size / 2;
  return (
    <Svg width={size} height={size} pointerEvents="none" style={{ position: 'absolute' }}>
      <Defs>
        <LinearGradient id="rw" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#FFB199" />
          <Stop offset="0.5" stopColor="#FF453A" />
          <Stop offset="1" stopColor="#FF2D78" />
        </LinearGradient>
        <RadialGradient id="glow" cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor="#FF453A" stopOpacity={0.55} />
          <Stop offset="0.55" stopColor="#FF453A" stopOpacity={0.18} />
          <Stop offset="1" stopColor="#FF453A" stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Circle cx={c0} cy={c0} r={inner + 10 + smooth.current * 40} fill="url(#glow)" opacity={active ? 1 : 0} />
      {active &&
        lens.current.map((L, i) => {
          const a = (i / bars) * Math.PI * 2 - Math.PI / 2;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          return (
            <Line
              key={i}
              x1={c0 + cos * inner}
              y1={c0 + sin * inner}
              x2={c0 + cos * (inner + L)}
              y2={c0 + sin * (inner + L)}
              stroke="url(#rw)"
              strokeWidth={4}
              strokeLinecap="round"
              opacity={0.5 + 0.5 * Math.min(1, L / 50)}
            />
          );
        })}
    </Svg>
  );
}

/**
 * Your voice as a ribbon of bars, mirrored around the middle, scrolling right to left.
 * Rises quickly with sound and falls slowly, so it reads as speech rather than noise.
 */
export function LiveWave({ level, active, bars = 46, height = 110, color = '#FFFFFF' }: { level: number; active: boolean; bars?: number; height?: number; color?: string }) {
  const [hist, setHist] = useState<number[]>(() => Array(bars).fill(0));
  const smooth = useRef(0);
  const latest = useRef(level);
  latest.current = level;

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      const target = Math.pow(Math.max(0, Math.min(1, latest.current)), 1.2);
      smooth.current += (target - smooth.current) * (target > smooth.current ? 0.75 : 0.3);
      // a little texture so steady sound doesn't look like a flat bar
      const v = Math.max(0, Math.min(1, smooth.current * (0.82 + Math.random() * 0.36)));
      setHist((h) => [...h.slice(1), v]);
    }, 80);
    return () => clearInterval(id);
  }, [active]);

  return (
    <View style={{ height, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {hist.map((v, i) => {
        const fade = Math.min(1, (i + 1) / (bars * 0.3));
        return <View key={i} style={{ width: 4, height: 4 + v * (height - 4), borderRadius: 2, backgroundColor: color, opacity: active ? 0.2 + 0.8 * fade : 0.25 }} />;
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
        Animated.timing(o, { toValue: 0.3, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(o, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [active]);
  return (
    <Animated.View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: c.rec + '40', alignItems: 'center', justifyContent: 'center', opacity: o }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.rec }} />
    </Animated.View>
  );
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
              <View style={{ width: size + 10, height: size + 10, borderRadius: (size + 10) / 2, borderWidth: 2.5, borderColor: on ? c.ink : 'transparent', alignItems: 'center', justifyContent: 'center', opacity: value && !on ? 0.45 : 1, transform: [{ scale: on ? 1.06 : 1 }] }}>
                <MoodFace mood={m} size={size} />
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
    <Tap onPress={onPress} haptic accessibilityRole="button" accessibilityLabel={playing ? t('player.pause') : t('player.play')}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.ink, alignItems: 'center', justifyContent: 'center', paddingLeft: playing ? 0 : size * 0.06 }}>
        {playing ? <PauseIcon color={c.bg} size={size * 0.38} /> : <PlayIcon color={c.bg} size={size * 0.38} />}
      </View>
    </Tap>
  );
}

/**
 * The waveform is the progress bar: drag anywhere on it and the playhead follows your finger.
 * Seeks when you let go (like Voice Memos); while playing, the playhead glides between updates.
 */
export function WaveScrubber({
  recs,
  position,
  duration,
  onSeek,
  height = 120,
  bars = 52,
  barWidth = 3.4,
  playhead = true,
  onScrub,
  interactive = true,
}: {
  interactive?: boolean;
  recs: Recording[];
  position: number;
  duration: number;
  onSeek(ms: number): void;
  height?: number;
  bars?: number;
  barWidth?: number;
  playhead?: boolean;
  onScrub?(ms: number | null): void;
}) {
  const c = useTheme();
  const { t, fmt } = useApp();
  // Bars are shared out by length; a small gap marks where one recording ends and the next begins.
  const { levels, breaks } = useMemo(() => {
    const total = recs.reduce((n, r) => n + Math.max(1, r.durationMs), 0) || 1;
    const lv: number[] = [];
    const br = new Set<number>();
    recs.forEach((r, i) => {
      const n = i === recs.length - 1 ? bars - lv.length : Math.max(3, Math.round((bars * Math.max(1, r.durationMs)) / total));
      lv.push(...peaksFor(r.peaks, r.id, Math.max(1, n)));
      if (i < recs.length - 1) br.add(lv.length - 1);
    });
    return { levels: lv.slice(0, Math.max(bars, lv.length)), breaks: br };
  }, [recs.map((r) => r.id + (r.peaks ?? '')).join(','), bars]);
  const n = levels.length;
  const breakGap = 10;
  const [w, setW] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const left = useRef(0);
  const box = useRef<{ measureInWindow(cb: (x: number) => void): void } | null>(null);
  const st = useRef({ w, duration, onSeek, onScrub });
  st.current = { w, duration, onSeek, onScrub };
  const frac = drag ?? (duration ? Math.min(1, position / duration) : 0);

  // Glide the playhead between player updates instead of jumping.
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!w) return;
    if (drag != null) x.setValue(frac * w);
    else Animated.timing(x, { toValue: frac * w, duration: 110, easing: Easing.linear, useNativeDriver: true }).start();
  }, [frac, w, drag != null]);

  const fracAt = (pageX: number) => Math.max(0, Math.min(1, (pageX - left.current) / Math.max(1, st.current.w)));
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        box.current?.measureInWindow((lx: number) => (left.current = lx));
        const f = fracAt(e.nativeEvent.pageX);
        setDrag(f);
        st.current.onScrub?.(f * st.current.duration);
        Haptics.selectionAsync().catch(() => {});
      },
      onPanResponderMove: (e) => {
        const f = fracAt(e.nativeEvent.pageX);
        setDrag(f);
        st.current.onScrub?.(f * st.current.duration);
      },
      onPanResponderRelease: (e) => {
        const f = fracAt(e.nativeEvent.pageX);
        st.current.onSeek(f * st.current.duration);
        st.current.onScrub?.(null);
        // keep showing the drop point until the player catches up
        setTimeout(() => setDrag(null), 250);
      },
      onPanResponderTerminate: () => {
        st.current.onScrub?.(null);
        setDrag(null);
      },
    }),
  ).current;

  const onA11y = (e: AccessibilityActionEvent) => {
    const step = 15000;
    if (e.nativeEvent.actionName === 'increment') onSeek(Math.min(duration, position + step));
    if (e.nativeEvent.actionName === 'decrement') onSeek(Math.max(0, position - step));
  };

  const gap = w ? (w - n * barWidth - breaks.size * breakGap) / (n - 1) : 2;
  return (
    <View
      ref={box as never}
      onLayout={(e) => {
        setW(e.nativeEvent.layout.width);
        box.current?.measureInWindow((lx: number) => (left.current = lx));
      }}
      {...(interactive ? responder.panHandlers : {})}
      accessible={interactive}
      accessibilityRole={interactive ? 'adjustable' : undefined}
      accessibilityLabel={t('player.seek')}
      accessibilityValue={{ text: `${fmt.duration(position)} / ${fmt.duration(duration)}` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={onA11y}
      style={{ height: height + (playhead ? 28 : 0), justifyContent: 'center' }}
    >
      <View style={{ height, flexDirection: 'row', alignItems: 'center', gap: Math.max(1, gap) }} pointerEvents="none">
        {levels.map((v, i) => (
          <View key={i} style={{ width: barWidth, height: Math.max(barWidth, v * height), borderRadius: barWidth / 2, marginRight: breaks.has(i) ? breakGap : 0, backgroundColor: (i + 0.5) / n <= frac ? c.ink : c.faint, opacity: (i + 0.5) / n <= frac ? 1 : 0.55 }} />
        ))}
      </View>
      {playhead && w > 0 && (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: -6, width: 12, alignItems: 'center', transform: [{ translateX: x }] }}>
          <View style={{ width: drag != null ? 14 : 12, height: drag != null ? 14 : 12, borderRadius: 7, backgroundColor: c.rec, marginTop: drag != null ? -1 : 0 }} />
          <View style={{ flex: 1, width: 2, borderRadius: 1, backgroundColor: c.rec, marginTop: -2 }} />
        </Animated.View>
      )}
    </View>
  );
}

/** Full player: the day's recordings as one waveform, times, skip ±15 s, play, speed, and a chip per recording. */
export function Player({ recs, onActive }: { recs: Recording[]; onActive?(i: number): void }) {
  const c = useTheme();
  const { fmt, t } = useApp();
  const p = useRecordingPlayer(recs);
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? p.position;
  const starts = recs.reduce<number[]>((acc, r, i) => [...acc, i ? acc[i - 1] + recs[i - 1].durationMs : 0], []);
  let active = 0;
  starts.forEach((s0, i) => shown >= s0 - 1 && (active = i));
  useEffect(() => onActive?.(active), [active]);
  if (p.missing) {
    return (
      <Txt v="caption" color={c.danger}>
        {t('day.missingAudio')}
      </Txt>
    );
  }
  return (
    <View>
      <WaveScrubber recs={recs} position={p.position} duration={p.duration} onSeek={p.seek} onScrub={setScrub} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
        <Txt v="caption" color={c.ink} style={{ fontVariant: ['tabular-nums'], fontWeight: '500' }}>
          {fmt.duration(shown)}
        </Txt>
        <Txt v="caption" color={c.sub} style={{ fontVariant: ['tabular-nums'], fontWeight: '500' }}>
          −{fmt.duration(Math.max(0, p.duration - shown))}
        </Txt>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 44, marginTop: space.xl }}>
        <Tap onPress={() => p.skip(-15000)} haptic accessibilityRole="button" accessibilityLabel={t('player.back15')}>
          <SkipIcon back color={c.ink} />
        </Tap>
        <PlayButton playing={p.playing} onPress={p.toggle} size={76} />
        <Tap onPress={() => p.skip(15000)} haptic accessibilityRole="button" accessibilityLabel={t('player.fwd15')}>
          <SkipIcon color={c.ink} />
        </Tap>
      </View>
      <View style={{ alignItems: 'center', marginTop: space.lg }}>
        <Tap onPress={p.cycleRate} accessibilityRole="button" style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: c.surface }}>
          <Txt v="caption" style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>
            {t('player.speed', { rate: p.rate })}
          </Txt>
        </Tap>
      </View>
      {recs.length > 1 && (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: space.xl }}>
          {recs.map((r, i) => {
            const on = i === active;
            return (
              <Tap key={r.id} haptic onPress={() => p.seek(starts[i] + 1)} accessibilityRole="button" style={{ flex: 1, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: on ? c.ink : c.surface }}>
                <Txt v="caption" color={on ? c.bg : c.ink} style={{ fontWeight: '600' }}>
                  {t('today.clipN', { n: i + 1 })}
                </Txt>
                <Txt v="small" color={on ? c.bg : c.sub} style={{ marginTop: 2, opacity: 0.8, fontVariant: ['tabular-nums'] }} numberOfLines={1}>
                  {fmt.time(r.createdAt, r.utcOffset)} · {fmt.duration(r.durationMs)}
                </Txt>
              </Tap>
            );
          })}
        </View>
      )}
    </View>
  );
}

/** Card-sized player: mini waveform you can drag, plus a round play button. */
export function MiniPlayer({ rec, recs, header, footer, scrub = true }: { rec?: Recording; recs?: Recording[]; header?: ReactNode; footer?: ReactNode; scrub?: boolean }) {
  const c = useTheme();
  const { t } = useApp();
  const list = recs ?? (rec ? [rec] : []);
  const p = useRecordingPlayer(list);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {header}
        {p.missing ? (
          <Txt v="caption" color={c.danger} style={{ marginVertical: 8 }}>
            {t('day.missingAudio')}
          </Txt>
        ) : (
          <View style={{ marginVertical: 8 }}>
            <WaveScrubber recs={list} position={p.position} duration={p.duration} onSeek={p.seek} height={26} bars={34} barWidth={3} playhead={false} interactive={scrub} />
          </View>
        )}
        {footer}
      </View>
      <PlayButton playing={p.playing} onPress={p.toggle} size={44} />
    </View>
  );
}

/**
 * One recorded part as a voice-message bubble (Telegram / WhatsApp style): tap ▶, bars turn red as
 * it plays, drag the red dot (or anywhere on the bars) to jump; a time bubble follows the finger.
 */
export function VoiceBubble({ rec, rate = 1, playToken, onEnded }: { rec: Recording; rate?: number; playToken?: number; onEnded?(): void }) {
  const c = useTheme();
  const { t, fmt } = useApp();
  const p = useRecordingPlayer(rec, { onEnded });
  useEffect(() => p.setRate(rate), [rate]);
  useEffect(() => {
    if (playToken) p.play();
  }, [playToken]);

  const BAR = 3;
  const GAP = 2;
  const H = 30;
  const [w, setW] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const n = w ? Math.max(8, Math.floor((w + GAP) / (BAR + GAP))) : 0;
  const levels = useMemo(() => (n ? peaksFor(rec.peaks, rec.id, n) : []), [n, rec.id, rec.peaks]);
  const dur = p.duration || rec.durationMs || 1;
  const frac = drag ?? Math.min(1, p.position / dur);
  const hot = p.playing || p.position > 50 || drag != null;

  const left = useRef(0);
  const box = useRef<{ measureInWindow(cb: (x: number) => void): void } | null>(null);
  const st = useRef({ w, dur, p });
  st.current = { w, dur, p };
  const fracAt = (pageX: number) => Math.max(0, Math.min(1, (pageX - left.current) / Math.max(1, st.current.w)));
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        box.current?.measureInWindow((lx: number) => (left.current = lx));
        setDrag(fracAt(e.nativeEvent.pageX));
        Haptics.selectionAsync().catch(() => {});
      },
      onPanResponderMove: (e) => setDrag(fracAt(e.nativeEvent.pageX)),
      onPanResponderRelease: (e) => {
        st.current.p.seek(fracAt(e.nativeEvent.pageX) * st.current.dur);
        setTimeout(() => setDrag(null), 200);
      },
      onPanResponderTerminate: () => setDrag(null),
    }),
  ).current;

  const step = 5000;
  const onA11y = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'increment') p.seek(Math.min(dur, p.position + step));
    if (e.nativeEvent.actionName === 'decrement') p.seek(Math.max(0, p.position - step));
  };
  const thumb = drag != null ? 18 : 12;
  const shownMs = drag != null ? frac * dur : hot ? p.position : dur;

  if (p.missing) {
    return (
      <View style={{ padding: 14, borderRadius: radius.lg, backgroundColor: c.surface }}>
        <Txt v="caption" color={c.danger}>
          {t('day.missingAudio')}
        </Txt>
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingLeft: 10, paddingRight: 14, borderRadius: radius.lg, backgroundColor: hot ? `${c.rec}1F` : c.surface }}>
      <Tap onPress={p.toggle} haptic accessibilityRole="button" accessibilityLabel={p.playing ? t('player.pause') : t('player.play')}>
        <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: hot ? c.rec : c.ink }}>
          {p.playing ? <PauseIcon color={hot ? '#FFFFFF' : c.bg} size={18} /> : <PlayIcon color={hot ? '#FFFFFF' : c.bg} size={18} />}
        </View>
      </Tap>
      <View
        ref={box as never}
        onLayout={(e) => {
          setW(e.nativeEvent.layout.width);
          box.current?.measureInWindow((lx: number) => (left.current = lx));
        }}
        {...pan.panHandlers}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('player.seek')}
        accessibilityValue={{ text: `${fmt.duration(p.position)} / ${fmt.duration(dur)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onA11y}
        style={{ flex: 1, height: H + 14, justifyContent: 'center' }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: GAP, height: H }}>
          {levels.map((v, i) => {
            const played = (i + 0.5) / n <= frac;
            return <View key={i} style={{ width: BAR, height: Math.max(3, v * H), borderRadius: BAR / 2, backgroundColor: hot ? (played ? c.rec : c.faint) : c.ink, opacity: hot ? 1 : 0.85 }} />;
          })}
        </View>
        {hot && w > 0 && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: frac * w - thumb / 2,
              top: (H + 14) / 2 - thumb / 2,
              width: thumb,
              height: thumb,
              borderRadius: thumb / 2,
              backgroundColor: c.rec,
              borderWidth: drag != null ? 4 : 2,
              borderColor: drag != null ? `${c.rec}55` : c.bg,
            }}
          />
        )}
        {drag != null && w > 0 && (
          <View pointerEvents="none" style={{ position: 'absolute', zIndex: 10, top: -34, left: Math.max(-20, Math.min(w - 76, frac * w - 48)), paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, backgroundColor: c.ink }}>
            <Txt v="small" color={c.bg} style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>
              {fmt.duration(frac * dur)} / {fmt.duration(dur)}
            </Txt>
          </View>
        )}
      </View>
      <Txt v="small" color={hot ? c.ink : c.sub} style={{ fontVariant: ['tabular-nums'], minWidth: 34, textAlign: 'right' }}>
        {fmt.duration(shownMs)}
      </Txt>
    </View>
  );
}

/**
 * A day's parts as a stack of voice bubbles. When one finishes the next one starts (can be
 * turned off), and a shared speed applies to all.
 */
export function VoiceThread({
  recs,
  actions,
  controls = false,
  bg,
}: {
  recs: Recording[];
  actions?(r: Recording, i: number): SwipeAction[];
  controls?: boolean;
  bg?: string;
}) {
  const c = useTheme();
  const { t, fmt } = useApp();
  const [rate, setRate] = useState(1);
  const [auto, setAuto] = useState(true);
  const [tokens, setTokens] = useState<Record<string, number>>({});
  const st = useRef({ auto, recs });
  st.current = { auto, recs };
  const ended = (i: number) => {
    const { auto: on, recs: list } = st.current;
    if (!on || i >= list.length - 1) return;
    const id = list[i + 1].id;
    setTokens((tk) => ({ ...tk, [id]: (tk[id] ?? 0) + 1 }));
  };
  return (
    <View>
      {recs.map((r, i) => {
        const acts = actions?.(r, i);
        const bubble = <VoiceBubble rec={r} rate={rate} playToken={tokens[r.id]} onEnded={() => ended(i)} />;
        return (
          <View key={r.id} style={{ marginBottom: 12 }}>
            {acts ? (
              <SwipeRow bg={bg ?? c.bg} radius={radius.lg} actions={acts}>
                {bubble}
              </SwipeRow>
            ) : (
              bubble
            )}
            <Txt
              v="small"
              color={c.sub}
              style={{ marginTop: 5, marginLeft: 6, fontVariant: ['tabular-nums'] }}
              accessible={!!acts}
              accessibilityActions={acts?.map((a) => ({ name: a.label, label: a.label }))}
              onAccessibilityAction={(e) => acts?.find((a) => a.label === e.nativeEvent.actionName)?.onPress()}
            >
              {t('today.clipN', { n: i + 1 })} · {fmt.time(r.createdAt, r.utcOffset)}
            </Txt>
          </View>
        );
      })}
      {controls && (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 4 }}>
          <Tap onPress={() => setRate((x) => (x === 1 ? 1.5 : x === 1.5 ? 2 : x === 2 ? 0.75 : 1))} haptic accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: c.surface }}>
            <Txt v="caption" style={{ fontWeight: '600', fontVariant: ['tabular-nums'] }}>
              {t('player.speed', { rate })}
            </Txt>
          </Tap>
          {recs.length > 1 && (
            <Tap onPress={() => setAuto((x) => !x)} haptic accessibilityRole="switch" accessibilityState={{ checked: auto }} style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: auto ? c.ink : c.surface }}>
              <Txt v="caption" color={auto ? c.bg : c.ink} style={{ fontWeight: '600' }}>
                {t('player.autoNext')}
              </Txt>
            </Tap>
          )}
        </View>
      )}
    </View>
  );
}

export type SwipeAction = { label: string; color: string; onPress(): void };

/**
 * iOS-style list row: swipe left to reveal actions (last one is the destructive one),
 * swipe all the way to run the last action at once. Tapping an open row closes it.
 */
export function SwipeRow({ children, actions, bg, radius: r = 0 }: { children: ReactNode; actions: SwipeAction[]; bg: string; radius?: number }) {
  const EACH = 80;
  const OPEN = EACH * actions.length;
  const x = useRef(new Animated.Value(0)).current;
  // The action layer only exists while the row is moved, so it never bleeds through rounded corners at rest.
  const [shown, setShown] = useState(false);
  const st = useRef({ open: false, w: 1, actions, setShown });
  st.current.actions = actions;
  const snap = (to: number) => {
    st.current.open = to !== 0;
    Animated.spring(x, { toValue: to, useNativeDriver: true, bounciness: 0, speed: 22 }).start(() => to === 0 && st.current.setShown(false));
  };
  const run = (i: number, slideOut: boolean) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const done = () => {
      st.current.open = false;
      x.setValue(0);
      st.current.setShown(false);
      st.current.actions[i].onPress();
    };
    if (slideOut) Animated.timing(x, { toValue: -st.current.w, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(done);
    else {
      st.current.open = false;
      Animated.timing(x, { toValue: 0, duration: 160, useNativeDriver: true }).start(done);
    }
  };
  const pr = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: () => st.current.open,
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => st.current.setShown(true),
      onPanResponderMove: (_, g) => x.setValue(Math.min(0, (st.current.open ? -OPEN : 0) + g.dx)),
      onPanResponderRelease: (_, g) => {
        const v = (st.current.open ? -OPEN : 0) + g.dx;
        if (st.current.open && Math.abs(g.dx) < 6) return snap(0);
        if (v < -st.current.w * 0.7) return run(st.current.actions.length - 1, true);
        snap(v < -OPEN / 2 || g.vx < -0.4 ? -OPEN : 0);
      },
      onPanResponderTerminate: () => snap(st.current.open ? -OPEN : 0),
    }),
  ).current;
  return (
    <View onLayout={(e) => (st.current.w = e.nativeEvent.layout.width)} style={{ overflow: shown ? 'hidden' : 'visible', borderRadius: r, zIndex: 1 }}>
      {shown && (
        <View style={[StyleSheet.absoluteFill, { flexDirection: 'row', justifyContent: 'flex-end', backgroundColor: actions[actions.length - 1].color }]}>
          {actions.map((a, i) => (
            <Tap
              key={a.label}
              onPress={() => run(i, i === actions.length - 1)}
              accessibilityRole="button"
              accessibilityLabel={a.label}
              style={{ width: EACH, height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: a.color }}
            >
              <Txt v="label" color="#FFFFFF" style={{ fontWeight: '600' }}>
                {a.label}
              </Txt>
            </Tap>
          ))}
        </View>
      )}
      <Animated.View {...pr.panHandlers} style={{ backgroundColor: bg, transform: [{ translateX: x }] }}>
        {children}
      </Animated.View>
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
      {rec.mood ? <MoodFace mood={rec.mood} size={14} color={c.sub} /> : null}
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
                  const bg = s ? c.ink : key > today ? 'transparent' : c.empty;
                  return <View key={d} style={{ width: cell, height: cell, borderRadius: cell / 3, backgroundColor: bg }} />;
                })}
              </View>
            </Tap>
          );
        })}
    </View>
  );
}

/** A month: each day a number; a small dot under it in the day's mood color when you recorded. */
export function MonthCalendar({ year, month, days, today, onDay, selected }: { year: number; month: number; days: Map<DayKey, DaySummary>; today: DayKey; onDay(d: DayKey): void; selected?: DayKey | null }) {
  const c = useTheme();
  const { fmt, firstWeekday } = useApp();
  const weeks = monthGrid(year, month, firstWeekday);
  return (
    <View>
      <View style={{ flexDirection: 'row', marginBottom: space.sm }}>
        {fmt.weekdayInitials(firstWeekday).map((w, i) => (
          <Txt key={i} v="small" color={c.sub} style={{ flex: 1, textAlign: 'center', fontWeight: '500' }}>
            {w}
          </Txt>
        ))}
      </View>
      {weeks.map((wk, i) => (
        <View key={i} style={{ flexDirection: 'row' }}>
          {wk.map((d, j) => {
            if (!d) return <View key={j} style={{ flex: 1, height: 56 }} />;
            const s = days.get(d);
            const isToday = d === today;
            const isSel = d === selected;
            const future = d > today;
            const filled = isSel || (isToday && !selected);
            return (
              <Tap key={j} disabled={future} onPress={() => onDay(d)} accessibilityRole="button" accessibilityLabel={fmt.dayLong(d)} style={{ flex: 1, height: 56, alignItems: 'center', gap: 4 }}>
                <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: filled ? c.ink : 'transparent', borderWidth: isToday && !filled ? 1.5 : 0, borderColor: c.ink }}>
                  <Txt v="label" color={filled ? c.bg : future ? c.faint : c.ink} style={{ fontVariant: ['tabular-nums'], fontWeight: filled || isToday ? '600' : '500' }}>
                    {parseDayKey(d).day}
                  </Txt>
                </View>
                <View style={{ height: 17, alignItems: 'center', justifyContent: 'center' }}>
                  {s?.mood ? <MoodFace mood={s.mood} size={17} /> : <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: s ? c.sub : 'transparent' }} />}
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
      <View style={{ width: 26, alignItems: 'center' }}>{rec.mood ? <MoodFace mood={rec.mood} size={24} color={c.ink} /> : <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c.faint }} />}</View>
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
