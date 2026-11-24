import { prisma } from '../../prisma/prismaClient.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { Space, SpacePage } from '../../generated/prisma/client.js';
import { ApiError } from '../utils/ApiError.js';
import { columnsOf, doneColumnId } from './columns.js';
import { currentPeriodStart, type Clock, type RefreshInterval } from './period.js';

/**
 * Pages of a workspace that refreshes daily, weekly or monthly.
 *
 * Text boxes and cards with a pageId belong to that day/week/month; those without one belong to
 * a workspace that doesn't refresh. A page is created the first time the workspace is opened in
 * a new period, so skipped days leave no empty pages behind.
 */

type Tx = Prisma.TransactionClient;

interface TemplateBox {
  content: Prisma.InputJsonValue;
  layout: Prisma.InputJsonValue;
}
interface TemplateCard {
  columnId: string;
  title: string;
  description: string;
  order: number;
}
export interface SpaceTemplate {
  boxes: TemplateBox[];
  cards: TemplateCard[];
}

const live = { deleted: false } as const;
const toDbDate = (date: string) => new Date(`${date}T00:00:00Z`);
export const toDateString = (date: Date) => date.toISOString().slice(0, 10);

export async function clockFor(userId: number): Promise<Clock> {
  return prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { timezone: true, startOfDay: true },
  });
}

/** Serialises page changes per workspace, so two open tabs can't both roll it over */
const lockSpace = (tx: Tx, spaceId: number) =>
  tx.$queryRaw`SELECT id FROM "Space" WHERE id = ${spaceId} FOR UPDATE`;

async function contentsForNewPage(
  tx: Tx,
  space: Space,
  pageId: number,
): Promise<SpaceTemplate | null> {
  if (space.newPageStart === 'TEMPLATE') return space.template as unknown as SpaceTemplate | null;

  // Carry over: notes as they were left, plus every card that isn't finished
  // The last page made, not the last date: a day's page turned into a week's starts on Monday
  const previous = await tx.spacePage.findFirst({
    where: { spaceId: space.id, id: { not: pageId } },
    orderBy: { id: 'desc' },
    include: {
      textBoxes: { where: live, orderBy: { id: 'asc' } },
      cards: {
        where: { ...live, columnId: { not: doneColumnId(columnsOf(space)) } },
        orderBy: [{ order: 'asc' }, { id: 'asc' }],
      },
    },
  });
  if (!previous) return null;
  return {
    boxes: previous.textBoxes.map((b) => ({
      content: b.content as Prisma.InputJsonValue,
      layout: b.layout as Prisma.InputJsonValue,
    })),
    cards: previous.cards,
  };
}

async function currentPage(tx: Tx, space: Space, clock: Clock, now: Date): Promise<SpacePage> {
  const refresh = space.refresh as RefreshInterval;
  const periodStart = toDbDate(currentPeriodStart(refresh, now, clock));
  const key = { spaceId: space.id, refresh, periodStart };

  const existing = await tx.spacePage.findUnique({ where: { spaceId_refresh_periodStart: key } });
  if (existing) return existing;

  const page = await tx.spacePage.create({ data: key });
  const contents = await contentsForNewPage(tx, space, page.id);
  if (contents?.boxes?.length) {
    await tx.textBox.createMany({
      data: contents.boxes.map(({ content, layout }) => ({
        spaceId: space.id,
        pageId: page.id,
        content,
        layout,
      })),
    });
  }
  if (contents?.cards?.length) {
    const columns = columnsOf(space);
    await tx.kanbanCard.createMany({
      data: contents.cards.map(({ columnId, title, description, order }) => ({
        spaceId: space.id,
        pageId: page.id,
        columnId: columns.some((c) => c.id === columnId) ? columnId : columns[0].id,
        title,
        description,
        order,
      })),
    });
  }
  return page;
}

