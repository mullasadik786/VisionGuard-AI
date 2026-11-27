import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import type { ModelFacingTask } from '../types.ts';

export interface ModelAdapterInput {
  task: ModelFacingTask; // Strictly sanitized: zero ground truth or scene manifest
  imageBase64: string;
  mimeType: 'image/png';
}

export interface ModelAdapterOutput {
  rawResponse: string;
  latencyMs: number;
  estimatedCostUsd: number | null;
  tokenUsage?: { inputTokens?: number; outputTokens?: number };
}

export interface MultimodalModelAdapter {
  id: string;
  name: string;
  provider: string;
  modelSlug: string;
  isDemo: boolean;
  isConfigured: () => boolean;
  description: string;
  evaluate: (input: ModelAdapterInput) => Promise<ModelAdapterOutput>;
}

const SYSTEM_PROMPT = `You are a visual industrial safety inspector evaluating a single warehouse image.
Answer strictly based on what is directly visible in the image.
If required visual evidence is obscured or cannot be determined from the image, state "Cannot determine from image".
Follow the requested output format exactly without extra commentary.`;

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      // Do not retry auth/invalid key errors
      if (msg.includes('400') || msg.includes('401') || msg.includes('403') || msg.includes('API_KEY_INVALID')) {
        throw err;
      }
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastErr;
}

function createGeminiAdapter(
  id: string,
  name: string,
  modelSlug: string,
  description: string,
): MultimodalModelAdapter {
  return {
    id,
    name,
    provider: 'Google Gemini',
    modelSlug,
    isDemo: false,
    description,
    isConfigured: () => Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    async evaluate(input: ModelAdapterInput): Promise<ModelAdapterOutput> {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        throw new Error('GEMINI_API_KEY is not configured in server environment.');
      }
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const promptText = `Question: ${input.task.question}\nFormat Instruction: ${input.task.formatInstruction}`;
      const start = Date.now();
      const response = await withRetry(async () => {
        return ai.models.generateContent({
          model: modelSlug,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: input.mimeType,
                  data: input.imageBase64,
                },
              },
              { text: promptText },
            ],
          },
          config: {
            systemInstruction: SYSTEM_PROMPT,
          },
        });
      });
      const latencyMs = Date.now() - start;
      const usage = response.usageMetadata;
      const inTok = usage?.promptTokenCount ?? 0;
      const outTok = usage?.candidatesTokenCount ?? 0;
      const estimatedCostUsd =
        inTok || outTok ? Number(((inTok * 0.00000015) + (outTok * 0.0000006)).toFixed(6)) : null;

      return {
        rawResponse: (response.text ?? '').trim(),
        latencyMs,
        estimatedCostUsd,
        tokenUsage: { inputTokens: inTok, outputTokens: outTok },
      };
    },
  };
}

function createOpenAIAdapter(
  id: string,
  name: string,
  modelSlug: string,
  description: string,
): MultimodalModelAdapter {
  return {
    id,
    name,
    provider: 'OpenAI',
    modelSlug,
    isDemo: false,
    description,
    isConfigured: () => Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 8),
    async evaluate(input: ModelAdapterInput): Promise<ModelAdapterOutput> {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) {
        throw new Error('OPENAI_API_KEY is not configured in server environment.');
      }
      const start = Date.now();
      const data = await withRetry(async () => {
        const res = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: modelSlug,
            max_tokens: 200,
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text: `Question: ${input.task.question}\nFormat Instruction: ${input.task.formatInstruction}`,
                  },
                  {
                    type: 'image_url',
                    image_url: {
                      url: `data:${input.mimeType};base64,${input.imageBase64}`,
                    },
                  },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 200)}`);
        }
        return res.json() as Promise<{
          choices?: { message?: { content?: string } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        }>;
      });
      const latencyMs = Date.now() - start;
      const rawResponse = (data.choices?.[0]?.message?.content ?? '').trim();
      const inTok = data.usage?.prompt_tokens ?? 0;
      const outTok = data.usage?.completion_tokens ?? 0;
      const estimatedCostUsd =
        inTok || outTok ? Number(((inTok * 0.0000025) + (outTok * 0.00001)).toFixed(6)) : null;

      return {
        rawResponse,
        latencyMs,
        estimatedCostUsd,
        tokenUsage: { inputTokens: inTok, outputTokens: outTok },
      };
    },
  };
}

function createAnthropicAdapter(
  id: string,
  name: string,
  modelSlug: string,
  description: string,
): MultimodalModelAdapter {
  return {
    id,
    name,
    provider: 'Anthropic',
    modelSlug,
    isDemo: false,
    description,
    isConfigured: () => Boolean(process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim().length > 8),
    async evaluate(input: ModelAdapterInput): Promise<ModelAdapterOutput> {
      const apiKey = process.env.ANTHROPIC_API_KEY;
      if (!apiKey) {
        throw new Error('ANTHROPIC_API_KEY is not configured in server environment.');
      }
      const start = Date.now();
      const data = await withRetry(async () => {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: modelSlug,
            max_tokens: 200,
            system: SYSTEM_PROMPT,
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'image',
                    source: {
                      type: 'base64',
                      media_type: input.mimeType,
                      data: input.imageBase64,
                    },
                  },
                  {
                    type: 'text',
                    text: `Question: ${input.task.question}\nFormat Instruction: ${input.task.formatInstruction}`,
                  },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(30000),
        });
        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Anthropic API error (${res.status}): ${errText.slice(0, 200)}`);
        }
        return res.json() as Promise<{
          content?: { type: string; text?: string }[];
          usage?: { input_tokens?: number; output_tokens?: number };
        }>;
      });
      const latencyMs = Date.now() - start;
      const rawResponse = (data.content?.find((c) => c.type === 'text')?.text ?? '').trim();
      const inTok = data.usage?.input_tokens ?? 0;
      const outTok = data.usage?.output_tokens ?? 0;
      const estimatedCostUsd =
        inTok || outTok ? Number(((inTok * 0.000003) + (outTok * 0.000015)).toFixed(6)) : null;

      return {
        rawResponse,
        latencyMs,
        estimatedCostUsd,
        tokenUsage: { inputTokens: inTok, outputTokens: outTok },
      };
    },
  };
}

