import { mathsOutputSchema, type MathsRequest, type MathsOutput } from '../shared/maths-extraction';
import {
  mathsPrompt,
  validateMaths,
  validatePartialQuestions,
} from '../shared/ai-validators';
export { mathsPrompt, validateMaths, validatePartialQuestions };
import { geminiJSON } from './gemini';
import { inferxJSON } from './inferx';
import { APIError, freeModels, PRIORITY, parseModelJSON } from './models';
type Diagnostic = MathsOutput['diagnostics'][number];
const ref = (q: { number: number; part: string }) => `${q.number}-${q.part}`;
function diagnostic(provider: string, error: unknown): Diagnostic {
  const status = error instanceof APIError ? error.status : undefined;
  const message = error instanceof Error ? error.message : '';
  const timeout = error instanceof Error && /timeout|abort/i.test(error.name + ' ' + message);
  return {
    provider,
    outcome:
      status === 429
        ? 'capacity'
        : status === 401
          ? 'authentication'
          : timeout
            ? 'timeout'
            : /JSON|source|choice|question|incomplete/i.test(message)
              ? 'invalid-output'
              : 'unavailable',
    ...(status ? { status } : {}),
  };
}
export async function mathsAI(
  input: MathsRequest,
  key: string | undefined,
  bucket: R2Bucket,
  fetcher: typeof fetch = fetch,
  openrouterKey?: string,
  geminiKey?: string,
) {
  if (!key && !openrouterKey && !geminiKey)
    throw new APIError(
      503,
      'Question recovery is not configured. Successfully extracted questions are saved.',
    );
  const { skipCloudProviders, ...cacheInput } = input;
  const skip = new Set(skipCloudProviders ?? []);
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(cacheInput)),
  );
  const path =
    'owner/question-recovery/v2-' +
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('') +
    '.json';
  const cached = await bucket.get(path);
  if (cached) {
    const parsed = mathsOutputSchema.parse(await cached.json());
    return skip.size ? { ...parsed, failedCloudProviders: [...skip] } : parsed;
  }
  const deadline = Date.now() + 135000,
    collected = new Map<string, MathsOutput['questions'][number]>(),
    diagnostics: Diagnostic[] = [],
    failedCloudProviders: ('gemini' | 'inferx' | 'openrouter')[] = [];
  let unknownUnresolved: number[] = [];
  const remaining = () =>
    input.targets.filter(
      (n) =>
        !Array.from(collected.values()).some((q) => q.number === n) ||
        input.answers.filter((a) => a.number === n).some((a) => !collected.has(ref(a))),
    );
  const complete = () =>
    input.targets.length
      ? remaining().length === 0
      : collected.size > 0 && !unknownUnresolved.length;
  const accept = (raw: unknown, scope: MathsRequest, provider: string) => {
    const result = validatePartialQuestions(raw, scope);
    for (const q of result.questions) collected.set(ref(q), q);
    unknownUnresolved = result.unresolved;
    diagnostics.push({ provider, outcome: result.questions.length ? 'success' : 'invalid-output' });
  };
  const scopeFor = () => {
    const pending = input.targets.length ? remaining() : unknownUnresolved;
    return {
      ...input,
      targets: pending,
      answers: input.answers.filter(
        (a) => (!pending.length || pending.includes(a.number)) && !collected.has(ref(a)),
      ),
      exclude: [
        ...(input.exclude || []),
        ...Array.from(collected.values(), (q) => ({ number: q.number, part: q.part })),
      ],
    };
  };
  // Priority order requested by the app: OpenRouter first, then Gemini, then InferX.
  if (!complete() && openrouterKey && !skip.has('openrouter')) {
    try {
      const catalog = await freeModels(fetcher),
        vision = input.pages.some((p) => p.image);
      const models = [
        ...PRIORITY.map((id) => catalog.find((m) => m.id === id)),
        ...catalog.filter((m) => !PRIORITY.includes(m.id)),
      ]
        .filter((m) => m && (!vision || m.architecture?.input_modalities?.includes('image')))
        .slice(0, 10);
      for (let i = 0; i < models.length && !complete(); i++) {
        const model = models[i];
        if (!model || Date.now() > deadline - 1000) break;
        const provider = 'OpenRouter ' + model.id;
        const scope = scopeFor();
        try {
          const content: unknown[] = [
            {
              type: 'text',
              text: JSON.stringify({
                ...scope,
                pages: scope.pages.map(({ number, text }) => ({ number, text })),
              }),
            },
            ...scope.pages
              .filter((p) => p.image)
              .flatMap((p) => [
                { type: 'text', text: `Image for page ${p.number}:` },
                { type: 'image_url', image_url: { url: p.image } },
              ]),
          ];
          const milliseconds = Math.max(1000, Math.min(20000, deadline - Date.now()));
          const response = await fetcher('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + openrouterKey,
            },
            signal: AbortSignal.timeout(milliseconds),
            body: JSON.stringify({
              model: model.id,
              messages: [
                { role: 'system', content: mathsPrompt },
                { role: 'user', content },
              ],
              max_tokens: 8000,
              ...(model.supported_parameters?.includes('reasoning')
                ? { reasoning: { enabled: false } }
                : {}),
              ...(model.supported_parameters?.includes('response_format')
                ? { response_format: { type: 'json_object' } }
                : {}),
            }),
          });
          if (!response.ok) {
            const body = await response.text();
            const quota =
              response.status === 429 &&
              /free-models-per-day|daily.*free.*request|free.*requests.*per.day/i.test(body);
            diagnostics.push({
              provider,
              outcome: quota
                ? 'quota'
                : response.status === 429
                  ? 'capacity'
                  : response.status === 401
                    ? 'authentication'
                    : 'unavailable',
              status: response.status,
            });
            // Models on this account share the daily quota/key. Trying ten more
            // model names cannot repair an exhausted account or invalid credential.
            if (quota || response.status === 401) break;
            continue;
          }
          const data = (await response.json()) as any;
          if (data.choices?.[0]?.finish_reason === 'length')
            throw new Error('Incomplete JSON response');
          accept(parseModelJSON(data.choices?.[0]?.message?.content ?? ''), scope, provider);
        } catch (e) {
          diagnostics.push(diagnostic(provider, e));
        }
      }
    } catch (e) {
      diagnostics.push(diagnostic('OpenRouter catalog', e));
      failedCloudProviders.push('openrouter');
    }
    if (!complete() && !failedCloudProviders.includes('openrouter')) {
      failedCloudProviders.push('openrouter');
    }
  }
  if (!complete() && geminiKey && !skip.has('gemini')) {
    const { pages, ...metadata } = input;
    try {
      accept(
        await geminiJSON(mathsPrompt, metadata, geminiKey, fetcher, 65000, pages),
        input,
        'Gemini Flash',
      );
    } catch (error) {
      diagnostics.push(diagnostic('Gemini Flash', error));
      failedCloudProviders.push('gemini');
    }
  }
  // A replacement glyph/watermark must never silently exclude the text provider.
  // Send readable text to InferX even when image fallback is also available.
  if (!complete() && key && !skip.has('inferx') && input.pages.some((p) => p.text.trim().length > 30)) {
    const textInput = {
      ...scopeFor(),
      pages: input.pages.map(({ number, text }) => ({ number, text })),
    };
    try {
      accept(
        await inferxJSON(mathsPrompt, textInput, key, fetcher, geminiKey ? 35000 : 60000),
        textInput,
        'InferX DeepSeek',
      );
    } catch (e) {
      diagnostics.push(diagnostic('InferX DeepSeek', e));
      failedCloudProviders.push('inferx');
    }
  }
  const unresolved = input.targets.length ? remaining() : unknownUnresolved;
  const used = diagnostics.filter((d) => d.outcome === 'success').at(-1)?.provider;
  const metadata = used
    ? used.startsWith('OpenRouter ')
      ? { provider: 'OpenRouter', model: used.slice('OpenRouter '.length) }
      : used.startsWith('InferX')
        ? { provider: 'InferX', model: 'deepseek-v4.1-flash-1017-basic' }
        : { provider: 'Gemini', model: 'gemini-flash-latest' }
    : {};
  const result: MathsOutput = {
    questions: [...collected.values()],
    unresolved,
    diagnostics,
    ...metadata,
    ...(failedCloudProviders.length
      ? { failedCloudProviders: [...new Set(failedCloudProviders)] }
      : {}),
  };
  for (const d of diagnostics)
    console.info('Question recovery provider', {
      provider: d.provider,
      outcome: d.outcome,
      status: d.status,
    });
  if (!result.questions.length) {
    const summary =
      diagnostics
        .map(
          (d) =>
            `${d.provider}: ${d.outcome.replace('-', ' ')}${d.status ? ' (HTTP ' + d.status + ')' : ''}`,
        )
        .join('; ') || 'No compatible source-reading model was available';
    const limited =
      diagnostics.length > 0 &&
      diagnostics.every((d) => d.outcome === 'capacity' || d.outcome === 'quota');
    const error = new APIError(
      limited ? 429 : 503,
      `Could not recover ${input.targets.length ? 'questions ' + input.targets.join(', ') : 'this page'}. ${summary}. Extracted questions remain saved.`,
      limited ? 60 : undefined,
    );
    error.diagnostics = diagnostics;
    error.failedCloudProviders = [...new Set(failedCloudProviders)];
    throw error;
  }
  // Cache partial successes too. Resume requests carry only the missing numbers.
  await bucket.put(path, JSON.stringify(result), {
    httpMetadata: { contentType: 'application/json' },
  });
  return result;
}
