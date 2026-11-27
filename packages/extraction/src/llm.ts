import Anthropic from "@anthropic-ai/sdk"
import type { DocumentType } from "@lomi/shared"

import { buildPrompt } from "./prompt"

export const DEFAULT_MODEL = process.env.ANTHROPIC_MODEL ?? "claude-haiku-5-5"
const TIMEOUT_MS = 90_000

// `retryable` tells the worker whether to let BullMQ retry the job or to mark
// the version failed straight away.
export class LlmError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly rawResponse?: unknown,
  ) {
    super(message)
    this.name = "LlmError"
  }
}

let client: Anthropic | undefined
function getClient(): Anthropic {
  if (client) return client
  if (!process.env.ANTHROPIC_API_KEY) throw new LlmError("ANTHROPIC_API_KEY is not set", false)
  // The SDK already retries 408/409/429/5xx and connection errors (2x, with
  // backoff) before we see them; anything that reaches us has exhausted that.
  client = new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 2 })
  return client
}

export type LlmExtraction = {
  model: string
  // Full rendered prompt, persisted on ExtractionRun.prompt.
  prompt: string
  // Parsed JSON as returned by the model; not yet validated.
  output: unknown
  // What we persist on ExtractionRun.rawResponse.
  rawResponse: {
    id: string
    text: string
    stopReason: string | null
    usage: unknown
    model: string
  }
}

function classify(err: unknown): LlmError {
  if (err instanceof LlmError) return err
  if (err instanceof Anthropic.APIUserAbortError) return new LlmError("Claude request aborted", false)
  if (err instanceof Anthropic.APIConnectionError) {
    // Includes APIConnectionTimeoutError.
    return new LlmError(`Claude request failed: ${err.message}`, true)
  }
  if (err instanceof Anthropic.APIError) {
    // 408/409/429/5xx are transient; other 4xx (bad key, bad request, no credit) are not.
    const s = err.status ?? 0
    const retryable = s === 408 || s === 409 || s === 429 || s >= 500
    return new LlmError(`Claude API error ${s}: ${err.message}`, retryable)
  }
  return new LlmError(`Claude request failed: ${(err as Error).message}`, true)
}

export async function callLlm(
  type: DocumentType,
  text: string,
  opts: { model?: string; signal?: AbortSignal } = {},
): Promise<LlmExtraction> {
  const model = opts.model ?? DEFAULT_MODEL
  const built = buildPrompt(type, text)
  const prompt = `[${built.version}]\n\n# system\n${built.system}\n\n# user\n${built.user}`

  let response: Anthropic.Message
  try {
    response = await getClient().messages.create(
      {
        model,
        max_tokens: 16000,
        system: built.system,
        messages: [{ role: "user", content: built.user }],
        output_config: {
          // Field disambiguation needs a bit of judgement; low is too terse.
          effort: "medium",
          format: { type: "json_schema", schema: built.schema },
        },
      },
      { signal: opts.signal },
    )
  } catch (err) {
    throw classify(err)
  }

  const textOut = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")

  const rawResponse = {
    id: response.id,
    text: textOut,
    stopReason: response.stop_reason,
    usage: response.usage,
    model: response.model,
  }

  if (response.stop_reason === "refusal") {
    const category = response.stop_details?.category ?? "unknown"
    throw new LlmError(`Claude declined the request (category: ${category})`, false, rawResponse)
  }
  if (response.stop_reason === "max_tokens") {
    throw new LlmError("Claude output was truncated (max_tokens)", true, rawResponse)
  }

  let output: unknown
  try {
    output = JSON.parse(textOut)
  } catch {
    throw new LlmError(`Claude returned invalid JSON (stop_reason: ${response.stop_reason})`, true, rawResponse)
  }

  return { model: response.model, prompt, output, rawResponse }
}
