import { Request, Response } from 'express';
import { prisma } from '../../prisma/prismaClient.js';
import asyncHandler from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';

const exportUserData = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const { format } = req.query; // 'json' or 'txt'

  if (!userId) {
    throw new ApiError(401, 'Unauthorized');
  }

  const userIdNum = Number(userId);

  // Fetch all user data
  const user = await prisma.user.findUnique({
    where: { id: userIdNum, deleted: false },
    include: {
      subjects: {
        where: { deleted: false },
        include: { subjectLogs: { where: { deleted: false } } },
      },
      habits: {
        where: { deleted: false },
        include: { log: { where: { deleted: false } } },
      },
      toDo: {
        where: { deleted: false },
        include: { toDoLog: { where: { deleted: false } } },
      },
      dailyRatings: true,
      spaces: {
        where: { deleted: false },
        orderBy: { order: 'asc' },
        include: {
          textBoxes: { where: { deleted: false } },
          cards: { where: { deleted: false } },
          pages: true, // a note's or card's pageId says which day/week/month it is from
        },
      },
    },
  });

  if (!user) {
    throw new ApiError(404, 'User not found');
  }

  // Sanitize data (remove password hashes, internal IDS if necessary, but here we just export pure JSON)
  const exportData = {
    user: {
      email: user.email,
      name: user.name,
      createdAt: user.createdAt,
    },
    subjects: user.subjects,
    habits: user.habits,
    todos: user.toDo,
    dailyRatings: user.dailyRatings,
    workspaces: user.spaces,
    exportedAt: new Date().toISOString(),
  };

  if (format === 'txt') {
    // Generate simple text summary
    const txtContent = `
Openpumta Data Export
Generated: ${exportData.exportedAt}
User: ${exportData.user.name} (${exportData.user.email})

-- Subjects (${exportData.subjects.length}) --
${exportData.subjects.map((s: any) => `- ${s.name} (Goal: ${s.goalWorkSecs / 3600} hrs)`).join('\n')}

-- Habits (${exportData.habits.length}) --
${exportData.habits.map((h: any) => `- ${h.name} (Logs: ${h.log.length})`).join('\n')}

-- Tasks (${exportData.todos.length}) --
${exportData.todos.map((t: any) => `- ${t.title} (${t.status})`).join('\n')}

-- Workspaces (${exportData.workspaces.length}) --
${exportData.workspaces.map((w: any) => `- ${w.name} (Notes: ${w.textBoxes.length}, Cards: ${w.cards.length})`).join('\n')}

-- Daily Ratings (${exportData.dailyRatings.length}) --
${exportData.dailyRatings.map((d: any) => `- [${d.date.toISOString().split('T')[0]}] Rating: ${d.rating}/5`).join('\n')}
    `.trim();

    res.setHeader('Content-disposition', 'attachment; filename=openpumta-export.txt');
    res.setHeader('Content-type', 'text/plain');
    return res.status(200).send(txtContent);
  }

  // Default to JSON
  res.setHeader('Content-disposition', 'attachment; filename=openpumta-export.json');
  res.setHeader('Content-type', 'application/json');
  return res.status(200).send(JSON.stringify(exportData, null, 2));
});

export { exportUserData };
