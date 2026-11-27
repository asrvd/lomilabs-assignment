import type { DocumentType } from "@lomi/shared"

import { groundOutput } from "./evidence"
import { callLlm, type LlmExtraction } from "./llm"
import { normaliseField, type FinalField } from "./normalise"

export { parsePdf } from "./parse"
export { buildPrompt, PROMPT_VERSION, SYSTEM_PROMPT } from "./prompt"
export { callLlm, DEFAULT_MODEL, LlmError, renderPrompt, type LlmExtraction } from "./llm"
export { groundOutput, type GroundedField } from "./evidence"
export { normaliseField, normaliseValue, type FinalField, type NormaliseResult } from "./normalise"

export type ExtractionResult = LlmExtraction & { values: FinalField[] }

// LLM call -> evidence grounding -> normalisation. One FinalField per
// expected field for the document type; gaps carry a gapReason.
export async function extractFields(
  type: DocumentType,
  text: string,
  opts?: { model?: string; signal?: AbortSignal },
): Promise<ExtractionResult> {
  const llm = await callLlm(type, text, opts)
  const values = groundOutput(type, text, llm.output).map(normaliseField)
  return { ...llm, values }
}
