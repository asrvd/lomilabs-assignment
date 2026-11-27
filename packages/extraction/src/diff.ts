type Comparable = { value: string | null; evidenceContext: string | null }

export function isUnchanged(prev: Comparable, next: Comparable): boolean {
  return prev.evidenceContext === next.evidenceContext && prev.value === next.value
}

type PrevValue<R> = Comparable & { id: string; field: string; reviews: R[] }
type NextValue = Comparable & { id: string; field: string }

export type CarryPlan<R> = {
  valueId: string
  previousValueId: string
  evidenceChanged: boolean
  // Set only when the field is unchanged and was reviewed on the previous version.
  carriedReview: R | null
}

// `reviews` on each previous value must be ordered newest first.
export function planCarryOver<R>(
  prevValues: PrevValue<R>[],
  newValues: NextValue[]
): CarryPlan<R>[] {
  const prevByField = new Map(prevValues.map((v) => [v.field, v]))
  return newValues.flatMap((next) => {
    const old = prevByField.get(next.field)
    if (!old) return []
    const unchanged = isUnchanged(old, next)
    return [
      {
        valueId: next.id,
        previousValueId: old.id,
        evidenceChanged: !unchanged,
        carriedReview: unchanged ? (old.reviews[0] ?? null) : null,
      },
    ]
  })
}
