import request from 'supertest';
import { HealthService } from '../src/services/HealthService';
import { buildTestApp } from './helpers/testApp';

function buildApp(databaseOk: boolean, redisOk: boolean) {
  const health = new HealthService(
    {
      ping: async () => {
        if (!databaseOk) throw new Error('base indisponible');
      },
    },
    {
      ping: async () => {
        if (!redisOk) throw new Error('redis indisponible');
        return 'PONG';
      },
    },
  );
  return buildTestApp({ health }).app;
}

describe('GET /api/health', () => {
  it('renvoie 200 quand tout est opérationnel', async () => {
    const response = await request(buildApp(true, true)).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.checks).toEqual({ database: 'up', redis: 'up' });
  });

  it('renvoie 503 quand la base est indisponible', async () => {
    const response = await request(buildApp(false, true)).get('/api/health');
    expect(response.status).toBe(503);
    expect(response.body.status).toBe('degraded');
    expect(response.body.checks).toEqual({ database: 'down', redis: 'up' });
  });

  it('renvoie 503 quand Redis est indisponible', async () => {
    const response = await request(buildApp(true, false)).get('/api/health');
    expect(response.status).toBe(503);
    expect(response.body.checks).toEqual({ database: 'up', redis: 'down' });
  });
});

describe('routes inconnues', () => {
  it("renvoie 404 au format d'erreur standard", async () => {
    const response = await request(buildApp(true, true)).get('/api/inconnue');
    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      code: 'NOT_FOUND',
      message: 'Route introuvable',
      details: null,
    });
  });
});
