import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getLogicalIsoDate } from '@/lib/dateUtils';
import {
  computeFocusStreak,
  computeGoalProgress,
  computeHabitStreaks,
} from '@/app/stats/lib/metrics';

const setZone = (tz: string, now: string) => {
  process.env.TZ = tz;
  vi.setSystemTime(new Date(now));
};
const session = (start: string, minutes: number) => ({
  startedAt: new Date(start).toISOString(),
  endedAt: new Date(new Date(start).getTime() + minutes * 60_000).toISOString(),
});

describe('stats by day', () => {
  const originalZone = process.env.TZ;
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = originalZone;
  });

  it("counts an early morning session towards today's goal in India", () => {
    setZone('Asia/Kolkata', '2026-06-10T10:00:00+05:30');
    const subject = {
      name: 'Maths',
      goalWorkSecs: 3600,
      subjectLogs: [session('2026-06-10T05:10:00+05:30', 30)],
    };
    expect(computeGoalProgress([subject])[0].actual).toBe(1800);
  });

  it('counts a session after midnight towards the day that has not ended yet', () => {
    setZone('Asia/Kolkata', '2026-06-11T02:00:00+05:30');
    const dayOf = (at: Date) => getLogicalIsoDate('05:00', at);
    const logs = [
      session('2026-06-11T01:00:00+05:30', 30),
      session('2026-06-09T22:00:00+05:30', 30),
    ];

    const subject = { name: 'Maths', goalWorkSecs: 3600, subjectLogs: logs };
    expect(computeGoalProgress([subject], dayOf)[0].actual).toBe(1800);
    expect(computeFocusStreak([subject], dayOf)).toBe(2);
    expect(computeHabitStreaks([{ name: 'Read', log: logs }], dayOf)[0].streak).toBe(2);
  });
});
