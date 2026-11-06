import { Request, Response } from 'express';
import { prisma } from '../../prisma/prismaClient.js';
import type { Space } from '../../generated/prisma/client.js';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { columnsOf, doneColumnId, parseColumns } from '../workspace/columns.js';
import {
  changeRefresh,
  clockFor,
  ensureCurrentPage,
  resolvePageId,
  saveTemplate,
  toDateString,
} from '../workspace/pages.js';
import { periodEnd, type RefreshInterval } from '../workspace/period.js';

const REFRESH = ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;
const VIEWS = ['NOTES', 'KANBAN'] as const;
const PAGE_STARTS = ['TEMPLATE', 'CARRY_OVER'] as const;

const parseEnum = <T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T | undefined => {
  if (value === undefined) return undefined;
  if (!allowed.includes(value as T)) {
    throw new ApiError(400, `${field} must be one of ${allowed.join(', ')}`);
  }
  return value as T;
};

const parseSettings = (body: Record<string, unknown>) => ({
  refresh: parseEnum(body.refresh, REFRESH, 'refresh'),
  view: parseEnum(body.view, VIEWS, 'view'),
  newPageStart: parseEnum(body.newPageStart, PAGE_STARTS, 'newPageStart'),
});

/** The template can be large, so clients only learn whether there is one */
const toClient = ({ template, ...space }: Space) => ({
  ...space,
  kanbanColumns: columnsOf(space),
  hasTemplate: template !== null,
});

const findOwnedSpace = async (req: Request): Promise<Space> => {
  const id = Number(req.params.id);
  const space = Number.isInteger(id)
    ? await prisma.space.findFirst({ where: { id, userId: Number(req.user?.id), deleted: false } })
    : null;
  if (!space) throw new ApiError(404, 'Space not found');
  return space;
};

const getSpaces = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  if (!userId) throw new ApiError(401, 'Unauthorized');

  const spaces = await prisma.space.findMany({
    where: { userId: Number(userId), deleted: false },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
  });

  return res.status(200).json(new ApiResponse(200, spaces.map(toClient), 'Spaces fetched'));
});

const createSpace = asyncHandler(async (req: Request, res: Response) => {
  const { name, icon, order } = req.body;
  const userId = req.user?.id;
  if (!userId) throw new ApiError(401, 'Unauthorized');
  if (!name) throw new ApiError(400, 'Name is required');
  const settings = parseSettings(req.body);

  // Determine next order if not provided
  let nextOrder = order;
  if (nextOrder === undefined) {
    const last = await prisma.space.findFirst({
      where: { userId: Number(userId), deleted: false },
      orderBy: { order: 'desc' },
    });
    nextOrder = last ? last.order + 1 : 0;
  }

  const space = await prisma.space.create({
    data: {
      userId: Number(userId),
      name,
      icon: icon || null,
      order: nextOrder,
      ...settings,
      // Unfinished cards follow you to the next page unless told otherwise
      newPageStart:
        settings.newPageStart ?? (settings.view === 'KANBAN' ? 'CARRY_OVER' : undefined),
    },
  });

  return res.status(201).json(new ApiResponse(201, toClient(space), 'Space created'));
});

const updateSpace = asyncHandler(async (req: Request, res: Response) => {
  const { name, icon, order, isArchived } = req.body;
  const { refresh, view, newPageStart } = parseSettings(req.body);
  if (name !== undefined && !name) throw new ApiError(400, 'Name is required');
  const space = await findOwnedSpace(req);

  if (refresh !== undefined && refresh !== space.refresh) {
    await changeRefresh(space.id, refresh, await clockFor(space.userId));
  }

  const updated = await prisma.space.update({
    where: { id: space.id },
    data: {
      ...(name !== undefined && { name }),
      ...(icon !== undefined && { icon }),
      ...(order !== undefined && { order }),
      ...(isArchived !== undefined && { isArchived }),
      view,
      newPageStart,
    },
  });

  return res.status(200).json(new ApiResponse(200, toClient(updated), 'Space updated'));
});

