import request from 'supertest';
import { buildTestApp } from './helpers/testApp';

describe('documentation OpenAPI', () => {
  const app = buildTestApp().app;

  it('expose une spécification OpenAPI valide et les principaux modules', async () => {
    const response = await request(app).get('/api/docs/openapi.json');
    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe('3.1.0');
    expect(response.body.info.title).toContain("e-mailing universitaire");
    expect(response.body.paths['/auth/login'].post).toBeDefined();
    expect(response.body.paths['/messages'].post).toBeDefined();
    expect(response.body.paths['/admin/audit'].get).toBeDefined();
    expect(response.body.components.securitySchemes.bearerAuth.scheme).toBe('bearer');
  });

  it('sert Swagger UI avec une politique CSP dédiée', async () => {
    const response = await request(app).get('/api/docs');
    expect(response.status).toBe(200);
    expect(response.text).toContain('swagger-ui-bundle.js');
    expect(response.headers['content-security-policy']).toContain('frame-ancestors');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});
