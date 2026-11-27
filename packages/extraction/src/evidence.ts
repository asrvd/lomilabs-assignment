import {
  DocumentFields,
  type DocumentFieldDef,
  type DocumentType,
} from "@lomi/shared"
import { z } from "zod"

import { LlmError } from "./llm"
import { extractNumbers } from "./normalise"

// Lenient per-field shape: models sometimes emit "" instead of null or drop a
// key, so both collapse to null here. Anything else invalid -> gap for that field.
const emptyToNull = z
  .string()
  .nullish()
  .transform((s) => (s == null || s.trim() === "" ? null : s.trim()))

// Used when the model leaves a field empty without saying why.
export const NO_REASON_GIVEN = "no_reason_given"

const FieldOutputSchema = z.object({
  evidence: emptyToNull,
  value: emptyToNull,
  gapReason: emptyToNull,
})

export type GroundedField = {
  def: DocumentFieldDef
  // As the model wrote it; kept even when we reject it so reviewers can see it.
  rawValue: string | null
  // Verbatim slice of the source text (not the model's copy of it).
  evidence: string | null
  // Context around the evidence quote, if available.
  evidenceContext: string | null
  // Non-null means this field is a gap.
  gapReason: string | null
}

// Comparison ignores case, whitespace runs, and typographic variants that PDF
// text extraction and models both tend to swap.
function canonChar(ch: string): string {
  switch (ch) {
    case "‘":
    case "’":
    case "‚":
    case "′":
      return "'"
    case "“":
    case "”":
    case "„":
    case "″":
      return '"'
    case "‐":
    case "‑":
    case "‒":
    case "–":
    case "—":
    case "−":
      return "-"
    default:
      return ch.toLowerCase()
  }
}

const normaliseLine = (s: string) => s.replace(/\s+/g, " ").trim()

type IndexedText = { norm: string; map: number[]; source: string }

// Builds a normalised copy of `source` plus a map from each normalised char
// back to its offset in `source`, so matches can be sliced out verbatim.
function indexText(source: string): IndexedText {
  let norm = ""
  const map: number[] = []
  let pendingSpace = false
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]!
    if (/\s/.test(ch)) {
      pendingSpace = norm.length > 0
      continue
    }
    if (pendingSpace) {
      norm += " "
      map.push(i - 1)
      pendingSpace = false
    }
    norm += canonChar(ch)
    map.push(i)
  }
  return { norm, map, source }
}

function canonNeedle(s: string): string {
  return indexText(s).norm
}

type Span = { start: number; end: number }

function findAll(hay: IndexedText, needle: string): Span[] {
  const n = canonNeedle(needle)
  if (!n) return []
  const spans: Span[] = []
  let from = 0
  for (;;) {
    const idx = hay.norm.indexOf(n, from)
    if (idx === -1) break
    spans.push({ start: hay.map[idx]!, end: hay.map[idx + n.length - 1]! + 1 })
    from = idx + 1
  }
  return spans
}

function containsFuzzy(hay: string, needle: string): boolean {
  const n = canonNeedle(needle)
  return n.length > 0 && canonNeedle(hay).includes(n)
}

// The full line(s) of source text around a span; used as fallback evidence.
function surroundingLine(source: string, span: Span): string {
  const start = source.lastIndexOf("\n", span.start - 1) + 1
  const nl = source.indexOf("\n", span.end)
  const end = nl === -1 ? source.length : nl
  return source.slice(start, end).trim()
}

function gap(
  def: DocumentFieldDef,
  gapReason: string,
  rawValue: string | null = null,
  evidence: string | null = null,
  evidenceContext: string | null = null
): GroundedField {
  return { def, rawValue, evidence, evidenceContext, gapReason }
}

function groundField(
  def: DocumentFieldDef,
  doc: IndexedText,
  out: z.infer<typeof FieldOutputSchema>
): GroundedField {
  const { value, evidence: claimed, gapReason } = out
  if (value === null) return gap(def, gapReason ?? NO_REASON_GIVEN)

  const span = claimed ? findAll(doc, claimed)[0] : undefined

  // Quote not found (paraphrased / stitched / "..."): fall back to the value
  // itself, but only if it occurs exactly once so we don't attach the wrong context.
  if (!span) {
    const hits = findAll(doc, value)
    if (hits.length !== 1) {
      const why =
        hits.length === 0
          ? "Value and evidence not found in document"
          : "Evidence quote not found in document and value is ambiguous"
      return gap(def, why, value, claimed)
    }
    const line = surroundingLine(doc.source, hits[0]!)
    return {
      def,
      rawValue: value,
      evidence: line,
      evidenceContext: normaliseLine(line),
      gapReason: null,
    }
  }

  const evidence = doc.source.slice(span.start, span.end).trim()

  const evidenceContext = normaliseLine(surroundingLine(doc.source, span))

  if (containsFuzzy(evidence, value))
    return { def, rawValue: value, evidence, evidenceContext, gapReason: null }

  // Numeric fields: accept a reformatted value if the same number appears in
  // the quote (e.g. value "2350" vs quote "$2,350.00").
  if (def.type === "money" || def.type === "number" || def.type === "percent") {
    const [n] = extractNumbers(value)
    if (n !== undefined && extractNumbers(evidence).includes(n)) {
      return {
        def,
        rawValue: value,
        evidence,
        evidenceContext,
        gapReason: null,
      }
    }
  }

  return gap(def, "Value not found in its evidence quote", value, evidence, evidenceContext)
}

// Always returns exactly one entry per expected field, in schema order.
export function groundOutput(
  type: DocumentType,
  text: string,
  output: unknown
): GroundedField[] {
  if (typeof output !== "object" || output === null || Array.isArray(output)) {
    throw new LlmError(
      "Claude's answer wasn't in the expected format.",
      true,
      output,
      "Model output is not a JSON object"
    )
  }
  const record = output as Record<string, unknown>
  const doc = indexText(text)

  return DocumentFields[type].map((def) => {
    if (!(def.field in record)) return gap(def, "Model omitted this field")
    const parsed = FieldOutputSchema.safeParse(record[def.field])
    if (!parsed.success)
      return gap(def, "Model returned malformed output for this field")
    return groundField(def, doc, parsed.data)
  })
}