/**
 * The workspace's pages, newest first, plus which one is current. Opening a workspace in a new
 * day/week/month is what creates its page. Pages nothing was ever written on are left out.
 */
const getPages = asyncHandler(async (req: Request, res: Response) => {
  const space = await findOwnedSpace(req);
  const clock = await clockFor(space.userId);
  const current = await ensureCurrentPage(space.id, clock);
  const done = doneColumnId(columnsOf(space));

  const [pages, cards] = await Promise.all([
    prisma.spacePage.findMany({
      where: { spaceId: space.id },
      orderBy: [{ periodStart: 'desc' }, { id: 'desc' }],
      include: { _count: { select: { textBoxes: { where: { deleted: false } } } } },
    }),
    prisma.kanbanCard.groupBy({
      by: ['pageId', 'columnId'],
      where: { spaceId: space.id, pageId: { not: null }, deleted: false },
      _count: true,
    }),
  ]);

  const list = pages
    .map((page) => {
      const mine = cards.filter((c) => c.pageId === page.id);
      return {
        id: page.id,
        refresh: page.refresh,
        periodStart: toDateString(page.periodStart),
        notes: page._count.textBoxes,
        cards: mine.reduce((sum, c) => sum + c._count, 0),
        doneCards: mine.reduce((sum, c) => sum + (c.columnId === done ? c._count : 0), 0),
      };
    })
    .filter((page) => page.id === current?.id || page.notes > 0 || page.cards > 0);

  return res.status(200).json(
    new ApiResponse(
      200,
      {
        currentPageId: current?.id ?? null,
        nextRefreshAt: current
          ? periodEnd(current.refresh as RefreshInterval, toDateString(current.periodStart), clock)
          : null,
        pages: list,
      },
      'Pages fetched',
    ),
  );
});

const saveSpaceTemplate = asyncHandler(async (req: Request, res: Response) => {
  const space = await findOwnedSpace(req);
  await saveTemplate(space.id, await resolvePageId(space.id, req.body?.pageId));
  return res.status(200).json(new ApiResponse(200, null, 'Template saved'));
});

const updateColumns = asyncHandler(async (req: Request, res: Response) => {
  const space = await findOwnedSpace(req);
  const columns = parseColumns(req.body?.columns);

  const [updated] = await prisma.$transaction([
    prisma.space.update({
      where: { id: space.id },
      data: { kanbanColumns: columns.map(({ id, name }) => ({ id, name })) },
    }),
    // Cards of a removed column move to the first one, on earlier pages too
    prisma.kanbanCard.updateMany({
      where: { spaceId: space.id, columnId: { notIn: columns.map((c) => c.id) } },
      data: { columnId: columns[0].id },
    }),
  ]);

  return res.status(200).json(new ApiResponse(200, toClient(updated), 'Columns updated'));
});

const deleteSpace = asyncHandler(async (req: Request, res: Response) => {
  const space = await findOwnedSpace(req);
  await prisma.space.update({ where: { id: space.id }, data: { deleted: true } });
  return res.status(200).json(new ApiResponse(200, null, 'Space deleted'));
});

const reorderSpaces = asyncHandler(async (req: Request, res: Response) => {
  // Expects: { spaces: [{ id, order }] }
  const { spaces } = req.body;
  const userId = req.user?.id;
  if (!Array.isArray(spaces)) throw new ApiError(400, 'spaces array required');

  await prisma.$transaction(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    spaces.map((s: any) =>
      prisma.space.updateMany({
        where: { id: Number(s.id), userId: Number(userId) },
        data: { order: Number(s.order) },
      }),
    ),
  );

  return res.status(200).json(new ApiResponse(200, null, 'Spaces reordered'));
});

export {
  getSpaces,
  createSpace,
  updateSpace,
  deleteSpace,
  reorderSpaces,
  getPages,
  saveSpaceTemplate,
  updateColumns,
};
