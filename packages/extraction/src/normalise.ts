import type { DocumentFieldDef, DocumentFieldType } from "@lomi/shared"

import { NO_REASON_GIVEN, type GroundedField } from "./evidence"

// Canonical formats written to ExtractedValue.value:
//   string  -> trimmed, whitespace collapsed
//   date    -> YYYY-MM-DD
//   money   -> plain decimal with 2 places, no symbol/separators ("5230.29")
//   number  -> plain decimal, no separators ("24")
//   percent -> percentage points, no sign ("4.2" for 4.2%)

export type NormaliseResult = { ok: true; value: string } | { ok: false; reason: string }

const ok = (value: string): NormaliseResult => ({ ok: true, value })
const fail = (reason: string): NormaliseResult => ({ ok: false, reason })

// Matches 1,234,567.89 / 1234.5 / .5 ; comma groups must be well-formed.
const NUMBER_RE = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+/g

export function extractNumbers(s: string): number[] {
  return [...s.matchAll(NUMBER_RE)].map((m) => Number(m[0].replace(/,/g, "")))
}

// Trims to at most 6 decimals and drops trailing zeros: 4.20 -> "4.2".
function formatDecimal(n: number): string {
  return String(Number(n.toFixed(6)))
}

function isNegative(raw: string): boolean {
  const s = raw.trim()
  // "-12.5", "−$40", "$-40", "(1,200.00)"
  return /^(?:[$€£]\s*)?[-−–]\s*[$€£]?\s*\d/.test(s) || /^\(.*\d.*\)$/.test(s)
}

/* ---------------------------------- string --------------------------------- */

function normaliseString(raw: string): NormaliseResult {
  const v = raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“‘]+|["'”’]+$/g, "")
    .replace(/[,;:]+$/, "")
    .trim()
  return v ? ok(v) : fail("empty value")
}

/* ---------------------------------- money ---------------------------------- */

const MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mm: 1e6,
  mn: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
}

function normaliseMoney(raw: string): NormaliseResult {
  const nums = extractNumbers(raw)
  if (nums.length === 0) return fail("no amount found")
  if (new Set(nums).size > 1) return fail("more than one amount in value")
  let amount = nums[0]!

  const mult = raw.match(/\d\s*(k|thousand|mm|mn|m|million|bn|b|billion)\b/i)
  if (mult) amount *= MULTIPLIERS[mult[1]!.toLowerCase()]!
  if (isNegative(raw)) amount = -amount

  return ok(amount.toFixed(2))
}

/* --------------------------------- number ---------------------------------- */

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
}
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}

// "twenty-four", "one hundred twenty", "thirty six". Returns null if no number words.
export function parseNumberWords(s: string): number | null {
  const words = s.toLowerCase().replace(/-/g, " ").split(/[^a-z]+/)
  let total = 0
  let current = 0
  let seen = false
  for (const w of words) {
    if (w in ONES) current += ONES[w]!
    else if (w in TENS) current += TENS[w]!
    else if (w === "hundred") current = (current || 1) * 100
    else if (w === "thousand") {
      total += (current || 1) * 1000
      current = 0
    } else if (w === "and" && seen) continue
    else if (seen) break // stop at the first non-number word after the number
    else continue
    seen = true
  }
  return seen ? total + current : null
}

function normaliseNumber(raw: string, def: DocumentFieldDef): NormaliseResult {
  const nums = extractNumbers(raw)
  let n: number
  if (nums.length > 0) {
    // "twenty-four (24)" -> both forms present; digits win, but must agree with words.
    if (new Set(nums).size > 1) return fail("more than one number in value")
    n = nums[0]!
    const words = parseNumberWords(raw)
    if (words !== null && words !== n) return fail(`written and numeric forms disagree (${words} vs ${n})`)
  } else {
    const words = parseNumberWords(raw)
    if (words === null) return fail("no number found")
    n = words
  }

  // Unit conversion for month-denominated fields stated in years.
  if (def.field.endsWith("_months") && /\byears?\b/i.test(raw) && !/\bmonths?\b/i.test(raw)) {
    n *= 12
  }
  if (isNegative(raw)) n = -n
  return ok(formatDecimal(n))
}

