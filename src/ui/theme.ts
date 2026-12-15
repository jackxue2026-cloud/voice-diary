import { useColorScheme } from 'react-native';
import type { Mood } from '../core/model';

const light = {
  bg: '#F4EFE7',
  surface: '#FBF8F3',
  raised: '#FFFFFF',
  ink: '#2B2824',
  sub: '#776E65',
  faint: '#B3AA9F',
  line: '#E4DCD0',
  empty: '#EAE3D8',
  accent: '#B4533B',
  accentInk: '#FFFFFF',
  accentSoft: '#F0DDD4',
  danger: '#B03A2E',
  noMood: '#857B70',
  scrim: 'rgba(30,24,18,0.35)',
  mood: { 1: '#677A9C', 2: '#97ADB5', 3: '#D3C3A0', 4: '#E5B656', 5: '#E48868' } as Record<Mood, string>,
  /** Text drawn on top of a mood color. */
  onMood: { 1: '#FFFFFF', 2: '#FFFFFF', 3: '#3A3128', 4: '#3A3128', 5: '#FFFFFF' } as Record<Mood, string>,
};

const dark: typeof light = {
  bg: '#121318',
  surface: '#1A1C22',
  raised: '#22252D',
  ink: '#ECE6DC',
  sub: '#A0988D',
  faint: '#5F5B56',
  line: '#2A2D35',
  empty: '#22242B',
  accent: '#DE7A5E',
  accentInk: '#1A1210',
  accentSoft: '#3A2520',
  danger: '#E26D5E',
  noMood: '#77716A',
  scrim: 'rgba(0,0,0,0.55)',
  mood: { 1: '#7F8FAD', 2: '#8FA6AE', 3: '#BBAA88', 4: '#D9AE52', 5: '#DE8466' } as Record<Mood, string>,
  onMood: { 1: '#FFFFFF', 2: '#1A1C22', 3: '#1A1C22', 4: '#1A1C22', 5: '#1A1C22' } as Record<Mood, string>,
};

export type Theme = typeof light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 36 };
export const radius = { sm: 8, md: 14, lg: 22, pill: 999 };

export const type = {
  display: { fontSize: 32, fontWeight: '300' as const, letterSpacing: 0.5 },
  title: { fontSize: 20, fontWeight: '600' as const },
  heading: { fontSize: 17, fontWeight: '600' as const },
  body: { fontSize: 16, fontWeight: '400' as const, lineHeight: 23 },
  caption: { fontSize: 13, fontWeight: '400' as const, lineHeight: 18 },
  mono: { fontSize: 44, fontWeight: '200' as const, fontVariant: ['tabular-nums' as const] },
};
