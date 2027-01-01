// The one place the assistant talks to Claude. SERVER ONLY.
//
// The API key is read from ANTHROPIC_API_KEY here and nowhere else; it is
// never logged, never returned, and this module is imported only by the
// API route. The model gets no tools: it cannot search, fetch, write or
// read anything. It receives one prompt and returns one JSON form.
//
// Everything else in lib/assistant talks to the `AskModel` function type,
// so the tests run the whole pipeline with a scripted model and no key.

import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type * as z from 'zod/v4';
import { ASSISTANT_MODEL, MODEL_TIMEOUT_MS } from './config';

export interface ModelRequest {
  step: 'understand' | 'choose';
  system: string;
  user: string;
  maxTokens: number;
  format: z.ZodType;
}

export interface ModelAnswer {
  /** The parsed form, or null when the model declined, ran out of room, or wrote something that is not the form. */
  output: unknown | null;
  refused: boolean;
  inputTokens: number;
  outputTokens: number;
}

export type AskModel = (request: ModelRequest) => Promise<ModelAnswer>;

export type ModelFailure = 'timeout' | 'rate_limited' | 'auth' | 'overloaded' | 'error';

/** Claude could not be asked. Carries a reason code only: never a prompt, a key or a response body. */
export class ModelUnavailableError extends Error {
  constructor(public readonly reason: ModelFailure) {
    super(`model unavailable: ${reason}`);
    this.name = 'ModelUnavailableError';
  }
}

let client: Anthropic | null = null;

function getClient(): Anthropic {
  // One retry, a short timeout: a shopper is waiting, and a stuck call
  // must not hold a function open.
  client ??= new Anthropic({ maxRetries: 1, timeout: MODEL_TIMEOUT_MS });
  return client;
}

export const askClaude: AskModel = async (request) => {
  let response: Anthropic.Message;
  try {
    response = await getClient().messages.create({
      model: ASSISTANT_MODEL,
      max_tokens: request.maxTokens,
      // A form to fill needs no extended reasoning, and with thinking off
      // the output ceiling above is a ceiling on billed output.
      thinking: { type: 'disabled' },
      system: request.system,
      messages: [{ role: 'user', content: request.user }],
      output_config: { effort: 'low', format: zodOutputFormat(request.format) },
    });
  } catch (error) {
    if (error instanceof Anthropic.APIConnectionTimeoutError) throw new ModelUnavailableError('timeout');
    if (error instanceof Anthropic.RateLimitError) throw new ModelUnavailableError('rate_limited');
    if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
      throw new ModelUnavailableError('auth');
    }
    if (error instanceof Anthropic.InternalServerError) throw new ModelUnavailableError('overloaded');
    throw new ModelUnavailableError('error');
  }

  const usage = { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
  if (response.stop_reason === 'refusal') return { output: null, refused: true, ...usage };
  // Cut off at the ceiling: whatever JSON there is, is incomplete.
  if (response.stop_reason !== 'end_turn') return { output: null, refused: false, ...usage };
  const text = response.content.find((block) => block.type === 'text');
  if (!text || text.type !== 'text') return { output: null, refused: false, ...usage };
  try {
    return { output: JSON.parse(text.text) as unknown, refused: false, ...usage };
  } catch {
    return { output: null, refused: false, ...usage };
  }
};
