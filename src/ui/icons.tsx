import Svg, { Circle, Path, Rect, Text as SvgText } from 'react-native-svg';

type P = { size?: number; color: string; strokeWidth?: number };
const line = (color: string, w: number) => ({ fill: 'none', stroke: color, strokeWidth: w, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const });

export function MicIcon({ size = 26, color, strokeWidth = 1.8, filled }: P & { filled?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={9} y={3} width={6} height={11} rx={3} {...line(color, strokeWidth)} fill={filled ? color : 'none'} />
      <Path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" {...line(color, strokeWidth)} />
    </Svg>
  );
}
export function CalendarIcon({ size = 26, color, strokeWidth = 1.8 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3.5} y={5} width={17} height={15} rx={3} {...line(color, strokeWidth)} />
      <Path d="M3.5 9.5h17M8 3v4M16 3v4" {...line(color, strokeWidth)} />
    </Svg>
  );
}
export function GearIcon({ size = 26, color, strokeWidth = 1.8 }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={3} {...line(color, strokeWidth)} />
      <Path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" {...line(color, strokeWidth)} />
    </Svg>
  );
}
export function PlayIcon({ size = 22, color }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill={color} />
    </Svg>
  );
}
export function PauseIcon({ size = 22, color }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={6} y={4} width={4.2} height={16} rx={1.4} fill={color} />
      <Rect x={13.8} y={4} width={4.2} height={16} rx={1.4} fill={color} />
    </Svg>
  );
}
export function BackIcon({ size = 28, color }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M15 5l-7 7 7 7" {...line(color, 2.2)} />
    </Svg>
  );
}
export function ChevronIcon({ size = 18, color, dir = 'right' }: P & { dir?: 'left' | 'right' | 'up' | 'down' }) {
  const d = dir === 'right' ? 'M9 5l7 7-7 7' : dir === 'left' ? 'M15 5l-7 7 7 7' : dir === 'down' ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6';
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={d} {...line(color, 2.4)} />
    </Svg>
  );
}
export function LockIcon({ size = 20, color, open }: P & { open?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={5} y={11} width={14} height={9} rx={2.2} {...line(color, 2)} />
      <Path d={open ? 'M8 11V8a4 4 0 0 1 7.6-1.7' : 'M8 11V8a4 4 0 0 1 8 0v3'} {...line(color, 2)} />
    </Svg>
  );
}
export function PinIcon({ size = 13, color }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" {...line(color, 2.2)} />
      <Circle cx={12} cy={9.5} r={2.4} {...line(color, 2.2)} />
    </Svg>
  );
}
export function ShuffleIcon({ size = 22, color }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M3 7h3.5c2 0 3.2 1 4.3 2.8l2.4 4.4C14.3 16 15.5 17 17.5 17H21M3 17h3.5c1.4 0 2.4-.5 3.2-1.4M14.3 8.4C15.1 7.5 16.1 7 17.5 7H21M18.5 4.5 21 7l-2.5 2.5M18.5 14.5 21 17l-2.5 2.5" {...line(color, 1.9)} />
    </Svg>
  );
}
export function SkipIcon({ size = 34, color, back }: P & { back?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={back ? 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4v3.2h3.2' : 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v3.2h-3.2'} {...line(color, 1.7)} />
      <SvgText x={12} y={14.6} fontSize={6.6} fontWeight="700" fill={color} textAnchor="middle">
        15
      </SvgText>
    </Svg>
  );
}
export function CloseIcon({ size = 18, color }: P) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M6 6l12 12M18 6L6 18" {...line(color, 2.2)} />
    </Svg>
  );
}
