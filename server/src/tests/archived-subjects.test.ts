import { it, expect } from 'vitest';
import { prisma } from '../../prisma/prismaClient.js';
import { getDeletedSubjects } from '../controllers/subject.controller.js';
import { call, createUser, removeUser } from './helpers.js';

it('leaves deleted sessions out of the log count of an archived subject', async () => {
  const { id: userId } = await createUser();
  await prisma.subject.create({
    data: {
      userId,
      name: 'Math',
      deleted: true,
      subjectLogs: { create: [{}, { deleted: true }] },
    },
  });
  const { body } = await call(getDeletedSubjects, userId);
  expect(body.data[0]._count.subjectLogs).toBe(1);
  await removeUser(userId);
});
