import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import { currentPeriodStart, periodEnd, periodStartOf } from '../workspace/period.js';
import {
  changeRefresh,
  ensureCurrentPage,
  pageIdFor,
  saveTemplate,
  toDateString,
} from '../workspace/pages.js';
import { parseColumns } from '../workspace/columns.js';

const IST = { timezone: 'Asia/Kolkata', startOfDay: '05:00' };

describe('workspace periods', () => {
  it('starts weeks on Monday and months on the 1st', () => {
    expect(periodStartOf('DAILY', '2026-12-25')).toBe('2026-12-25');
    expect(periodStartOf('WEEKLY', '2026-12-25')).toBe('2026-12-21'); // Friday
    expect(periodStartOf('WEEKLY', '2026-12-21')).toBe('2026-12-21'); // Monday
    expect(periodStartOf('WEEKLY', '2026-12-27')).toBe('2026-12-21'); // Sunday
    expect(periodStartOf('WEEKLY', '2027-01-01')).toBe('2026-12-28'); // across the year
    expect(periodStartOf('MONTHLY', '2026-12-25')).toBe('2026-12-01');
  });

  it('keeps the small hours in the previous period until startOfDay', () => {
    const mondayTwoAm = new Date('2026-12-27T20:30:00Z'); // Mon 28 Dec 02:00 IST
    const mondayFiveAm = new Date('2026-12-27T23:30:00Z');
    expect(currentPeriodStart('WEEKLY', mondayTwoAm, IST)).toBe('2026-12-21');
    expect(currentPeriodStart('WEEKLY', mondayFiveAm, IST)).toBe('2026-12-28');
  });

  it('ends a period exactly when the next one starts', () => {
    expect(periodEnd('DAILY', '2026-12-25', IST).toISOString()).toBe('2026-12-25T23:30:00.000Z');
    expect(periodEnd('WEEKLY', '2026-12-21', IST).toISOString()).toBe('2026-12-27T23:30:00.000Z');
    expect(periodEnd('MONTHLY', '2027-02-01', IST).toISOString()).toBe('2027-02-28T23:30:00.000Z');
    expect(periodEnd('MONTHLY', '2026-12-01', IST).toISOString()).toBe('2026-12-31T23:30:00.000Z');
  });
});

describe('parseColumns', () => {
  it('rejects too few columns, blank names and duplicate ids', () => {
    expect(() => parseColumns([{ id: 'a', name: 'A' }])).toThrow();
    expect(() =>
      parseColumns([
        { id: 'a', name: 'A' },
        { id: 'b', name: '  ' },
      ]),
    ).toThrow();
    expect(() =>
      parseColumns([
        { id: 'a', name: 'A' },
        { id: 'a', name: 'B' },
      ]),
    ).toThrow();
  });
});

