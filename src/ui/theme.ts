import { useColorScheme } from 'react-native';
import type { Mood } from '../core/model';

type Palette = {
  bg: string;
  surface: string; // cards, chips, grouped rows
  raised: string; // sheets
  ink: string;
  sub: string;
  faint: string;
  line: string;
  empty: string;
  /** Highlights and primary buttons: plain ink, so the only color on screen is your voice. */
  accent: string;
  accentInk: string;
  accentSoft: string;
  /** The record color. Used for recording and nothing else. */
  rec: string;
  recDeep: string;
  danger: string;
  noMood: string;
  scrim: string;
  mood: Record<Mood, string>;
  onMood: Record<Mood, string>;
};

/** Neutral black and white, in the spirit of the system apps. Red belongs to recording only. */
const light: Palette = {
  bg: '#FFFFFF',
  surface: '#F5F6F8',
  raised: '#FFFFFF',
  ink: '#0F1013',
  sub: '#7A7D85',
  faint: '#B4B6BC',
  line: '#E9EAEE',
  empty: '#EEF0F3',
  accent: '#0F1013',
  accentInk: '#FFFFFF',
  accentSoft: '#EEF0F3',
  rec: '#FF3B30',
  recDeep: '#E5251C',
  danger: '#E5251C',
  noMood: '#A2A4AB',
  scrim: 'rgba(0,0,0,0.32)',
  // 1 低落 · 2 有点累 · 3 平静 · 4 不错 · 5 很好
  mood: { 1: '#5E5CE6', 2: '#8E8E93', 3: '#30B0C7', 4: '#34C759', 5: '#FF9F0A' },
  onMood: { 1: '#FFFFFF', 2: '#FFFFFF', 3: '#FFFFFF', 4: '#FFFFFF', 5: '#FFFFFF' },
};

const dark: Palette = {
  bg: '#0B0B0D',
  surface: '#17181B',
  raised: '#1C1D21',
  ink: '#F4F4F6',
  sub: '#8E9099',
  faint: '#55575E',
  line: '#26272C',
  empty: '#1D1E22',
  accent: '#F4F4F6',
  accentInk: '#0B0B0D',
  accentSoft: '#26272C',
  rec: '#FF453A',
  recDeep: '#E5251C',
  danger: '#FF6961',
  noMood: '#6E7078',
  scrim: 'rgba(0,0,0,0.6)',
  mood: { 1: '#7D7AFF', 2: '#98989F', 3: '#40C8E0', 4: '#30D158', 5: '#FFB340' },
  onMood: { 1: '#0B0B0D', 2: '#0B0B0D', 3: '#0B0B0D', 4: '#0B0B0D', 5: '#0B0B0D' },
};

export type Theme = Palette;
export const DARK = dark;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 36 };
export const radius = { sm: 8, md: 14, lg: 20, pill: 999 };

export const type = {
  large: { fontSize: 32, fontWeight: '700' as const, letterSpacing: -0.5, lineHeight: 40 },
  display: { fontSize: 28, fontWeight: '700' as const, letterSpacing: -0.4 },
  title: { fontSize: 20, fontWeight: '600' as const },
  heading: { fontSize: 17, fontWeight: '600' as const },
  body: { fontSize: 16, fontWeight: '400' as const, lineHeight: 23 },
  label: { fontSize: 15, fontWeight: '500' as const },
  caption: { fontSize: 13, fontWeight: '400' as const, lineHeight: 18 },
  small: { fontSize: 12, fontWeight: '400' as const, lineHeight: 16 },
  timer: { fontSize: 72, fontWeight: '200' as const, letterSpacing: -1, fontVariant: ['tabular-nums' as const] },
  mono: { fontSize: 44, fontWeight: '200' as const, fontVariant: ['tabular-nums' as const] },
};
