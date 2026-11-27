import { normaliseValue } from "@lomi/shared"

import { NO_REASON_GIVEN, type GroundedField } from "./evidence"

// Value normalisers live in @lomi/shared so the API can apply them to reviewer
// corrections; re-exported here for existing callers.
export {
  extractNumbers,
  normaliseValue,
  parseNumberWords,
  type NormaliseOptions,
  type NormaliseResult,
} from "@lomi/shared"

// Row shape for ExtractedValue (minus ids/lineage).
export type FinalField = {
  field: string
  value: string | null
  rawValue: string | null
  evidence: string | null
  evidenceContext: string | null
  gapReason: string | null
}

// A value that can't be normalised becomes a gap, but keeps its rawValue and
// evidence so the reviewer can see what the model found and correct it.
export function normaliseField(g: GroundedField): FinalField {
  const base = { field: g.def.field, rawValue: g.rawValue, evidence: g.evidence, evidenceContext: g.evidenceContext }
  if (g.rawValue === null || g.gapReason !== null) {
    return { ...base, value: null, gapReason: g.gapReason ?? NO_REASON_GIVEN }
  }
  const res = normaliseValue(g.def, g.rawValue)
  if (!res.ok) {
    return { ...base, value: null, gapReason: `Could not normalise "${g.rawValue}" as ${g.def.type}: ${res.reason}` }
  }
  return { ...base, value: res.value, gapReason: null }
}
