import { aiProxyRequestSchema } from '../../shared/ai-providers';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export default async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const text = await req.text();
    if (text.length > 8_000_000) return json({ error: 'Proxy payload too large' }, 413);
    const parsed = aiProxyRequestSchema.safeParse(JSON.parse(text));
    if (!parsed.success) return json({ error: 'Invalid AI proxy payload' }, 400);
    const target = new URL(parsed.data.url);
    if (target.protocol !== 'https:') {
      return json({ error: 'Only HTTPS provider URLs are allowed.' }, 400);
    }
    if (
      /^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.|\[::1\])/i.test(
        target.hostname,
      )
    ) {
      return json({ error: 'Private network hosts are not allowed.' }, 400);
    }
    const upstreamHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    for (const [k, v] of Object.entries(parsed.data.headers)) {
      const lower = k.toLowerCase();
      if (!['host', 'origin', 'referer', 'cookie', 'content-length'].includes(lower)) {
        upstreamHeaders[k] = v;
      }
    }
    const upstream = await fetch(target.toString(), {
      method: 'POST',
      headers: upstreamHeaders,
      body: JSON.stringify(parsed.data.body),
      signal: AbortSignal.timeout(parsed.data.timeoutMs),
    });
    const bodyText = await upstream.text();
    return new Response(bodyText, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : 'AI proxy request failed.' },
      502,
    );
  }
};

export const config = {
  path: '/api/ai-proxy',
};
