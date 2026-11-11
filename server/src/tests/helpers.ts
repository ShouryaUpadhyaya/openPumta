import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { prisma } from '../../prisma/prismaClient.js';

export const createUser = (data: object = {}) =>
  prisma.user.create({ data: { email: `${randomUUID()}@example.com`, name: 'Test', ...data } });

/** Deletes the user; everything they own cascades */
export const removeUser = (id: number) => prisma.user.delete({ where: { id } });

/** Run a controller as `userId`; resolves with the response, rejects with what it passed to next() */
export function call(
  handler: RequestHandler,
  userId: number,
  { params = {}, query = {}, body = {} }: { params?: object; query?: object; body?: object } = {},
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    let status = 200;
    const res: any = {
      status(code: number) {
        status = code;
        return res;
      },
      setHeader: () => res,
      json: (payload: unknown) => (resolve({ status, body: payload }), res),
      send: (payload: unknown) => (resolve({ status, body: payload }), res),
    };
    handler({ user: { id: userId }, params, query, body } as any, res, reject);
  });
}