/**
 * Explicitly labeled non-AI deterministic demo baseline.
 * Never accesses ground truth or scene manifests; computes deterministic guesses purely from taskId hash & format.
 */
const demoBaselineAdapter: MultimodalModelAdapter = {
  id: 'demo-baseline-heuristic',
  name: 'Demo Baseline (Deterministic Non-AI)',
  provider: 'Demo Mode',
  modelSlug: 'deterministic-demo-v1',
  isDemo: true,
  description:
    'Deterministic non-AI baseline for testing the pipeline offline without external model credentials. Clearly labeled as Demo.',
  isConfigured: () => true,
  async evaluate(input: ModelAdapterInput): Promise<ModelAdapterOutput> {
    const start = Date.now();
    // Deterministic hash over image bytes + task question (never reads any ground truth)
    const digest = crypto
      .createHash('sha256')
      .update(input.imageBase64.slice(0, 256))
      .update(input.task.question)
      .digest();
    const byte0 = digest[0];
    const byte1 = digest[1];

    let rawResponse = 'Yes';
    if (input.task.answerFormat === 'integer') {
      rawResponse = String((byte0 % 4) + 1);
    } else if (input.task.answerFormat === 'yes_no') {
      rawResponse = byte0 % 2 === 0 ? 'Yes' : 'No';
    } else if (input.task.answerFormat === 'evidence_list') {
      const options = [
        'Missing worker PPE; Floor liquid spill',
        'Blocked pedestrian walkway',
        'Obstructed emergency exit',
        'No hazards detected',
      ];
      rawResponse = options[byte0 % options.length];
    } else if (input.task.question.toLowerCase().includes('in front of or behind')) {
      rawResponse = byte0 % 2 === 0 ? 'In front of' : 'Behind';
    } else if (input.task.question.toLowerCase().includes('worker tag')) {
      rawResponse = `W${(byte1 % 3) + 1}`;
    } else {
      rawResponse = byte0 % 3 === 0 ? 'None' : 'Safety helmet';
    }

    return {
      rawResponse,
      latencyMs: Math.max(4, Date.now() - start),
      estimatedCostUsd: 0,
    };
  },
};

export const MODEL_ADAPTERS: MultimodalModelAdapter[] = [
  createGeminiAdapter(
    'gemini-4-hydrogen',
    'Gemini 4 Hydrogen',
    'gemini-4-hydrogen',
    'Google Gemini 4 Hydrogen multimodal model evaluated server-side via @google/genai.',
  ),
  createGeminiAdapter(
    'gemini-3.1-flash-lite',
    'Gemini 3.1 Flash Lite',
    'gemini-3.1-flash-lite',
    'Google Gemini 3.1 Flash Lite high-throughput multimodal model.',
  ),
  createGeminiAdapter(
    'gemini-4-neon',
    'Gemini 4 Neon (Paid Tier)',
    'gemini-4-neon',
    'Google Gemini 4 Neon reasoning model (requires paid billing-enabled Gemini API key).',
  ),
  createOpenAIAdapter(
    'openai-gpt-4o',
    'OpenAI GPT-4o Vision',
    'gpt-4o',
    'OpenAI GPT-4o multimodal adapter (active when OPENAI_API_KEY is configured).',
  ),
  createAnthropicAdapter(
    'anthropic-claude-sonnet-4',
    'Anthropic Claude Sonnet 4',
    'claude-sonnet-4-20250514',
    'Anthropic Claude Sonnet 4 vision adapter (active when ANTHROPIC_API_KEY is configured).',
  ),
  demoBaselineAdapter,
];

export function getModelAdapter(modelId: string): MultimodalModelAdapter | undefined {
  return MODEL_ADAPTERS.find((m) => m.id === modelId);
}

export function listAdapterStatuses() {
  return MODEL_ADAPTERS.map((m) => ({
    id: m.id,
    name: m.name,
    provider: m.provider,
    modelSlug: m.modelSlug,
    isDemo: m.isDemo,
    configured: m.isConfigured(),
    description: m.description,
  }));
}
