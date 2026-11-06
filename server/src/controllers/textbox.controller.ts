import { Request, Response } from 'express';
import { prisma } from '../../prisma/prismaClient.js';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { clockFor, ensureCurrentPage, resolvePageId } from '../workspace/pages.js';

// Ensure the text box exists, is live, and sits in one of the user's spaces
const assertOwnedTextBox = async (id: number, spaceId: number, userId: number) => {
  const textBox = await prisma.textBox.findFirst({
    where: { id, spaceId, deleted: false, space: { userId, deleted: false } },
  });
  if (!textBox) throw new ApiError(404, 'TextBox not found');
  return textBox;
};

const getTextBoxes = asyncHandler(async (req: Request, res: Response) => {
  const { spaceId } = req.params;
  const userId = req.user?.id;

  const space = await prisma.space.findFirst({
    where: { id: Number(spaceId), userId: Number(userId), deleted: false },
  });

  if (!space) throw new ApiError(404, 'Space not found');

  // Without ?pageId these are the boxes of a workspace that doesn't refresh
  const pageId = await resolvePageId(space.id, req.query.pageId);
  const textBoxes = await prisma.textBox.findMany({
    where: { spaceId: space.id, pageId, deleted: false },
    orderBy: { id: 'asc' },
  });

  return res.status(200).json(new ApiResponse(200, textBoxes, 'TextBoxes fetched'));
});

const createTextBox = asyncHandler(async (req: Request, res: Response) => {
  const { spaceId } = req.params;
  const { layout, content } = req.body;
  const userId = req.user?.id;

  const space = await prisma.space.findFirst({
    where: { id: Number(spaceId), userId: Number(userId), deleted: false },
  });

  if (!space) throw new ApiError(404, 'Space not found');

  const defaultLayout = {
    desktop: { x: 0, y: 0, width: 400, height: 300 },
    tablet: { x: 0, y: 0, width: 350, height: 300 },
    mobile: { x: 0, y: 0, width: '100%', height: 300 },
  };

  const newTextBox = await prisma.textBox.create({
    data: {
      spaceId: space.id,
      pageId: await resolvePageId(space.id, req.body.pageId),
      layout: layout || defaultLayout,
      content: content || [],
    },
  });

  return res.status(201).json(new ApiResponse(201, newTextBox, 'TextBox created'));
});

const updateTextBoxLayout = asyncHandler(async (req: Request, res: Response) => {
  const { id, spaceId } = req.params;
  const { layout } = req.body;

  if (!layout) throw new ApiError(400, 'Layout is required');
  await assertOwnedTextBox(Number(id), Number(spaceId), Number(req.user?.id));

  const updated = await prisma.textBox.update({
    where: { id: Number(id) },
    data: { layout },
  });

  return res.status(200).json(new ApiResponse(200, updated, 'TextBox layout updated'));
});

const updateTextBoxContent = asyncHandler(async (req: Request, res: Response) => {
  const { id, spaceId } = req.params;
  const { content } = req.body;

  if (!content) throw new ApiError(400, 'Content is required');
  await assertOwnedTextBox(Number(id), Number(spaceId), Number(req.user?.id));

  const updated = await prisma.textBox.update({
    where: { id: Number(id) },
    data: { content },
  });

  return res.status(200).json(new ApiResponse(200, updated, 'TextBox content updated'));
});

const deleteTextBox = asyncHandler(async (req: Request, res: Response) => {
  const { id, spaceId } = req.params;
  await assertOwnedTextBox(Number(id), Number(spaceId), Number(req.user?.id));

  await prisma.textBox.update({
    where: { id: Number(id) },
    data: { deleted: true },
  });

  return res.status(200).json(new ApiResponse(200, null, 'TextBox deleted'));
});
const moveTextBox = asyncHandler(async (req: Request, res: Response) => {
  const { id, spaceId } = req.params;
  const { targetSpaceId } = req.body;
  const userId = req.user?.id;

  if (!targetSpaceId) throw new ApiError(400, 'targetSpaceId is required');

  // Verify source space belongs to the user
  const sourceSpace = await prisma.space.findFirst({
    where: { id: Number(spaceId), userId: Number(userId), deleted: false },
  });
  if (!sourceSpace) throw new ApiError(404, 'Source space not found');

  // Verify target space belongs to the user
  const targetSpace = await prisma.space.findFirst({
    where: { id: Number(targetSpaceId), userId: Number(userId), deleted: false },
  });
  if (!targetSpace) throw new ApiError(404, 'Target space not found');

  // Verify the text box exists and belongs to the source space
  const textBox = await prisma.textBox.findFirst({
    where: { id: Number(id), spaceId: Number(spaceId), deleted: false },
  });
  if (!textBox) throw new ApiError(404, 'TextBox not found');

  // Into a workspace that refreshes, it lands on today's / this week's / this month's page
  const page = await ensureCurrentPage(targetSpace.id, await clockFor(Number(userId)));
  const updated = await prisma.textBox.update({
    where: { id: Number(id) },
    data: { spaceId: targetSpace.id, pageId: page?.id ?? null },
  });

  return res.status(200).json(new ApiResponse(200, updated, 'TextBox moved'));
});

export {
  getTextBoxes,
  createTextBox,
  updateTextBoxLayout,
  updateTextBoxContent,
  deleteTextBox,
  moveTextBox,
};
