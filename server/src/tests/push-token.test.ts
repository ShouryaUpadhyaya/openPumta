import { describe, it, expect, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '../../prisma/prismaClient.js';
import { savePushToken } from '../controllers/user.controller.js';
import { call, createUser, removeUser } from './helpers.js';

const users: number[] = [];
const newUser = async () => {
  const { id } = await createUser();
  users.push(id);
  return id;
};

afterEach(async () => {
  await Promise.all(users.splice(0).map(removeUser));
});

describe('saving a push token', () => {
  it('moves a device to the account that is signed in on it now', async () => {
    const [guest, member] = [await newUser(), await newUser()];
    const expoPushToken = `ExponentPushToken[${randomUUID()}]`;
    await call(savePushToken, guest, { body: { expoPushToken } });
    const { body } = await call(savePushToken, member, { body: { expoPushToken } });
    expect(body.data).toEqual({ expoPushToken });

    const owners = await prisma.user.findMany({ where: { expoPushToken }, select: { id: true } });
    expect(owners).toEqual([{ id: member }]);
  });
});
