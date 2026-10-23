/**
 * 丟棄式 stub worker（P0-6）。
 * 只做一件事：把收到的 Origin 標頭原樣回傳，並允許任何來源。
 * 不要部署到正式環境；用途結束即可刪除。
 */
export default {
  async fetch(request: Request): Promise<Response> {
    const origin = request.headers.get('Origin') ?? '(none)';
    const body = {
      origin,
      method: request.method,
      userAgent: request.headers.get('User-Agent') ?? '',
      referer: request.headers.get('Referer') ?? '',
      receivedAt: new Date().toISOString(),
    };

    return new Response(JSON.stringify(body, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': origin === '(none)' ? '*' : origin,
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        Vary: 'Origin',
        'Cache-Control': 'no-store',
      },
    });
  },
};
