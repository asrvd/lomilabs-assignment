import { describe, expect, it } from "vitest"

import { planCarryOver } from "./diff"

type Review = { id: string; action: string; correctedValue: string | null }

const prev = (
  field: string,
  value: string | null,
  evidenceContext: string | null,
  reviews: Review[] = []
) => ({ id: `prev-${field}`, field, value, evidenceContext, reviews })

const next = (field: string, value: string | null, evidenceContext: string | null) => ({
  id: `next-${field}`,
  field,
  value,
  evidenceContext,
})

describe("planCarryOver", () => {
  it("leaves an unchanged but unreviewed field pending", () => {
    const [plan] = planCarryOver(
      [prev("invoice_number", "INV-1", "Invoice Number: INV-1")],
      [next("invoice_number", "INV-1", "Invoice Number: INV-1")]
    )
    expect(plan).toEqual({
      valueId: "next-invoice_number",
      previousValueId: "prev-invoice_number",
      evidenceChanged: false,
      carriedReview: null,
    })
  })

  it("carries the latest review of an unchanged reviewed field", () => {
    const latest = { id: "r2", action: "corrected", correctedValue: "Acme LLC" }
    const older = { id: "r1", action: "approved", correctedValue: null }
    const [plan] = planCarryOver(
      [prev("vendor_name", "ACME LLC", "ACME LLC", [latest, older])],
      [next("vendor_name", "ACME LLC", "ACME LLC")]
    )
    expect(plan?.evidenceChanged).toBe(false)
    expect(plan?.carriedReview).toBe(latest)
  })

  it("does not carry a review when the value changed", () => {
    const [plan] = planCarryOver(
      [
        prev("total_amount", "5230.29", "Total Due: $5,230.29", [
          { id: "r1", action: "approved", correctedValue: null },
        ]),
      ],
      [next("total_amount", "6126.45", "Total Due: $6,126.45")]
    )
    expect(plan?.evidenceChanged).toBe(true)
    expect(plan?.carriedReview).toBeNull()
  })

  it("does not carry a review when only the evidence context changed", () => {
    const [plan] = planCarryOver(
      [
        prev("due_date", "2025-10-14", "Due Date: 2025-10-14", [
          { id: "r1", action: "approved", correctedValue: null },
        ]),
      ],
      [next("due_date", "2025-10-14", "Due Date: 2025-10-14 (extended)")]
    )
    expect(plan?.evidenceChanged).toBe(true)
    expect(plan?.carriedReview).toBeNull()
  })

  it("skips fields with no previous value", () => {
    expect(planCarryOver([], [next("issue_date", "2025-09-14", "x")])).toEqual([])
  })
})
