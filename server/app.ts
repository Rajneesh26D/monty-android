import { lookupWord } from './reading';
import { lookupRequestSchema } from '../shared/reading';
import { parseQuestionSelection, formatQuestionSelection } from '../shared/question-selection';
import { geminiJSON, logProviderFailure } from './gemini';
import { inferxJSON } from './inferx';
import { mathsRequestSchema } from '../shared/maths-extraction';
import { mathsAI } from './maths';
import { multipart } from './multipart';
import { storeUpload } from './uploads';
import { processSchema } from '../shared/validation';
import { stateSchema } from '../shared/state-schema';
import { APIError, PRIORITY, parseModelJSON, runAI } from './models';
import { generalRequestSchema } from '../shared/general';
import { generalAI } from './general';
import { cachedAI } from './cache';
import { authorizeDevice, deviceRoutes } from './devices';
import { aiProxyRequestSchema } from '../shared/ai-providers';
interface Env {
  BUCKET: R2Bucket;
  OPENROUTER_API_KEY?: string;
  GEMINI_API_KEY?: string;
  INFERX_API_KEY?: string;
  MONTY_GATEWAY_ORIGIN?: string;
  OWNER_AUTH_TOKEN?: string;
}
type Assets = Record<string, { type: string; data: string }>;
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
// Hosted behind Sites owner-only authentication. Keep the Site private: the
// dispatch access boundary protects browser and service requests before this Worker.
export function createWorker(assets: Assets) {
  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const url = new URL(request.url),
        path = url.pathname;
      try {
        if (!path.startsWith('/api/')) {
          if (!['GET', 'HEAD'].includes(request.method))
            return new Response('Method not allowed', { status: 405 });
          const asset = assets[path === '/' ? '/index.html' : path];
          if (!asset) return new Response('Not found', { status: 404 });
          return new Response(
            request.method === 'HEAD'
              ? null
              : Uint8Array.from(atob(asset.data), (x) => x.charCodeAt(0)),
            {
              encodeBody: 'manual',
              headers: {
                'Content-Type': asset.type,
                'Content-Encoding': 'gzip',
                'Cache-Control': path.startsWith('/assets/')
                  ? 'private,max-age=31536000,immutable'
                  : 'no-cache',
                'X-Content-Type-Options': 'nosniff',
                'Referrer-Policy': 'same-origin',
              },
            },
          );
        }
        const origin = request.headers.get('Origin');
        if (origin && origin !== url.origin) return json({ error: 'Origin not allowed' }, 403);
        if (path === '/api/health')
          return json({
            ok: true,
            storage: !!env.BUCKET,
            ai: !!(env.GEMINI_API_KEY || env.INFERX_API_KEY || env.OPENROUTER_API_KEY),
          });
        if (!env.BUCKET)
          return json(
            { error: 'Online storage is temporarily unavailable. Your phone copy is safe.' },
            503,
          );
        if (!(await authorizeDevice(request, env.BUCKET, env.OWNER_AUTH_TOKEN)))
          return json(
            { error: 'This device connection expired or was revoked. Connect again in Settings.' },
            401,
          );
        const deviceResponse = await deviceRoutes(
          request,
          env.BUCKET,
          env.MONTY_GATEWAY_ORIGIN || '',
        );
        if (deviceResponse) return deviceResponse;
        // A single owner-private Site has one library, including access through the
        // platform's owner-authorized service token. No user-supplied object keys.
        if (path === '/api/state') {
          if (request.method === 'GET') {
            const object = await env.BUCKET.get('owner/library.json');
            return object
              ? new Response(
                  JSON.stringify({ state: await object.json(), revision: object.httpEtag }),
                  {
                    headers: {
                      'Content-Type': 'application/json',
                      'Cache-Control': 'no-store',
                      ETag: object.httpEtag,
                    },
                  },
                )
              : json({ state: null });
          }
          if (request.method === 'PUT') {
            if (!request.headers.has('If-Match') && request.headers.get('If-None-Match') !== '*')
              return json({ error: 'A library revision is required.' }, 428);
            const text = await request.text();
            if (text.length > 15_000_000)
              return json({ error: 'Export a backup and split very large libraries.' }, 413);
            const result = stateSchema.safeParse(JSON.parse(text));
            if (!result.success) return json({ error: 'Invalid library backup.' }, 400);
            result.data.settings.backendUrl = '';
            const old = await env.BUCKET.get('owner/library.json');
            if (old) {
              const previous = (await old.json()) as { version: number; reading?: unknown };
              if (previous.reading && !result.data.reading)
                return json(
                  { error: 'Refresh Monty or update Android to keep your article library.' },
                  409,
                );
              if (previous.version === 2 && result.data.version !== 2)
                return json(
                  { error: 'Monty has been updated. Refresh this page to keep all your progress.' },
                  409,
                );
              if (previous.version === 1 && result.data.version === 2) {
                const existingBackup = await env.BUCKET.get('owner/backups/v1-before-monty.json');
                if (!existingBackup)
                  await env.BUCKET.put(
                    'owner/backups/v1-before-monty.json',
                    JSON.stringify(previous),
                  );
              }
            }
            if (result.data.version === 2 && !result.data.monty)
              return json({ error: 'Monty workspace missing' }, 400);
            // Older open tabs may still send nested folders. Preserve all folder IDs
            // and their contents while enforcing one level for every client.
            if (result.data.monty)
              for (const folder of Object.values(result.data.monty.folders)) folder.parentId = null;
            const conditions = new Headers();
            const match = request.headers.get('If-Match');
            if (match) conditions.set('If-Match', match.replace(/^W\//, ''));
            else conditions.set('If-None-Match', '*');
            const saved = await env.BUCKET.put('owner/library.json', JSON.stringify(result.data), {
              onlyIf: conditions,
              httpMetadata: { contentType: 'application/json' },
            });
            return saved
              ? json({ ok: true, revision: saved.httpEtag }, 200, { ETag: saved.httpEtag })
              : json({ error: 'The online copy changed. Your phone copy is safe.' }, 412);
          }
        }
        const file = path.match(/^\/api\/pdfs\/([A-Za-z0-9_-]{1,100})$/);
        if (file) {
          const key = 'owner/pdfs/' + file[1] + '.pdf';
          const parts = await multipart(request, env.BUCKET, key, true);
          if (parts) return parts;
          if (request.method === 'GET') {
            const object = await env.BUCKET.get(key);
            return object
              ? new Response(object.body, {
                  headers: {
                    'Content-Type': 'application/pdf',
                    'Cache-Control': 'private,no-store',
                  },
                })
              : json({ error: 'PDF not found' }, 404);
          }
          if (request.method === 'DELETE') {
            await env.BUCKET.delete(key);
            return json({ ok: true });
          }
          if (request.method === 'PUT') {
            await storeUpload(request, env.BUCKET, key, 'application/pdf', true);
            return json({ ok: true });
          }
        }
        const attachment = path.match(/^\/api\/files\/([A-Za-z0-9_-]{1,100})$/);
        if (attachment) {
          const key = 'owner/files/' + attachment[1];
          const parts = await multipart(request, env.BUCKET, key);
          if (parts) return parts;
          if (request.method === 'GET') {
            const file = await env.BUCKET.get(key);
            if (!file) return json({ error: 'File not found' }, 404);
            return new Response(file.body, {
              headers: {
                'Content-Type': file.httpMetadata?.contentType ?? 'application/octet-stream',
                'Content-Disposition': 'attachment',
                'Cache-Control': 'private,no-store',
                'X-Content-Type-Options': 'nosniff',
              },
            });
          }
          if (request.method === 'PUT') {
            const mime = request.headers.get('Content-Type') ?? 'application/octet-stream';
            await storeUpload(request, env.BUCKET, key, mime);
            return json({ ok: true });
          }
          if (request.method === 'DELETE') {
            await env.BUCKET.delete(key);
            return json({ ok: true });
          }
        }
        if (path === '/api/agents') {
          const loadRetired = async (): Promise<string[]> => {
            const obj = await env.BUCKET.get('owner/ai-settings.json');
            if (!obj) return [];
            const data = (await obj.json()) as { retired?: unknown };
            return Array.isArray(data?.retired) ? data.retired.filter((x): x is string => typeof x === 'string') : [];
          };
          if (request.method === 'GET') {
            const retired = await loadRetired();
            return json({
              agents: [
                {
                  id: 'gemini',
                  name: 'Cloud Gemini (Worker Secret)',
                  configured: !!env.GEMINI_API_KEY,
                  retired: retired.includes('gemini'),
                  costLabel: 'Free tier / Server key',
                  models: ['gemini-flash-latest'],
                },
                {
                  id: 'inferx',
                  name: 'Cloud InferX DeepSeek (Worker Secret)',
                  configured: !!env.INFERX_API_KEY,
                  retired: retired.includes('inferx'),
                  costLabel: 'Free tier / Server key',
                  models: ['deepseek-v4.1-flash-1017-basic'],
                },
                {
                  id: 'openrouter',
                  name: 'Cloud OpenRouter Free Pool (Worker Secret)',
                  configured: !!env.OPENROUTER_API_KEY,
                  retired: retired.includes('openrouter'),
                  costLabel: '$0 OpenRouter :free pool',
                  models: PRIORITY,
                },
              ],
            });
          }
          if (request.method === 'PUT') {
            const body = (await request.json()) as { retired?: unknown };
            const retired = Array.isArray(body?.retired)
              ? body.retired.filter((x): x is 'gemini' | 'inferx' | 'openrouter' =>
                  x === 'gemini' || x === 'inferx' || x === 'openrouter',
                )
              : [];
            await env.BUCKET.put('owner/ai-settings.json', JSON.stringify({ retired }), {
              httpMetadata: { contentType: 'application/json' },
            });
            return json({ ok: true, retired });
          }
        }
        if (path === '/api/extract' && request.method === 'POST') {
          const settingsObj = await env.BUCKET.get('owner/ai-settings.json');
          const retiredCloud: string[] = settingsObj
            ? (((await settingsObj.json()) as { retired?: string[] })?.retired ?? [])
            : [];
          const geminiKey = retiredCloud.includes('gemini') ? undefined : env.GEMINI_API_KEY;
          const inferxKey = retiredCloud.includes('inferx') ? undefined : env.INFERX_API_KEY;
          const openrouterKey = retiredCloud.includes('openrouter') ? undefined : env.OPENROUTER_API_KEY;
          const text = await request.text();
          if (text.length > 8000000) return json({ error: 'Processing chunk too large' }, 413);
          const body = JSON.parse(text);
          const skipCloud = Array.isArray(body.skipCloudProviders)
            ? (body.skipCloudProviders as string[])
            : [];
          const effectiveGeminiKey = skipCloud.includes('gemini') ? undefined : geminiKey;
          const effectiveInferxKey = skipCloud.includes('inferx') ? undefined : inferxKey;
          const effectiveOpenrouterKey = skipCloud.includes('openrouter') ? undefined : openrouterKey;
          if (
            body.task === 'recover-questions' ||
            (body.area === 'maths' && body.task !== 'study')
          ) {
            const parsed = mathsRequestSchema.safeParse(body);
            if (!parsed.success) return json({ error: 'Invalid maths source pages' }, 400);
            return json(
              await mathsAI(
                parsed.data,
                effectiveInferxKey,
                env.BUCKET,
                fetch,
                effectiveOpenrouterKey,
                effectiveGeminiKey,
              ),
            );
          }
          const parsed = generalRequestSchema.safeParse(body);
          if (!parsed.success) return json({ error: 'Invalid study pages' }, 400);
          if (!effectiveGeminiKey && !effectiveOpenrouterKey && !effectiveInferxKey)
            return json({ error: 'AI is unavailable or retired; your import is saved.' }, 503);
          return json(
            await generalAI(
              parsed.data,
              effectiveOpenrouterKey,
              env.BUCKET,
              fetch,
              effectiveInferxKey,
              effectiveGeminiKey,
            ),
          );
        }
        if (path === '/api/process' && request.method === 'POST') {
          if (!request.headers.get('Content-Type')?.includes('application/json'))
            return json({ error: 'Expected JSON' }, 415);
          if (Number(request.headers.get('Content-Length') || 0) > 8_000_000)
            return json({ error: 'Batch too large' }, 413);
          const text = await request.text();
          if (text.length > 8_000_000) return json({ error: 'Batch too large' }, 413);
          const raw = JSON.parse(text);
          if (raw.mode === 'article-word') {
            const input = lookupRequestSchema.safeParse(raw);
            if (!input.success)
              return json({ error: 'Select a single English word from the article.' }, 400);
            return json(
              await lookupWord(
                input.data,
                env.OPENROUTER_API_KEY,
                env.BUCKET,
                fetch,
                env.GEMINI_API_KEY,
              ),
            );
          }
          if (raw.mode === 'question-selection') {
            if (
              typeof raw.text !== 'string' ||
              raw.text.length > 2000 ||
              !Number.isSafeInteger(raw.total) ||
              raw.total < 1 ||
              raw.total > 100000
            )
              return json({ error: 'Invalid question selection' }, 400);
            try {
              return json({
                selection: formatQuestionSelection(parseQuestionSelection(raw.text, raw.total)),
              });
            } catch {}
            if (!env.GEMINI_API_KEY && !env.INFERX_API_KEY && !env.OPENROUTER_API_KEY)
              return json(
                { error: 'AI interpretation is unavailable. Enter explicit numbers and ranges.' },
                503,
              );
            const prompt =
              'Interpret only a question-number selection. Return JSON {"selection":"1,2,5 to 20"}. Ranges are inclusive. Do not invent numbers. If ambiguous return {"selection":""}.';
            const selection = (result: unknown) => {
              const value = (result as { selection?: unknown } | null)?.selection;
              if (typeof value !== 'string') throw new Error('Invalid selection');
              return formatQuestionSelection(parseQuestionSelection(value, raw.total));
            };
            const input = { text: raw.text, total: raw.total };
            if (env.GEMINI_API_KEY) {
              try {
                return json({
                  selection: selection(
                    await geminiJSON(prompt, input, env.GEMINI_API_KEY, fetch, 35000),
                  ),
                });
              } catch (error) {
                logProviderFailure('Gemini Flash', error);
              }
            }
            if (env.INFERX_API_KEY) {
              try {
                return json({
                  selection: selection(
                    await inferxJSON(prompt, input, env.INFERX_API_KEY, fetch, 30000),
                  ),
                });
              } catch (error) {
                logProviderFailure('InferX', error);
              }
            }
            if (env.OPENROUTER_API_KEY) {
              const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: 'Bearer ' + env.OPENROUTER_API_KEY,
                },
                signal: AbortSignal.timeout(45000),
                body: JSON.stringify({
                  model: PRIORITY[0],
                  messages: [
                    { role: 'system', content: prompt },
                    { role: 'user', content: JSON.stringify({ text: raw.text, total: raw.total }) },
                  ],
                  max_tokens: 1000,
                }),
              });
              if (!response.ok)
                return json(
                  { error: 'AI is busy. You can still use explicit numbers and ranges.' },
                  503,
                );
              try {
                const data = (await response.json()) as any;
                return json({
                  selection: selection(parseModelJSON(data.choices?.[0]?.message?.content ?? '')),
                });
              } catch {}
            }
            return json(
              {
                error:
                  'Could not interpret safely. Please use explicit question numbers and ranges.',
              },
              400,
            );
          }
          const parsed = processSchema.safeParse(raw);
          if (!parsed.success) return json({ error: 'Invalid processing batch' }, 400);
          const input = parsed.data;
          if (
            (input.mode === 'discover' && !input.pages.length) ||
            (input.mode === 'enrich' &&
              (!input.entries.length || input.entries.some((e) => !e.candidateId)))
          )
            return json({ error: 'Supply source pages or vocabulary candidates' }, 400);
          const settingsObj = await env.BUCKET.get('owner/ai-settings.json');
          const retiredCloud: string[] = settingsObj
            ? (((await settingsObj.json()) as { retired?: string[] })?.retired ?? [])
            : [];
          const skipCloud = input.skipCloudProviders ?? [];
          const geminiKey =
            retiredCloud.includes('gemini') || skipCloud.includes('gemini')
              ? undefined
              : env.GEMINI_API_KEY;
          const inferxKey =
            retiredCloud.includes('inferx') || skipCloud.includes('inferx')
              ? undefined
              : env.INFERX_API_KEY;
          const openrouterKey =
            retiredCloud.includes('openrouter') || skipCloud.includes('openrouter')
              ? undefined
              : env.OPENROUTER_API_KEY;
          if (!geminiKey && !inferxKey && !openrouterKey)
            return json({ error: 'AI is temporarily unavailable or retired. Your import is saved.' }, 503);
          return json(
            await cachedAI(
              input,
              openrouterKey ?? '',
              env.BUCKET,
              (batch, key, beforeCall) =>
                runAI(batch, key, beforeCall, fetch, geminiKey, inferxKey),
            ),
          );
        }
        if (path === '/api/ai-proxy' && request.method === 'POST') {
          const text = await request.text();
          if (text.length > 8_000_000) return json({ error: 'Proxy payload too large' }, 413);
          const parsed = aiProxyRequestSchema.safeParse(JSON.parse(text));
          if (!parsed.success) return json({ error: 'Invalid AI proxy payload' }, 400);
          const target = new URL(parsed.data.url);
          if (target.protocol !== 'https:') return json({ error: 'Only HTTPS provider URLs are allowed.' }, 400);
          if (/^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.|\[::1\])/i.test(target.hostname))
            return json({ error: 'Private network hosts are not allowed.' }, 400);
          const upstreamHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
          for (const [k, v] of Object.entries(parsed.data.headers)) {
            const lower = k.toLowerCase();
            if (!['host', 'origin', 'referer', 'cookie', 'content-length'].includes(lower))
              upstreamHeaders[k] = v;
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
        }
        return json({ error: 'Not found' }, 404);
      } catch (error) {
        if (error instanceof APIError)
          return json(
            {
              error: error.message,
              retryAfter: error.retryAfter,
              diagnostics: error.diagnostics,
              failedCloudProviders: error.failedCloudProviders,
            },
            error.status,
            error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {},
          );
        if (error instanceof SyntaxError) return json({ error: 'Invalid JSON' }, 400);
        return json(
          {
            error:
              'The service is temporarily unavailable. Your phone copy is safe; retry shortly.',
          },
          503,
        );
      }
    },
  };
}