describe('workspace pages', () => {
  const thu = new Date('2026-12-24T06:00:00Z');
  const fri = new Date('2026-12-25T06:00:00Z');
  const nextMon = new Date('2026-12-28T06:00:00Z');
  let userId: number;
  let spaceId: number;

  const addBox = (text: string, pageId: number | null = null) =>
    prisma.textBox.create({ data: { spaceId, pageId, content: [{ text, checked: true }] } });
  const addCard = (title: string, columnId: string, pageId: number | null = null) =>
    prisma.kanbanCard.create({ data: { spaceId, pageId, title, columnId } });
  const boxesOn = (pageId: number | null) =>
    prisma.textBox.findMany({ where: { spaceId, pageId, deleted: false } });
  const cardsOn = async (pageId: number | null) =>
    (await prisma.kanbanCard.findMany({ where: { spaceId, pageId, deleted: false } })).map(
      (c) => c.title,
    );
  const setStart = (newPageStart: 'TEMPLATE' | 'CARRY_OVER') =>
    prisma.space.update({ where: { id: spaceId }, data: { newPageStart } });

  beforeEach(async () => {
    const user = await prisma.user.create({
      data: { name: 'Workspace Tester', ...IST, spaces: { create: { name: 'Planner' } } },
      include: { spaces: true },
    });
    userId = user.id;
    spaceId = user.spaces[0].id;
  });
  afterEach(() => prisma.user.delete({ where: { id: userId } }));

  it('has no pages while the workspace does not refresh', async () => {
    expect(await ensureCurrentPage(spaceId, IST, thu)).toBeNull();
  });

  it('keeps what is on screen when refreshing is turned on, changed and turned off', async () => {
    await addBox('note');
    await changeRefresh(spaceId, 'DAILY', IST, fri);
    const day = await ensureCurrentPage(spaceId, IST, fri);
    expect(toDateString(day!.periodStart)).toBe('2026-12-25');
    expect(await boxesOn(day!.id)).toHaveLength(1);

    await changeRefresh(spaceId, 'WEEKLY', IST, fri);
    const week = await ensureCurrentPage(spaceId, IST, fri);
    expect(toDateString(week!.periodStart)).toBe('2026-12-21');
    expect(await boxesOn(week!.id)).toHaveLength(1);

    await changeRefresh(spaceId, 'NONE', IST, fri);
    expect(await boxesOn(null)).toHaveLength(1);
    expect(await prisma.spacePage.count({ where: { spaceId } })).toBe(0);
  });

  it('starts a new day from the template with checklists unticked, and keeps the old day', async () => {
    await addBox('plan');
    await addCard('Standup', 'done');
    await saveTemplate(spaceId, null);
    await changeRefresh(spaceId, 'DAILY', IST, thu);
    const first = await ensureCurrentPage(spaceId, IST, thu);
    const second = await ensureCurrentPage(spaceId, IST, fri);

    expect(second!.id).not.toBe(first!.id);
    expect((await boxesOn(first!.id))[0].content).toEqual([{ text: 'plan', checked: true }]);
    expect((await boxesOn(second!.id))[0].content).toEqual([{ text: 'plan', checked: false }]);
    expect(await cardsOn(second!.id)).toEqual(['Standup']);
  });

  it('starts empty when there is no template', async () => {
    await addBox('plan');
    await changeRefresh(spaceId, 'DAILY', IST, thu);
    const page = await ensureCurrentPage(spaceId, IST, fri);
    expect(await boxesOn(page!.id)).toHaveLength(0);
  });

  it('carries over notes and unfinished cards, even across skipped days', async () => {
    await setStart('CARRY_OVER');
    await changeRefresh(spaceId, 'DAILY', IST, thu);
    const first = await ensureCurrentPage(spaceId, IST, thu);
    await addBox('notes', first!.id);
    await addCard('open', 'doing', first!.id);
    await addCard('finished', 'done', first!.id);

    const later = await ensureCurrentPage(spaceId, IST, nextMon);
    expect(await boxesOn(later!.id)).toHaveLength(1);
    expect(await cardsOn(later!.id)).toEqual(['open']);
    expect((await cardsOn(first!.id)).sort()).toEqual(['finished', 'open']);
    expect(await prisma.spacePage.count({ where: { spaceId } })).toBe(2);
  });

  it('carries over from the week, not an older day, after switching daily to weekly', async () => {
    await setStart('CARRY_OVER');
    await changeRefresh(spaceId, 'DAILY', IST, thu);
    const day = await ensureCurrentPage(spaceId, IST, thu);
    await addCard('old', 'todo', day!.id);
    const friday = await ensureCurrentPage(spaceId, IST, fri);
    await addCard('new', 'todo', friday!.id);
    await changeRefresh(spaceId, 'WEEKLY', IST, fri);

    const week = await ensureCurrentPage(spaceId, IST, nextMon);
    expect((await cardsOn(week!.id)).sort()).toEqual(['new', 'old']);
  });

  it('creates one page when two tabs open at the same moment', async () => {
    await addBox('plan');
    await saveTemplate(spaceId, null);
    await changeRefresh(spaceId, 'DAILY', IST, thu);
    const pages = await Promise.all([1, 2, 3, 4].map(() => ensureCurrentPage(spaceId, IST, fri)));
    expect(new Set(pages.map((p) => p!.id)).size).toBe(1);
    expect(await boxesOn(pages[0]!.id)).toHaveLength(1);
  });

  it('does not refill a page the user has emptied', async () => {
    await addBox('plan');
    await saveTemplate(spaceId, null);
    await changeRefresh(spaceId, 'DAILY', IST, thu);
    const page = await ensureCurrentPage(spaceId, IST, fri);
    await prisma.textBox.updateMany({ where: { pageId: page!.id }, data: { deleted: true } });
    await ensureCurrentPage(spaceId, IST, fri);
    expect(await boxesOn(page!.id)).toHaveLength(0);
  });

  it('gives the current page to a device that does not know the workspace refreshes', async () => {
    const space = () => prisma.space.findUniqueOrThrow({ where: { id: spaceId } });
    expect(await pageIdFor(await space(), undefined)).toBeNull();
    await changeRefresh(spaceId, 'DAILY', IST);
    const page = await ensureCurrentPage(spaceId, IST);
    expect(await pageIdFor(await space(), undefined)).toBe(page!.id);
  });
});
