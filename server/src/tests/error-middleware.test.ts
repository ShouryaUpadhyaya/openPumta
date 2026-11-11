import { describe, it, expect, vi, afterEach } from 'vitest';
import { errorHandler } from '../middlewares/error.middleware.js';
import { startSubjectLog } from '../controllers/subject.controller.js';
import { ApiError } from '../utils/ApiError.js';
import { call } from './helpers.js';

const respondTo = (err: unknown) => {
  let status = 0;
  let body: any;
  const res: any = {
    status: (code: number) => ((status = code), res),
    json: (payload: unknown) => ((body = payload), res),
  };
  errorHandler(err, { method: 'GET', originalUrl: '/x' } as any, res, () => {});
  return { status, body };
};

afterEach(() => vi.restoreAllMocks());

describe('errorHandler', () => {
  it('turns a query with a malformed value into a 400 without showing the query', async () => {
    const err = await call(startSubjectLog, 1, { params: { subjectId: 'abc' } }).catch((e) => e);
    const { status, body } = respondTo(err);
    expect(status).toBe(400);
    expect(body.message).not.toContain('prisma');
  });

  it('logs unexpected errors and hides their message from the client', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = new Error('connect ECONNREFUSED 10.0.0.5:5432');
    const { status, body } = respondTo(err);
    expect(status).toBe(500);
    expect(body.message).toBe('Internal Server Error');
    expect(log).toHaveBeenCalledWith(expect.anything(), err);
  });

  it('keeps the message of deliberate and client errors', () => {
    expect(respondTo(new ApiError(404, 'Subject not found')).body.message).toBe(
      'Subject not found',
    );
    const tooLarge = Object.assign(new Error('request entity too large'), { statusCode: 413 });
    expect(respondTo(tooLarge)).toMatchObject({
      status: 413,
      body: { message: 'request entity too large' },
    });
  });
});
