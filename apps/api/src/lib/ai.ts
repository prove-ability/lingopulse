import type { GlossaryRule } from '@lingopulse/core';

export type AiProviderName = 'gemini' | 'openai';

export interface AiTranslateItemInput {
  key: string;
  sourceText: string;
  contextNote?: string | null;
  maxLength?: number | null;
  placeholders: string[];
}

export interface AiTranslateRequest {
  provider: AiProviderName;
  apiKey: string;
  model?: string;
  sourceLocale: string;
  targetLocale: string;
  items: AiTranslateItemInput[];
  glossary: GlossaryRule[];
  toneRule?: string;
  fetchImpl?: typeof fetch;
}

export interface AiTranslateResult {
  translations: Record<string, string>;
  provider: AiProviderName;
  model: string;
}

/**
 * Builds a compact, deterministic JSON-only batch translation prompt.
 * Injects glossary terms, do-not-translate rules, tone rules, maxLength hints,
 * and strict placeholder preservation instructions.
 */
export function buildTranslationPrompt(params: {
  sourceLocale: string;
  targetLocale: string;
  items: AiTranslateItemInput[];
  glossary: GlossaryRule[];
  toneRule?: string;
}): string {
  const glossaryLines = params.glossary
    .filter((g) => !g.targetLocale || g.targetLocale === params.targetLocale)
    .map((g) =>
      g.doNotTranslate
        ? `- "${g.sourceTerm}": DO NOT TRANSLATE (keep verbatim)`
        : `- "${g.sourceTerm}" -> "${g.targetTerm ?? g.sourceTerm}"${g.toneRule ? ` (note: ${g.toneRule})` : ''}`
    );

  const lines = [
    `You are a senior product localization engine translating UI strings from "${params.sourceLocale}" to "${params.targetLocale}".`,
    'Rules:',
    '1. Return ONLY a valid JSON object mapping each input "key" to its translated string. No markdown fences or commentary.',
    '2. Preserve every placeholder token like {name} or {count} verbatim. Never rename or drop placeholders.',
    params.targetLocale === 'ko'
      ? '3. For Korean particles after variables, prefer LingoPulse josa syntax like "{planName} {planName|으로/로}" when appropriate.'
      : '3. Keep translations concise and natural for UI components.',
  ];

  if (params.toneRule) {
    lines.push(`4. Brand tone rule: ${params.toneRule}`);
  }
  if (glossaryLines.length > 0) {
    lines.push('Glossary:', ...glossaryLines);
  }

  lines.push('Input items (JSON):', JSON.stringify(params.items));
  return lines.join('\n');
}

/**
 * Extracts a clean JSON object map from LLM text output (handles accidental ```json fences).
 */
export function parseTranslationJson(rawText: string): Record<string, string> {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const parsed: unknown = JSON.parse(unfenced);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI response must be a JSON object mapping keys to strings');
  }

  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof val === 'string') {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Calls Gemini or OpenAI REST API directly via Web `fetch` (V8 Isolate native, zero extra SDK deps).
 */
export async function translateBatchWithAi(
  req: AiTranslateRequest
): Promise<AiTranslateResult> {
  const fetchImpl = req.fetchImpl ?? fetch;
  const prompt = buildTranslationPrompt({
    sourceLocale: req.sourceLocale,
    targetLocale: req.targetLocale,
    items: req.items,
    glossary: req.glossary,
    toneRule: req.toneRule,
  });

  if (req.provider === 'gemini') {
    const model = req.model ?? 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(req.apiKey)}`;
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Gemini API returned empty content');

    return {
      translations: parseTranslationJson(text),
      provider: 'gemini',
      model,
    };
  }

  // OpenAI compatible chat completions
  const model = req.model ?? 'gpt-4o-mini';
  const res = await fetchImpl('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${req.apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI API returned empty content');

  return {
    translations: parseTranslationJson(text),
    provider: 'openai',
    model,
  };
}
