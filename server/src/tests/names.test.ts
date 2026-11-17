import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { RequestHandler } from 'express';
import { createHabit, deleteHabit, updateHabit } from '../controllers/habit.controller.js';
import { createSubject, deleteSubject, updateSubject } from '../controllers/subject.controller.js';
import { call, createUser, removeUser } from './helpers.js';

let userId: number;

beforeEach(async () => {
  userId = (await createUser()).id;
});

afterEach(() => removeUser(userId));

describe.each<[string, RequestHandler, RequestHandler, RequestHandler]>([
  ['habit', createHabit, updateHabit, deleteHabit],
  ['subject', createSubject, updateSubject, deleteSubject],
])('%s names', (kind, create, update, remove) => {
  const add = async (name: unknown) => (await call(create, userId, { body: { name } })).body.data;
  const rename = async (id: number, name: unknown) =>
    (await call(update, userId, { params: { id }, body: { name } })).body.data;
  const archive = (id: number) => call(remove, userId, { params: { id } });

  it('restores the archived one only when the name is really the same', async () => {
    const old = await add('100 pushups');
    await archive(old.id);

    // % and _ are wildcards in SQL and a trailing backslash is an error
    for (const name of ['100%', '___ pushups', '100 pushups\\']) {
      expect(await add(name)).toMatchObject({ name });
    }
    expect(await add('100 Pushups')).toMatchObject({ id: old.id, restored: true });
  });

  it('rejects blank names and trims the rest', async () => {
    const { id } = await add('  Read ');
    expect(await rename(id, ' Write ')).toMatchObject({ name: 'Write' });
    for (const name of ['', '   ', 5]) {
      await expect(add(name)).rejects.toMatchObject({ statusCode: 400 });
      await expect(rename(id, name)).rejects.toMatchObject({ statusCode: 400 });
    }
  });

  it('says what a taken name collides with', async () => {
    const [first, second] = [await add('Read'), await add('Write')];
    const active = { statusCode: 409, message: `You already have a ${kind} called "Read"` };
    await expect(add('Read')).rejects.toMatchObject(active);
    await expect(rename(second.id, 'Read')).rejects.toMatchObject(active);

    await archive(first.id);
    await expect(rename(second.id, 'Read')).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('archived'),
    });
    expect(await rename(second.id, 'Write')).toMatchObject({ name: 'Write' });
  });
});
