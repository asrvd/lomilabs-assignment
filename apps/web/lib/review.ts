import type { Progress, ValueView } from "@lomi/shared"

export function reviewedCount(p: Progress) {
  return p.approved + p.corrected + p.carried_over
}

export function progressLabel(p: Progress) {
  if (p.total === 0) return null
  const reviewed = reviewedCount(p)
  return p.pending > 0
    ? `${reviewed}/${p.total} reviewed, ${p.pending} pending`
    : `${reviewed}/${p.total} reviewed`
}

export function isGap(v: ValueView) {
  return v.value === null
}

function attentionRank(v: ValueView) {
  if (v.status === "pending" && v.changed) return 0
  if (v.status === "pending" && !isGap(v)) return 1
  if (v.status === "pending") return 2
  return 3
}

// Array.prototype.sort is stable, so schema field order is kept within a group.
export function sortByAttention(values: ValueView[]) {
  return [...values].sort((a, b) => attentionRank(a) - attentionRank(b))
}

export function formatFieldName(field: string) {
  return field.replace(/_/g, " ")
}