/** The page for right now, created on first use; null if the workspace doesn't refresh */
export async function ensureCurrentPage(
  spaceId: number,
  clock: Clock,
  now = new Date(),
): Promise<SpacePage | null> {
  return prisma.$transaction(async (tx) => {
    await lockSpace(tx, spaceId);
    const space = await tx.space.findUniqueOrThrow({ where: { id: spaceId } });
    return space.refresh === 'NONE' ? null : currentPage(tx, space, clock, now);
  });
}

const moveContents = async (tx: Tx, spaceId: number, from: number | null, to: number | null) => {
  await tx.textBox.updateMany({ where: { spaceId, pageId: from }, data: { pageId: to } });
  await tx.kanbanCard.updateMany({ where: { spaceId, pageId: from }, data: { pageId: to } });
};

/**
 * Change how often a workspace refreshes. Whatever is on screen stays on screen: the current
 * contents become the current page of the new interval. Older pages are left as they are.
 */
export async function changeRefresh(
  spaceId: number,
  next: Space['refresh'],
  clock: Clock,
  now = new Date(),
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockSpace(tx, spaceId);
    const space = await tx.space.findUniqueOrThrow({ where: { id: spaceId } });
    if (space.refresh === next) return;

    const from = space.refresh === 'NONE' ? null : await currentPage(tx, space, clock, now);
    await tx.space.update({ where: { id: spaceId }, data: { refresh: next } });

    if (next === 'NONE') {
      await moveContents(tx, spaceId, from!.id, null);
      await tx.spacePage.delete({ where: { id: from!.id } });
      return;
    }

    const key = {
      spaceId,
      refresh: next,
      periodStart: toDbDate(currentPeriodStart(next, now, clock)),
    };
    const target = await tx.spacePage.findUnique({ where: { spaceId_refresh_periodStart: key } });
    if (from && !target) {
      await tx.spacePage.update({ where: { id: from.id }, data: key });
      return;
    }
    // A page for this period is left over from an earlier switch: add to it, lose nothing
    const page = target ?? (await tx.spacePage.create({ data: key }));
    await moveContents(tx, spaceId, from?.id ?? null, page.id);
    if (from) await tx.spacePage.delete({ where: { id: from.id } });
  });
}

/** Untick checklists, so a template saved from a finished page starts out undone */
function uncheck(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(uncheck);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [
      key,
      key === 'checked' && v === true ? false : uncheck(v),
    ]),
  );
}

/** Save a page (or the contents of a workspace that doesn't refresh) as what new pages start with */
export async function saveTemplate(spaceId: number, pageId: number | null): Promise<void> {
  const where = { spaceId, pageId, ...live };
  const [boxes, cards] = await Promise.all([
    prisma.textBox.findMany({ where, orderBy: { id: 'asc' } }),
    prisma.kanbanCard.findMany({ where, orderBy: [{ order: 'asc' }, { id: 'asc' }] }),
  ]);
  const template = {
    boxes: boxes.map((b) => ({ content: uncheck(b.content), layout: b.layout })),
    cards: cards.map(({ columnId, title, description, order }) => ({
      columnId,
      title,
      description,
      order,
    })),
  };
  await prisma.space.update({
    where: { id: spaceId },
    data: {
      template: template as unknown as Prisma.InputJsonValue,
      newPageStart: 'TEMPLATE',
    },
  });
}

/**
 * The page a client is working on. A client that names no page may not know yet that the
 * workspace refreshes (changed on another device), so it gets the current page.
 */
export async function pageIdFor(space: Space, value: unknown): Promise<number | null> {
  const pageId = await resolvePageId(space.id, value);
  if (pageId !== null || space.refresh === 'NONE') return pageId;
  return (await ensureCurrentPage(space.id, await clockFor(space.userId)))?.id ?? null;
}

/** Read an optional page id sent by the client and check it belongs to the workspace */
export async function resolvePageId(spaceId: number, value: unknown): Promise<number | null> {
  if (value === undefined || value === null || value === '') return null;
  const id = Number(value);
  const page = Number.isInteger(id)
    ? await prisma.spacePage.findFirst({ where: { id, spaceId }, select: { id: true } })
    : null;
  if (!page) throw new ApiError(404, 'Page not found');
  return page.id;
}
