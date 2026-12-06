import { geminiJSON, logProviderFailure } from './gemini';
import { inferxJSON } from './inferx';
import { type GeneralRequest, type GeneralOutput } from '../shared/general';
import { freeModels, PRIORITY, APIError, parseModelJSON } from './models';
import { generalPrompt, validateGeneral } from '../shared/ai-validators';
export { generalPrompt, validateGeneral };
export async function generalAI(
  input: GeneralRequest,
  key: string | undefined,
  bucket: R2Bucket,
  fetcher: typeof fetch = fetch,
  inferxKey?: string,
  geminiKey?: string,
) {
  const deadline = Date.now() + 150000;
  const { skipCloudProviders, ...cacheInput } = input;
  const skip = new Set(skipCloudProviders ?? []);
  const bytes = new TextEncoder().encode(JSON.stringify(cacheInput)),
    hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('');
  const path = 'owner/general/v2-' + hash + '.json',
    cached = await bucket.get(path);
  if (cached) {
    const data = (await cached.json()) as GeneralOutput;
    return skip.size ? { ...data, failedCloudProviders: [...skip] } : data;
  }
  const failedCloudProviders: ('gemini' | 'inferx' | 'openrouter')[] = [];
  const save = async (result: GeneralOutput, provider: string, model: string) => {
    const tagged: GeneralOutput = { ...result, provider, model };
    await bucket.put(path, JSON.stringify(tagged), {
      httpMetadata: { contentType: 'application/json' },
    });
    return failedCloudProviders.length
      ? { ...tagged, failedCloudProviders: [...failedCloudProviders] }
      : tagged;
  };
  if (geminiKey && !skip.has('gemini')) {
    try {
      const result = validateGeneral(
        await geminiJSON(generalPrompt, { area: input.area }, geminiKey, fetcher, 65000, input.pages),
        input,
      );
      return await save(result, 'Gemini', 'gemini-flash-latest');
    } catch (error) {
      logProviderFailure('Gemini Flash', error);
      failedCloudProviders.push('gemini');
    }
  }
  if (inferxKey && !skip.has('inferx') && !input.pages.some((p) => p.image)) {
    try {
      const result = validateGeneral(
        await inferxJSON(generalPrompt, input, inferxKey, fetcher, 40000),
        input,
      );
      return await save(result, 'InferX', 'deepseek-v4.1-flash-1017-basic');
    } catch (e) {
      failedCloudProviders.push('inferx');
      if (!key || skip.has('openrouter')) {
        if (e instanceof APIError) e.failedCloudProviders = [...failedCloudProviders];
        throw e;
      }
    }
  }
  if (!key || skip.has('openrouter')) {
    const err = new APIError(
      503,
      'Study extraction could not finish. Your PDF and completed pages are saved.',
    );
    err.failedCloudProviders = [...failedCloudProviders];
    throw err;
  }
  const catalog = await freeModels(fetcher),
    vision = input.pages.some((p) => p.image);
  const ranked = [
    ...PRIORITY.map((id) => catalog.find((m) => m.id === id)),
    ...catalog.filter((m) => !PRIORITY.includes(m.id)),
  ]
    .filter((m) => m && (!vision || m.architecture?.input_modalities?.includes('image')))
    .slice(0, 10);
  if (!ranked.length)
    throw new APIError(503, 'No compatible free model is available. Import progress is saved.');
  let rate = false;
  for (const m of ranked) {
    if (!m || Date.now() > deadline) break;
    try {
      const content: any[] = [
        {
          type: 'text',
          text: JSON.stringify({
            area: input.area,
            pages: input.pages.map(({ number, text }) => ({ number, text })),
          }),
        },
        ...input.pages
          .filter((p) => p.image)
          .flatMap((p) => [
            { type: 'text', text: `Image for page ${p.number}:` },
            { type: 'image_url', image_url: { url: p.image } },
          ]),
      ];
      const r = await fetcher('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        signal: AbortSignal.timeout(Math.max(1, Math.min(30000, deadline - Date.now()))),
        body: JSON.stringify({
          model: m.id,
          messages: [
            { role: 'system', content: generalPrompt },
            { role: 'user', content },
          ],
          max_tokens: 8000,
          ...(m.supported_parameters?.includes('reasoning')
            ? { reasoning: { enabled: false } }
            : {}),
          ...(m.supported_parameters?.includes('response_format')
            ? { response_format: { type: 'json_object' } }
            : {}),
        }),
      });
      const json = (await r.json()) as any;
      if (r.status === 401)
        throw new APIError(
          401,
          'The AI connection needs its server key updated. Your PDF is saved.',
        );
      if (r.status === 429 && /daily|per.day|free-models-per-day/i.test(JSON.stringify(json)))
        throw new APIError(
          429,
          'OpenRouter’s free daily quota is exhausted. Your PDF and completed pages are saved; retry after the reset.',
          86400,
        );
      if (!r.ok) {
        rate ||= r.status === 429;
        continue;
      }
      const result = validateGeneral(
        parseModelJSON(json.choices?.[0]?.message?.content ?? ''),
        input,
      );
      return await save(result, 'OpenRouter', m.id);
    } catch (e) {
      if (e instanceof APIError) {
        if (e.status === 401 || e.status === 429) failedCloudProviders.push('openrouter');
        e.failedCloudProviders = [...new Set([...failedCloudProviders])];
        throw e;
      }
    }
  }
  failedCloudProviders.push('openrouter');
  const err = new APIError(
    rate ? 429 : 503,
    rate
      ? 'Study-card extraction did not finish. OpenRouter reported rate limits; your PDF and completed pages are saved.'
      : 'Free models could not return valid source-based content. Your PDF and completed pages are saved; retry missing pages.',
    rate ? 60 : undefined,
  );
  err.failedCloudProviders = [...new Set(failedCloudProviders)];
  throw err;
}
