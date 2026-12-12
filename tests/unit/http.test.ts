import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { AppError } from '../../src/common/AppError';
import { errorHandler } from '../../src/middleware/errorHandler';
import { idParams, validate } from '../../src/middleware/validate';

// A tiny app with just the middleware under test: no database needed.
const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.get(
    '/items/:id',
    validate({
      params: idParams,
      query: z.object({ limit: z.coerce.number().int().max(50).default(10) }),
    }),
    (req, res) => res.json({ id: req.params.id, query: req.query }),
  );
  app.post('/items', validate({ body: z.object({ name: z.string().min(2) }) }), (req, res) =>
    res.status(201).json(req.body),
  );
  app.get('/boom', () => {
    throw new Error('database password is hunter2');
  });
  app.get('/forbidden', () => {
    throw AppError.forbidden('Not yours');
  });
  app.get('/async', async () => {
    await Promise.resolve();
    throw AppError.notFound('Gone');
  });
  app.use(errorHandler);
  return app;
};

describe('validate middleware', () => {
  const app = buildApp();

  it('parses and coerces query values, applying defaults', async () => {
    const id = 'a'.repeat(24);
    const res = await request(app).get(`/items/${id}?limit=5`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id, query: { limit: 5 } });
    expect((await request(app).get(`/items/${id}`)).body.query).toEqual({ limit: 10 });
  });

  it('returns 400 with per-field details', async () => {
    const res = await request(app).get('/items/not-an-id');
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([expect.objectContaining({ field: 'id' })]);
  });

  it('rejects out-of-range query values', async () => {
    const res = await request(app).get(`/items/${'a'.repeat(24)}?limit=500`);
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([expect.objectContaining({ field: 'limit' })]);
  });

  it('strips unknown body fields (no mass assignment)', async () => {
    const res = await request(app).post('/items').send({ name: 'ok', role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ name: 'ok' });
  });
});

describe('error handler', () => {
  const app = buildApp();

  it('uses the status of an AppError', async () => {
    const res = await request(app).get('/forbidden');
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('Not yours');
  });

  it('catches errors thrown in async handlers (Express 5)', async () => {
    expect((await request(app).get('/async')).status).toBe(404);
  });

  it('hides the details of unexpected errors', async () => {
    const res = await request(app).get('/boom');
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
  });
});
