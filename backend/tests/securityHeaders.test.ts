import request from 'supertest';
import { buildTestApp } from './helpers/testApp';

describe('en-têtes de sécurité HTTP', () => {
  it('applique les protections Helmet et masque Express', async () => {
    const response = await request(buildTestApp().app).get('/api/health');
    expect(response.status).toBe(200);
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBeDefined();
    expect(response.headers['referrer-policy']).toBeDefined();
    expect(response.headers['content-security-policy']).toBeDefined();
  });
});
