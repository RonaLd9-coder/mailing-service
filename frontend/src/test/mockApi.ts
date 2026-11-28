import { vi } from 'vitest';

export interface MockRequest {
  url: URL;
  method: string;
  /** Corps JSON déjà décodé (ou FormData pour un envoi de fichier). */
  body: unknown;
  headers: Headers;
}

export interface MockReply {
  status?: number;
  body?: unknown;
}

export type MockHandler = MockReply | ((request: MockRequest) => MockReply | Promise<MockReply>);

export interface MockApi {
  fetch: ReturnType<typeof vi.fn>;
  requests: MockRequest[];
  /** Requêtes reçues pour « MÉTHODE /chemin ». */
  calls(key: string): MockRequest[];
}

/**
 * Remplace fetch par un faux serveur. Les routes sont de la forme « GET /api/users » (sans la query string).
 * Une route absente répond 404 : un test qui oublie une route échoue au lieu d'appeler le réseau.
 */
export function mockApi(routes: Record<string, MockHandler>): MockApi {
  const requests: MockRequest[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    let body: unknown = null;
    if (init?.body instanceof FormData) {
      body = init.body;
    } else if (typeof init?.body === 'string') {
      body = JSON.parse(init.body) as unknown;
    }
    const request: MockRequest = { url, method, body, headers };
    requests.push(request);

    const handler = routes[`${method} ${url.pathname}`];
    if (!handler) {
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: `Route non simulée : ${method} ${url.pathname}` }), {
        status: 404,
      });
    }
    const reply = typeof handler === 'function' ? await handler(request) : handler;
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(reply.body ?? null), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  vi.stubGlobal('fetch', fetchMock);

  return {
    fetch: fetchMock,
    requests,
    calls: (key) => requests.filter((request) => `${request.method} ${request.url.pathname}` === key),
  };
}
