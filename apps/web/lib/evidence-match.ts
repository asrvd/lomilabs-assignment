// Mirrors the extraction package's evidence normalisation, minus whitespace:
// pdf.js splits text into items with unreliable spacing between them, so
// matching ignores whitespace entirely.
function canonChar(ch: string) {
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

function canon(s: string) {
  let out = ""
  for (const ch of s) if (!/\s/.test(ch)) out += canonChar(ch)
  return out
}

export type ItemRanges = Map<number, [number, number][]>
export type EvidenceMatch = { pageIndex: number; items: ItemRanges }

export function findEvidence(
  pages: Map<number, string[]>,
  evidence: string
): EvidenceMatch | null {
  const needle = canon(evidence)
  if (!needle) return null

  const pageIndexes = [...pages.keys()].sort((a, b) => a - b)
  for (const pageIndex of pageIndexes) {
    const items = pages.get(pageIndex)!
    let hay = ""
    const pos: [number, number][] = []
    items.forEach((str, itemIndex) => {
      for (let i = 0; i < str.length; i++) {
        const ch = str[i]!
        if (/\s/.test(ch)) continue
        hay += canonChar(ch)
        pos.push([itemIndex, i])
      }
    })

    const at = hay.indexOf(needle)
    if (at === -1) continue

    const ranges: ItemRanges = new Map()
    for (let k = at; k < at + needle.length; k++) {
      const [itemIndex, charIndex] = pos[k]!
      const r = ranges.get(itemIndex)?.[0]
      if (r) r[1] = charIndex + 1
      else ranges.set(itemIndex, [[charIndex, charIndex + 1]])
    }
    return { pageIndex, items: ranges }
  }
  return null
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

export function highlightItem(str: string, ranges: [number, number][]) {
  let out = ""
  let cursor = 0
  for (const [start, end] of ranges) {
    out += escapeHtml(str.slice(cursor, start))
    out += `<mark class="evidence-mark">${escapeHtml(str.slice(start, end))}</mark>`
    cursor = end
  }
  return out + escapeHtml(str.slice(cursor))
}
