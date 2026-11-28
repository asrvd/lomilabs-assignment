import type { DocumentFieldType, ValueView } from "@lomi/shared"

const CURRENCIES: [RegExp, string][] = [
  [/\$|\bUSD\b/i, "$"],
  [/€|\bEUR\b/i, "€"],
  [/£|\bGBP\b/i, "£"],
  [/¥|\bJPY\b/i, "¥"],
  [/₹|\bINR\b/i, "₹"],
]

// Canonical money values carry no currency, so it's recovered from what the
// model read. Every fixture is a US document, hence the "$" fallback.
export function currencyOf(v: Pick<ValueView, "rawValue" | "evidence">) {
  const text = `${v.rawValue ?? ""} ${v.evidence ?? ""}`
  return CURRENCIES.find(([re]) => re.test(text))?.[1] ?? "$"
}

type UnitContext = {
  type: DocumentFieldType
  field: string
  currency: string
}

export function unitOf({ type, field, currency }: UnitContext) {
  if (type === "money") return currency
  if (type === "percent") return "%"
  if (type === "number" && field.endsWith("_months")) return "months"
  return null
}

export function formatValue(value: string, ctx: UnitContext) {
  const n = Number(value)
  if (ctx.type === "money" && Number.isFinite(n)) {
    const abs = Math.abs(n).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    return `${n < 0 ? "-" : ""}${ctx.currency}${abs}`
  }
  if (ctx.type === "percent" && Number.isFinite(n)) return `${value}%`
  const unit = unitOf(ctx)
  if (unit && Number.isFinite(n)) return `${value} ${n === 1 ? "month" : unit}`
  return value
}

export function contextOf(v: ValueView): UnitContext {
  return { type: v.type, field: v.field, currency: currencyOf(v) }
}
