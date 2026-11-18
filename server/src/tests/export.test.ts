import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import { exportUserData } from '../controllers/export.controller.js';
import { call, createUser, removeUser } from './helpers.js';

let userId: number;

beforeAll(async () => {
  userId = (await createUser()).id;
  await prisma.toDo.createMany({
    data: [
      { userId, title: 'Keep me', description: '' },
      { userId, title: 'Deleted task', description: '', deleted: true },
    ],
  });
  await prisma.space.create({
    data: {
      userId,
      name: 'Semester',
      textBoxes: { create: [{ content: [{ text: 'my note' }] }, { deleted: true }] },
      cards: {
        create: [
          { title: 'My card', columnId: 'todo' },
          { title: 'Old card', columnId: 'todo', deleted: true },
        ],
      },
    },
  });
  await prisma.space.create({ data: { userId, name: 'Deleted space', deleted: true } });
});

afterAll(() => removeUser(userId));

describe('data export', () => {
  it('includes workspaces with their notes and leaves deleted items out', async () => {
    const { body } = await call(exportUserData, userId, { query: { format: 'json' } });
    const data = JSON.parse(body);
    expect(data.todos.map((t: any) => t.title)).toEqual(['Keep me']);
    expect(data.workspaces.map((w: any) => w.name)).toEqual(['Semester']);
    expect(data.workspaces[0].textBoxes).toHaveLength(1);
    expect(data.workspaces[0].textBoxes[0].content).toEqual([{ text: 'my note' }]);
    expect(data.workspaces[0].cards.map((c: any) => c.title)).toEqual(['My card']);
  });

  it('lists tasks and workspaces in the text version', async () => {
    const { body } = await call(exportUserData, userId, { query: { format: 'txt' } });
    expect(body).toContain('- Keep me (PENDING)');
    expect(body).toContain('- Semester (Notes: 1, Cards: 1)');
    expect(body).not.toContain('Deleted');
  });
});
