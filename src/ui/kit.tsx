import * as Haptics from 'expo-haptics';
import { BackIcon } from './icons';
import { router } from 'expo-router';
import { useEffect, useRef, type ReactNode } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '../platform/AppContext';
import { radius, space, type, useTheme } from './theme';

export function Screen({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useTheme();
  return (
    <SafeAreaView edges={["top", "left", "right"]} style={[{ flex: 1, backgroundColor: c.bg }, style]}>
      {children}
    </SafeAreaView>
  );
}

type Variant = keyof typeof type;
// Follow the user's text size, but cap it where a bigger font would break fixed layouts
// (the big timer, headlines next to the record button).
const FONT_CAP: Partial<Record<Variant, number>> = { timer: 1, mono: 1.1, large: 1.25, display: 1.3, title: 1.4, heading: 1.5 };

export function Txt({ v = 'body', color, style, ...p }: TextProps & { v?: Variant; color?: string }) {
  const c = useTheme();
  return <Text maxFontSizeMultiplier={FONT_CAP[v] ?? 1.5} {...p} style={[type[v] as TextStyle, { color: color ?? c.ink }, style]} />;
}

export function Tap({ style, children, haptic, onPress, ...p }: PressableProps & { style?: StyleProp<ViewStyle>; haptic?: boolean }) {
  return (
    <Pressable
      hitSlop={8}
      {...p}
      onPress={(e) => {
        if (haptic) Haptics.selectionAsync().catch(() => {});
        onPress?.(e);
      }}
      style={({ pressed }) => [style, { opacity: pressed ? 0.55 : p.disabled ? 0.35 : 1 }]}
    >
      {children as ReactNode}
    </Pressable>
  );
}

export function TextButton({ label, onPress, color, bold, accessibilityLabel }: { label: string; onPress(): void; color?: string; bold?: boolean; accessibilityLabel?: string }) {
  const c = useTheme();
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} style={{ paddingVertical: space.sm, paddingHorizontal: space.xs }}>
      <Txt v="body" color={color ?? c.sub} style={bold ? { fontWeight: '600' } : undefined}>
        {label}
      </Txt>
    </Tap>
  );
}

export function Button({ label, onPress, kind = 'primary', disabled }: { label: string; onPress(): void; kind?: 'primary' | 'quiet' | 'danger'; disabled?: boolean }) {
  const c = useTheme();
  const bg = kind === 'primary' ? c.ink : 'transparent';
  const fg = kind === 'primary' ? c.bg : kind === 'danger' ? c.danger : c.ink;
  return (
    <Tap
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={{
        backgroundColor: bg,
        borderRadius: radius.pill,
        paddingVertical: 13,
        paddingHorizontal: space.xl,
        alignItems: 'center',
        borderWidth: kind === 'primary' ? 0 : StyleSheet.hairlineWidth,
        borderColor: c.line,
      }}
    >
      <Txt v="body" color={fg} style={{ fontWeight: '600' }}>
        {label}
      </Txt>
    </Tap>
  );
}

/** Quiet top bar: back on the left, title centered, optional action on the right. */
/** iOS-style navigation bar: chevron + label on the left (always there, falls back to a parent route), centered title. */
export function TopBar({ title, right, backLabel, fallback = '/' }: { title?: string; right?: ReactNode; backLabel?: string; fallback?: string }) {
  const c = useTheme();
  const { t } = useApp();
  return (
    <View style={{ height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.sm }}>
      {title ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 96, right: 96, alignItems: 'center' }}>
          <Txt v="heading" numberOfLines={1}>
            {title}
          </Txt>
        </View>
      ) : null}
      <Tap
        onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback as never))}
        accessibilityRole="button"
        accessibilityLabel={backLabel ?? t('common.back')}
        style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: 12 }}
      >
        <BackIcon color={c.ink} size={26} />
        <Txt v="body" color={c.ink} style={{ marginLeft: -2 }}>
          {backLabel ?? t('common.back')}
        </Txt>
      </Tap>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>{right}</View>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const c = useTheme();
  return <View style={[{ backgroundColor: c.surface, borderRadius: radius.lg, padding: space.lg }, style]}>{children}</View>;
}

export function MoodDot({ color, size = 10 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

/** A bottom sheet built on the native Modal (keeps system back gestures and accessibility). */
export function Sheet({ visible, onClose, children }: { visible: boolean; onClose(): void; children: ReactNode }) {
  const c = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Pressable style={{ flex: 1, backgroundColor: c.scrim }} onPress={onClose} accessibilityLabel="close" />
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: c.raised, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg }}>
        <View style={{ alignItems: 'center', paddingTop: space.sm }}>
          <View style={{ width: 36, height: 5, borderRadius: 3, backgroundColor: c.line }} />
        </View>
        <View style={{ padding: space.xl, paddingTop: space.lg }}>{children}</View>
      </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Toast({ text, onDone }: { text: string | null; onDone(): void }) {
  const c = useTheme();
  const o = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!text) return;
    Animated.timing(o, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    const id = setTimeout(() => Animated.timing(o, { toValue: 0, duration: 260, useNativeDriver: true }).start(onDone), 3800);
    return () => clearTimeout(id);
  }, [text]);
  if (!text) return null;
  return (
    <Animated.View pointerEvents="box-none" style={{ position: 'absolute', left: space.lg, right: space.lg, bottom: 40, opacity: o }}>
      <Pressable onPress={onDone} style={{ backgroundColor: c.ink, borderRadius: radius.md, padding: space.lg }} accessibilityLiveRegion="polite">
        <Txt v="body" color={c.bg}>
          {text}
        </Txt>
      </Pressable>
    </Animated.View>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  const c = useTheme();
  return (
    <Txt v="caption" color={c.sub} style={{ marginTop: space.xl, marginBottom: space.sm, marginLeft: space.xs, textTransform: 'uppercase', letterSpacing: 0.6 }}>
      {children}
    </Txt>
  );
}

export function Row({ label, value, onPress, right, hint, danger }: { label: string; value?: string; onPress?(): void; right?: ReactNode; hint?: string; danger?: boolean }) {
  const c = useTheme();
  const body = (
    <View style={{ paddingVertical: 14, paddingHorizontal: space.lg, flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ flex: 1, paddingRight: space.md }}>
        <Txt v="body" color={danger ? c.danger : c.ink}>
          {label}
        </Txt>
        {hint ? (
          <Txt v="caption" color={c.sub} style={{ marginTop: 2 }}>
            {hint}
          </Txt>
        ) : null}
      </View>
      {value ? (
        <Txt v="body" color={c.sub}>
          {value}
        </Txt>
      ) : null}
      {right}
      {onPress && !right ? (
        <Txt v="body" color={c.faint} style={{ marginLeft: space.sm }}>
          ›
        </Txt>
      ) : null}
    </View>
  );
  return onPress ? (
    <Tap onPress={onPress} accessibilityRole="button">
      {body}
    </Tap>
  ) : (
    body
  );
}

export function Group({ children }: { children: ReactNode }) {
  const c = useTheme();
  const items = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.md, overflow: 'hidden' }}>
      {items.map((ch, i) => (
        <View key={i} style={i ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line } : undefined}>
          {ch as ReactNode}
        </View>
      ))}
    </View>
  );
}