/* --------------------------------- percent --------------------------------- */

function normalisePercent(raw: string): NormaliseResult {
  const nums = extractNumbers(raw)
  if (nums.length === 0) return fail("no percentage found")
  if (new Set(nums).size > 1) return fail("more than one number in value")
  let n = nums[0]!

  const hasPercentUnit = /%|\bper\s?cent\b|\bpct\b/i.test(raw)
  const hasBasisPoints = /\b(bps|basis points?)\b/i.test(raw)
  if (hasBasisPoints) n /= 100
  else if (!hasPercentUnit) return fail("value has no % unit")

  if (isNegative(raw)) n = -n
  return ok(formatDecimal(n))
}

/* ----------------------------------- date ---------------------------------- */

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
}

function monthFromName(name: string): number | undefined {
  const key = name.toLowerCase().replace(/\.$/, "")
  return MONTHS[key] ?? MONTHS[key.slice(0, 3)]
}

function toIso(y: number, m: number, d: number): NormaliseResult {
  if (y < 100) y += 2000
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return fail("not a valid calendar date")
  }
  return ok(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`)
}

const MONTH_NAME = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?"
const DAY = "(\\d{1,2})(?:st|nd|rd|th)?"

function normaliseDate(raw: string): NormaliseResult {
  const s = raw.trim()
  let m: RegExpMatchArray | null

  // 2025-09-14, 2025/09/14, 2025.09.14
  if ((m = s.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/))) return toIso(+m[1]!, +m[2]!, +m[3]!)

  // March 1, 2025 / Mar. 1st 2025
  if ((m = s.match(new RegExp(`\\b${MONTH_NAME}\\s+${DAY},?\\s+(\\d{4})\\b`, "i")))) {
    return toIso(+m[3]!, monthFromName(m[1]!)!, +m[2]!)
  }
  // 1 March 2025 / 1st of March, 2025
  if ((m = s.match(new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH_NAME},?\\s+(\\d{4})\\b`, "i")))) {
    return toIso(+m[3]!, monthFromName(m[2]!)!, +m[1]!)
  }
  // 03/01/2025, 3-1-25. US month-first unless the first part can't be a month.
  if ((m = s.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/))) {
    const a = +m[1]!
    const b = +m[2]!
    const y = +m[3]!
    if (a > 12 && b <= 12) return toIso(y, b, a)
    return toIso(y, a, b)
  }
  if (new RegExp(`\\b${MONTH_NAME}\\s+\\d{4}\\b`, "i").test(s)) return fail("date has no day")
  return fail("unrecognised date format")
}

/* ---------------------------------- entry ---------------------------------- */

export function normaliseValue(def: DocumentFieldDef, raw: string): NormaliseResult {
  const handlers: Record<DocumentFieldType, () => NormaliseResult> = {
    string: () => normaliseString(raw),
    date: () => normaliseDate(raw),
    money: () => normaliseMoney(raw),
    number: () => normaliseNumber(raw, def),
    percent: () => normalisePercent(raw),
  }
  return handlers[def.type]()
}

// Row shape for ExtractedValue (minus ids/lineage).
export type FinalField = {
  field: string
  value: string | null
  rawValue: string | null
  evidence: string | null
  gapReason: string | null
}

// A value that can't be normalised becomes a gap, but keeps its rawValue and
// evidence so the reviewer can see what the model found and correct it.
export function normaliseField(g: GroundedField): FinalField {
  const base = { field: g.def.field, rawValue: g.rawValue, evidence: g.evidence }
  if (g.rawValue === null || g.gapReason !== null) {
    return { ...base, value: null, gapReason: g.gapReason ?? NO_REASON_GIVEN }
  }
  const res = normaliseValue(g.def, g.rawValue)
  if (!res.ok) {
    return { ...base, value: null, gapReason: `Could not normalise "${g.rawValue}" as ${g.def.type}: ${res.reason}` }
  }
  return { ...base, value: res.value, gapReason: null }
}
