import Anthropic from "@anthropic-ai/sdk"
import type { DocumentType } from "@lomi/shared"

import { buildPrompt } from "./prompt"

export const DEFAULT_MODEL = process.env.ANTHROPIC_MODEL ?? "claude-haiku-5-5"
const TIMEOUT_MS = 90_000

// `message` is written for the person looking at the document in the UI.
// `detail` carries the technical cause (status, API error, request id) for
// logs and ExtractionRun.error. `retryable` tells the worker whether another
// attempt could succeed or the version should fail straight away.
export class LlmError extends Error {
  readonly detail: string

  constructor(
    message: string,
    readonly retryable: boolean,
    readonly rawResponse?: unknown,
    detail?: string,
  ) {
    super(message)
    this.name = "LlmError"
    this.detail = detail ?? message
  }
}

let client: Anthropic | undefined
function getClient(): Anthropic {
  if (client) return client
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new LlmError(
      "Extraction isn't set up on the server: the Claude API key is missing.",
      false,
      undefined,
      "ANTHROPIC_API_KEY is not set",
    )
  }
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

// Plain-language message per HTTP status. Anything not listed falls back to a
// generic message for its status class.
const API_ERROR_MESSAGES: Record<number, string> = {
  400: "Claude rejected the extraction request as invalid.",
  401: "Claude rejected the server's API key. Check that ANTHROPIC_API_KEY is valid.",
  403: "The server's API key isn't allowed to use the configured Claude model.",
  404: "The configured Claude model doesn't exist or isn't available to this account.",
  408: "Claude took too long to respond.",
  409: "Claude couldn't process the request because of a conflict.",
  413: "This document is too large to send to Claude.",
  429: "Claude's rate limit was reached.",
  500: "Claude had an internal error.",
  529: "Claude is overloaded right now.",
}

function apiErrorMessage(err: InstanceType<typeof Anthropic.APIError>): string {
  const s = err.status ?? 0
  // Low credit comes back as a 400 with a billing message.
  if (s === 400 && /credit balance/i.test(err.apiMessage ?? "")) {
    return "The Anthropic account has run out of credit."
  }
  const known = API_ERROR_MESSAGES[s]
  if (known) return known
  if (s >= 500) return "Claude is temporarily unavailable."
  return "Claude couldn't process the extraction request."
}

function classify(err: unknown): LlmError {
  if (err instanceof LlmError) return err
  if (err instanceof Anthropic.APIUserAbortError) {
    return new LlmError("The extraction was cancelled.", false, undefined, "Claude request aborted")
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new LlmError(
      "Claude took too long to respond.",
      true,
      undefined,
      `Claude request timed out: ${err.message}`,
    )
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return new LlmError(
      "Couldn't reach Claude because of a network problem.",
      true,
      undefined,
      `Claude connection failed: ${err.message}`,
    )
  }
  if (err instanceof Anthropic.APIError) {
    // 408/409/429/5xx are transient; other 4xx (bad key, bad request, no credit) are not.
    const s = err.status ?? 0
    const retryable = s === 408 || s === 409 || s === 429 || s >= 500
    const detail = [
      `Claude API ${s}`,
      err.type,
      err.apiMessage,
      err.requestID && `request_id=${err.requestID}`,
    ]
      .filter(Boolean)
      .join(" | ")
    return new LlmError(apiErrorMessage(err), retryable, undefined, detail)
  }
  const message = err instanceof Error ? err.message : String(err)
  return new LlmError(
    "The request to Claude failed unexpectedly.",
    true,
    undefined,
    `Claude request failed: ${message}`,
  )
}

// Full rendered prompt as persisted on ExtractionRun.prompt.
export function renderPrompt(type: DocumentType, text: string): string {
  const built = buildPrompt(type, text)
  return `[${built.version}]\n\n# system\n${built.system}\n\n# user\n${built.user}`
}

export async function callLlm(
  type: DocumentType,
  text: string,
  opts: { model?: string; signal?: AbortSignal } = {},
): Promise<LlmExtraction> {
  const model = opts.model ?? DEFAULT_MODEL
  const built = buildPrompt(type, text)
  const prompt = renderPrompt(type, text)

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
    throw new LlmError(
      "Claude declined to extract data from this document.",
      false,
      rawResponse,
      `Claude refusal (category: ${category})`,
    )
  }
  if (response.stop_reason === "max_tokens") {
    throw new LlmError(
      "Claude's answer was cut off before it finished.",
      true,
      rawResponse,
      "Claude output was truncated (stop_reason: max_tokens)",
    )
  }

  let output: unknown
  try {
    output = JSON.parse(textOut)
  } catch {
    throw new LlmError(
      "Claude's answer couldn't be read.",
      true,
      rawResponse,
      `Claude returned invalid JSON (stop_reason: ${response.stop_reason})`,
    )
  }

  return { model: response.model, prompt, output, rawResponse }
}
