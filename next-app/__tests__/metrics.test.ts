import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeGoalProgress } from '@/app/stats/lib/metrics';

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
});
