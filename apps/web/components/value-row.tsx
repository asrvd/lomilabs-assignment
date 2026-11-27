"use client"

import type { PreviousValueView, ValueView } from "@lomi/shared"
import { Badge } from "@lomi/ui/components/badge"
import { Button } from "@lomi/ui/components/button"
import { Input } from "@lomi/ui/components/input"
import { cn } from "@lomi/ui/lib/utils"
import { useForm } from "@tanstack/react-form"
import { CheckIcon, HistoryIcon, PencilIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { useReviewValue } from "@/lib/queries"
import { formatFieldName, isGap } from "@/lib/review"

import { ValueStatusBadge } from "./status-badge"

type Props = {
  documentId: string
  value: ValueView
  reviewable: boolean
}

export function ValueRow({ documentId, value: v, reviewable }: Props) {
  const [editing, setEditing] = useState(false)
  const review = useReviewValue(documentId)
  const needsAttention = v.status === "pending"
  const carriedFrom = v.latestReview?.carriedFromVersion

  function approve() {
    review.mutate([v.id, { action: "approved" }], {
      onError: (e) => toast.error(e.message),
    })
  }

  return (
    <li
      className={cn(
        "grid gap-x-6 gap-y-3 border-b px-4 py-4 last:border-b-0 md:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_14rem]",
        needsAttention && v.changed && "bg-amber-500/5"
      )}
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium capitalize">
          {formatFieldName(v.field)}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {carriedFrom == null && <ValueStatusBadge status={v.status} />}
          {v.changed && (
            <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300">
              changed
            </Badge>
          )}
          {carriedFrom != null && (
            <Badge className="bg-violet-500/10 text-violet-700 dark:text-violet-300">
              <HistoryIcon />
              carried over from v{carriedFrom}
            </Badge>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <ValueWithEvidence value={v} />
        {v.changed && v.previous && <PreviousValue previous={v.previous} />}
        {editing && (
          <CorrectionForm
            value={v}
            documentId={documentId}
            onDone={() => setEditing(false)}
          />
        )}
      </div>

      {reviewable && (
        <div
          className={cn(
            "flex items-start gap-2 md:justify-end",
            editing && "max-md:hidden md:invisible"
          )}
        >
          {v.status === "pending" && (
            <Button size="sm" onClick={approve} disabled={review.isPending}>
              <CheckIcon data-icon="inline-start" />
              {isGap(v) ? "Confirm missing" : "Approve"}
            </Button>
          )}
          <Button
            size="sm"
            variant={v.status === "pending" ? "outline" : "ghost"}
            onClick={() => setEditing(true)}
          >
            <PencilIcon data-icon="inline-start" />
            Correct
          </Button>
        </div>
      )}
    </li>
  )
}

function ValueWithEvidence({ value: v }: { value: ValueView }) {
  const corrected =
    v.latestReview?.correctedValue != null &&
    v.latestReview.correctedValue !== v.value

  return (
    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:gap-4">
      <div className="flex flex-col gap-0.5">
        {v.finalValue === null ? (
          <span className="text-sm font-medium text-destructive">
            Not found
          </span>
        ) : (
          <span className="font-mono text-sm break-words">{v.finalValue}</span>
        )}
        {corrected && (
          <span className="text-xs text-muted-foreground">
            extracted:{" "}
            {v.value === null ? (
              "not found"
            ) : (
              <span className="font-mono line-through">{v.value}</span>
            )}
          </span>
        )}
        {v.latestReview?.note && (
          <span className="text-xs text-muted-foreground">
            note: {v.latestReview.note}
          </span>
        )}
      </div>
      {isGap(v) ? (
        <p className="text-sm text-muted-foreground">
          {v.gapReason ?? "No reason given"}
        </p>
      ) : (
        <blockquote className="border-l-2 pl-3 text-sm text-muted-foreground italic">
          {v.evidence ? `“${v.evidence}”` : "No evidence quote"}
        </blockquote>
      )}
    </div>
  )
}

function PreviousValue({ previous: p }: { previous: PreviousValueView }) {
  const r = p.latestReview
  const finalValue = r?.correctedValue ?? p.value

  return (
    <div className="rounded-xl border border-dashed px-3 py-2 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">v{p.version}:</span>
        <span className="font-mono text-foreground">
          {finalValue ?? "not found"}
        </span>
        <ValueStatusBadge status={p.status} className="h-4 text-[10px]" />
        {r?.note && <span>· note: {r.note}</span>}
      </div>
      {p.evidence && <p className="mt-1 italic">“{p.evidence}”</p>}
    </div>
  )
}

function CorrectionForm({
  value: v,
  documentId,
  onDone,
}: {
  value: ValueView
  documentId: string
  onDone: () => void
}) {
  const review = useReviewValue(documentId)
  const form = useForm({
    defaultValues: { correctedValue: v.finalValue ?? "", note: "" },
    onSubmit: async ({ value }) => {
      await review.mutateAsync([
        v.id,
        {
          action: "corrected",
          correctedValue: value.correctedValue.trim(),
          note: value.note.trim() || undefined,
        },
      ])
      onDone()
    },
  })

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit().catch(() => {})
      }}
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <form.Field
          name="correctedValue"
          validators={{
            onSubmit: ({ value }) =>
              value.trim() ? undefined : "Enter a value",
          }}
        >
          {(field) => (
            <Input
              autoFocus
              aria-label="Corrected value"
              placeholder={`Correct ${v.type}`}
              className="font-mono sm:flex-1"
              value={field.state.value}
              onChange={(e) => {
                review.reset()
                field.handleChange(e.target.value)
              }}
              aria-invalid={
                field.state.meta.errors.length > 0 || !!review.error
              }
            />
          )}
        </form.Field>
        <form.Field name="note">
          {(field) => (
            <Input
              aria-label="Note"
              placeholder="Note (optional)"
              className="sm:flex-1"
              value={field.state.value}
              onChange={(e) => field.handleChange(e.target.value)}
            />
          )}
        </form.Field>
      </div>
      <form.Subscribe selector={(s) => s.fieldMeta.correctedValue?.errors}>
        {(errors) => {
          const message = errors?.[0] ?? review.error?.message
          return message ? (
            <p className="text-sm text-destructive">{String(message)}</p>
          ) : null
        }}
      </form.Subscribe>
      <div className="flex gap-2">
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" size="sm" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : "Save correction"}
            </Button>
          )}
        </form.Subscribe>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
