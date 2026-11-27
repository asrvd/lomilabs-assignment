type Comparable = { value: string | null; evidenceContext: string | null }

export function isUnchanged(prev: Comparable, next: Comparable): boolean {
  return prev.evidenceContext === next.evidenceContext && prev.value === next.value
}
