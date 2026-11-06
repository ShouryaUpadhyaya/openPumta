import { Request, Response } from 'express';
import { prisma } from '../../prisma/prismaClient.js';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { columnsOf } from '../workspace/columns.js';
import { resolvePageId } from '../workspace/pages.js';

const findOwnedSpace = async (req: Request) => {
  const id = Number(req.params.spaceId);
  const space = Number.isInteger(id)
    ? await prisma.space.findFirst({ where: { id, userId: Number(req.user?.id), deleted: false } })
    : null;
  if (!space) throw new ApiError(404, 'Space not found');
  return space;
};

const findOwnedCard = async (req: Request) => {
  const space = await findOwnedSpace(req);
  const id = Number(req.params.id);
  const card = Number.isInteger(id)
    ? await prisma.kanbanCard.findFirst({ where: { id, spaceId: space.id, deleted: false } })
    : null;
  if (!card) throw new ApiError(404, 'Card not found');
  return card;
};

const parseTitle = (value: unknown): string => {
  const title = typeof value === 'string' ? value.trim() : '';
  if (!title) throw new ApiError(400, 'Title is required');
  if (title.length > 500) throw new ApiError(400, 'Title is too long (500 characters at most)');
  return title;
};

const parseDescription = (value: unknown): string => {
  if (typeof value !== 'string') throw new ApiError(400, 'Description must be text');
  return value;
};

const assertColumn = (space: { kanbanColumns: unknown }, columnId: unknown): string => {
  const column = columnsOf(space).find((c) => c.id === columnId);
  if (!column) throw new ApiError(400, 'That column no longer exists');
  return column.id;
};

const getCards = asyncHandler(async (req: Request, res: Response) => {
  const space = await findOwnedSpace(req);
  const pageId = await resolvePageId(space.id, req.query.pageId);
  const cards = await prisma.kanbanCard.findMany({
    where: { spaceId: space.id, pageId, deleted: false },
    orderBy: [{ order: 'asc' }, { id: 'asc' }],
  });
  return res.status(200).json(new ApiResponse(200, cards, 'Cards fetched'));
});

const createCard = asyncHandler(async (req: Request, res: Response) => {
  const space = await findOwnedSpace(req);
  const { title, description = '', columnId } = req.body ?? {};
  const data = {
    spaceId: space.id,
    pageId: await resolvePageId(space.id, req.body?.pageId),
    columnId: assertColumn(space, columnId),
    title: parseTitle(title),
    description: parseDescription(description),
  };
  const last = await prisma.kanbanCard.aggregate({
    where: { spaceId: space.id, pageId: data.pageId, columnId: data.columnId, deleted: false },
    _max: { order: true },
  });
  const card = await prisma.kanbanCard.create({
    data: { ...data, order: (last._max.order ?? -1) + 1 },
  });
  return res.status(201).json(new ApiResponse(201, card, 'Card created'));
});

const updateCard = asyncHandler(async (req: Request, res: Response) => {
  const card = await findOwnedCard(req);
  const { title, description } = req.body ?? {};
  const updated = await prisma.kanbanCard.update({
    where: { id: card.id },
    data: {
      ...(title !== undefined && { title: parseTitle(title) }),
      ...(description !== undefined && { description: parseDescription(description) }),
    },
  });
  return res.status(200).json(new ApiResponse(200, updated, 'Card updated'));
});

const deleteCard = asyncHandler(async (req: Request, res: Response) => {
  const card = await findOwnedCard(req);
  await prisma.kanbanCard.update({ where: { id: card.id }, data: { deleted: true } });
  return res.status(200).json(new ApiResponse(200, null, 'Card deleted'));
});

/** Move a card: `cardIds` is the full top-to-bottom order of the column it ends up in */
const moveCard = asyncHandler(async (req: Request, res: Response) => {
  const space = await findOwnedSpace(req);
  const card = await findOwnedCard(req);
  const columnId = assertColumn(space, req.body?.columnId);
  const cardIds: unknown = req.body?.cardIds;
  if (!Array.isArray(cardIds) || !cardIds.every(Number.isInteger) || !cardIds.includes(card.id)) {
    throw new ApiError(400, 'cardIds must list the cards of the column, including this one');
  }

  await prisma.$transaction([
    prisma.kanbanCard.update({ where: { id: card.id }, data: { columnId } }),
    // Only cards still in this column on this page: a stale list can't drag others along
    ...cardIds.map((id: number, order) =>
      prisma.kanbanCard.updateMany({
        where: { id, spaceId: space.id, pageId: card.pageId, columnId },
        data: { order },
      }),
    ),
  ]);
  return res.status(200).json(new ApiResponse(200, null, 'Card moved'));
});

export { getCards, createCard, updateCard, deleteCard, moveCard };
