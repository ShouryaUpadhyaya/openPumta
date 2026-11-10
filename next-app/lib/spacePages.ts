import { addDays, format } from 'date-fns';
import { parseLocalIsoDate } from '@/lib/utils';
import type { SpacePage, SpaceRefresh } from '@/types/space';

/** What the current page is called */
export const CURRENT_PAGE_LABEL: Record<SpaceRefresh, string> = {
  NONE: 'Now',
  DAILY: 'Today',
  WEEKLY: 'This week',
  MONTHLY: 'This month',
};

/** "Fri, 25 Dec", "21 – 27 Dec" or "December", with the year when it isn't this one */
export function formatPagePeriod(
  { refresh, periodStart }: Pick<SpacePage, 'refresh' | 'periodStart'>,
  now = new Date(),
): string {
  const start = parseLocalIsoDate(periodStart);
  const year = start.getFullYear() === now.getFullYear() ? '' : ' yyyy';
  if (refresh === 'MONTHLY') return format(start, `MMMM${year}`);
  if (refresh === 'WEEKLY') {
    const end = addDays(start, 6);
    const sameMonth = start.getMonth() === end.getMonth();
    return `${format(start, sameMonth ? 'd' : 'd MMM')} – ${format(end, `d MMM${year}`)}`;
  }
  return format(start, `EEE, d MMM${year}`);
}

/** "2 notes, 3/5 cards done" */
export function describePage({ notes, cards, doneCards }: SpacePage): string {
  const parts = [];
  if (notes > 0) parts.push(`${notes} ${notes === 1 ? 'note' : 'notes'}`);
  if (cards > 0) parts.push(`${doneCards}/${cards} cards done`);
  return parts.join(', ') || 'Empty';
}
