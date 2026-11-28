import { Router } from 'express';
import { openApiDocument } from '../docs/openapi';

const swaggerHtml = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Documentation API — Service d'e-mailing</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  <style>body{margin:0;background:#fafafa}.topbar{display:none}</style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.addEventListener('load', function () {
      window.ui = SwaggerUIBundle({ url: '/api/docs/openapi.json', dom_id: '#swagger-ui', deepLinking: true, displayRequestDuration: true, persistAuthorization: false });
    });
  </script>
</body>
</html>`;

export function createDocsRouter(): Router {
  const router = Router();
  router.get('/openapi.json', (_req, res) => res.json(openApiDocument));
  router.get('/', (_req, res) => {
    // Swagger UI is loaded from its official CDN. Keep the exception limited to this documentation page.
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: https://unpkg.com; connect-src 'self'; font-src 'self' data: https://unpkg.com; frame-ancestors 'none'; base-uri 'self'",
    );
    res.type('html').send(swaggerHtml);
  });
  return router;
}
