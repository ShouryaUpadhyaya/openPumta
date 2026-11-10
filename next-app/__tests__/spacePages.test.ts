import { describe, expect, it } from 'vitest';
import { describePage, formatPagePeriod } from '@/lib/spacePages';

const now = new Date(2026, 11, 25);

describe('formatPagePeriod', () => {
  it('names days, weeks and months', () => {
    const at = (refresh: 'DAILY' | 'WEEKLY' | 'MONTHLY', periodStart: string) =>
      formatPagePeriod({ refresh, periodStart }, now);
    expect(at('DAILY', '2026-12-25')).toBe('Fri, 25 Dec');
    expect(at('WEEKLY', '2026-12-21')).toBe('21 – 27 Dec');
    expect(at('WEEKLY', '2026-11-30')).toBe('30 Nov – 6 Dec');
    expect(at('MONTHLY', '2026-12-01')).toBe('December');
    expect(at('DAILY', '2025-12-25')).toBe('Thu, 25 Dec 2025');
  });
});

describe('describePage', () => {
  const page = { id: 1, refresh: 'DAILY' as const, periodStart: '2026-12-25' };
  it('counts notes and finished cards', () => {
    expect(describePage({ ...page, notes: 1, cards: 5, doneCards: 3 })).toBe(
      '1 note, 3/5 cards done',
    );
    expect(describePage({ ...page, notes: 0, cards: 0, doneCards: 0 })).toBe('Empty');
  });
});
