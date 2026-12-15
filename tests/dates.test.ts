import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayKeyAt,
  formatOffset,
  isValidDayKey,
  monthGrid,
  onThisDayCandidates,
  recordingDay,
  utcOffsetMinutes,
  yearsBetween,
} from '../src/core/dates';

describe('day keys across time zones', () => {
  // 2026-12-14T23:30:00Z
  const instant = new Date(Date.UTC(2026, 11, 14, 23, 30));

  it('uses the wall-clock date where the person is', () => {
    expect(dayKeyAt(instant, 'Asia/Taipei')).toBe('2026-12-15'); // 07:30 next morning
    expect(dayKeyAt(instant, 'America/New_York')).toBe('2026-12-14'); // 18:30
    expect(dayKeyAt(instant, 'Pacific/Kiritimati')).toBe('2026-12-15'); // UTC+14
    expect(dayKeyAt(instant, 'Pacific/Pago_Pago')).toBe('2026-12-14'); // UTC-11
  });

  it('a flight Taipei → Los Angeles never merges or loses days', () => {
    // Record in Taipei on the 15th (local evening), land in LA and record again "on the 15th" local.
    const taipeiEvening = new Date(Date.UTC(2026, 11, 15, 13, 0)); // 21:00 Taipei
    const laNextLocal = new Date(Date.UTC(2026, 11, 16, 3, 0)); // 19:00 on the 15th in LA
    expect(dayKeyAt(taipeiEvening, 'Asia/Taipei')).toBe('2026-12-15');
    expect(dayKeyAt(laNextLocal, 'America/Los_Angeles')).toBe('2026-12-15');
    // Same local day → the second is a re-recording of the 15th, which the repo handles safely.
  });

  it('offsets, including half-hour zones and DST', () => {
    expect(utcOffsetMinutes(instant, 'Asia/Taipei')).toBe(480);
    expect(utcOffsetMinutes(instant, 'Asia/Kolkata')).toBe(330);
    expect(utcOffsetMinutes(new Date(Date.UTC(2026, 6, 1)), 'America/New_York')).toBe(-240);
    expect(utcOffsetMinutes(new Date(Date.UTC(2026, 0, 1)), 'America/New_York')).toBe(-300);
    expect(formatOffset(330)).toBe('UTC+5:30');
    expect(formatOffset(-300)).toBe('UTC-5');
  });

  it('DST spring-forward day still counts as one day', () => {
    // 2026-03-08 is DST start in the US.
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
  });
});

describe('late night counts as yesterday only when chosen', () => {
  const at0130Taipei = new Date(Date.UTC(2026, 11, 14, 17, 30)); // 01:30 on the 15th
  const at0430Taipei = new Date(Date.UTC(2026, 11, 14, 20, 30)); // 04:30 on the 15th
  it('default is the calendar day', () => {
    expect(recordingDay(at0130Taipei, 'Asia/Taipei', false)).toBe('2026-12-15');
  });
  it('choosing "yesterday" before 4am moves it back', () => {
    expect(recordingDay(at0130Taipei, 'Asia/Taipei', true)).toBe('2026-12-14');
  });
  it('after 4am the choice is ignored', () => {
    expect(recordingDay(at0430Taipei, 'Asia/Taipei', true)).toBe('2026-12-15');
  });
  it('year boundary', () => {
    const nye = new Date(Date.UTC(2026, 11, 31, 17, 0)); // 01:00 Jan 1 2027 in Taipei
    expect(recordingDay(nye, 'Asia/Taipei', false)).toBe('2027-01-01');
    expect(recordingDay(nye, 'Asia/Taipei', true)).toBe('2026-12-31');
  });
});

describe('calendar helpers', () => {
  it('validates keys', () => {
    expect(isValidDayKey('2024-02-29')).toBe(true);
    expect(isValidDayKey('2026-02-29')).toBe(false);
    expect(isValidDayKey('2026-13-01')).toBe(false);
    expect(isValidDayKey('../etc')).toBe(false);
  });

  it('builds month grids for Sunday- and Monday-first weeks', () => {
    const sun = monthGrid(2026, 12, 0); // Dec 1 2026 is a Tuesday
    expect(sun[0].slice(0, 3)).toEqual([null, null, '2026-12-01']);
    const mon = monthGrid(2026, 12, 1);
    expect(mon[0].slice(0, 2)).toEqual([null, '2026-12-01']);
    expect(sun.flat().filter(Boolean)).toHaveLength(31);
    expect(sun.every((w) => w.length === 7)).toBe(true);
  });

  it('on this day handles leap days', () => {
    expect(onThisDayCandidates('2026-12-15', 2023)).toEqual(['2025-12-15', '2024-12-15', '2023-12-15']);
    // Feb 29 memories surface on Feb 28 in non-leap years
    expect(onThisDayCandidates('2025-02-28', 2023)).toContain('2024-02-29');
    expect(onThisDayCandidates('2028-02-29', 2025)).toContain('2027-02-28');
  });

  it('years between', () => {
    expect(yearsBetween('2016-12-15', '2026-12-15')).toBe(10);
    expect(yearsBetween('2016-12-16', '2026-12-15')).toBe(9);
  });
});
