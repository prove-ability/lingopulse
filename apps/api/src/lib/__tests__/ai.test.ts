import { describe, expect, it, vi } from 'vitest';
import {
  buildTranslationPrompt,
  parseTranslationJson,
  translateBatchWithAi,
} from '../ai.js';

describe('AI batch translation helpers', () => {
  it('injects glossary, doNotTranslate, and tone rules into the prompt', () => {
    const prompt = buildTranslationPrompt({
      sourceLocale: 'en',
      targetLocale: 'ko',
      toneRule: '친근한 해요체 사용',
      glossary: [
        { sourceTerm: 'LingoPulse', doNotTranslate: true },
        {
          sourceTerm: 'Workspace',
          targetLocale: 'ko',
          targetTerm: '워크스페이스',
          doNotTranslate: false,
        },
        {
          sourceTerm: 'Workspace',
          targetLocale: 'ja',
          targetTerm: 'ワークスペース',
          doNotTranslate: false,
        },
      ],
      items: [
        {
          key: 'common:checkout.cta',
          sourceText: 'Start {planName}',
          contextNote: 'Primary button',
          maxLength: 20,
          placeholders: ['planName'],
        },
      ],
    });

    expect(prompt).toContain('DO NOT TRANSLATE');
    expect(prompt).toContain('워크스페이스');
    expect(prompt).not.toContain('ワークスペース');
    expect(prompt).toContain('친근한 해요체 사용');
    expect(prompt).toContain('LingoPulse josa syntax');
  });

  it('strips markdown code fences cleanly when parsing JSON output', () => {
    const parsed = parseTranslationJson('```json\n{"common:nav.pricing": "Pricing"}\n```');
    expect(parsed).toEqual({ 'common:nav.pricing': 'Pricing' });
  });

  it('calls Gemini REST API cleanly and returns parsed translations', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: '{"common:nav.pricing":"Pricing"}' }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const result = await translateBatchWithAi({
      provider: 'gemini',
      apiKey: 'test-key',
      sourceLocale: 'ko',
      targetLocale: 'en',
      glossary: [],
      items: [{ key: 'common:nav.pricing', sourceText: '요금제', placeholders: [] }],
      fetchImpl: fetchMock,
    });

    expect(result.provider).toBe('gemini');
    expect(result.translations).toEqual({ 'common:nav.pricing': 'Pricing' });
  });

  it('calls OpenAI chat completions cleanly and surfaces HTTP errors', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"common:nav.pricing":"Pricing"}' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const ok = await translateBatchWithAi({
      provider: 'openai',
      apiKey: 'sk-test',
      sourceLocale: 'ko',
      targetLocale: 'en',
      glossary: [],
      items: [{ key: 'common:nav.pricing', sourceText: '요금제', placeholders: [] }],
      fetchImpl: fetchMock,
    });
    expect(ok.translations['common:nav.pricing']).toBe('Pricing');

    const failFetch = vi.fn<typeof fetch>(
      async () => new Response('rate limited', { status: 429 })
    );
    await expect(
      translateBatchWithAi({
        provider: 'openai',
        apiKey: 'sk-test',
        sourceLocale: 'ko',
        targetLocale: 'en',
        glossary: [],
        items: [{ key: 'common:nav.pricing', sourceText: '요금제', placeholders: [] }],
        fetchImpl: failFetch,
      })
    ).rejects.toThrow('OpenAI API error (429)');
  });
});
