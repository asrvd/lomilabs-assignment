"use client"

import type { PreviousValueView, ValueView } from "@lomi/shared"
import { Badge } from "@lomi/ui/components/badge"
import { Button } from "@lomi/ui/components/button"
import { Input } from "@lomi/ui/components/input"
import { cn } from "@lomi/ui/lib/utils"
import { useForm } from "@tanstack/react-form"
import {
  CheckIcon,
  FileSearchIcon,
  HistoryIcon,
  PencilIcon,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { contextOf, formatValue, unitOf } from "@/lib/format"
import { useReviewValue } from "@/lib/queries"
import { formatFieldName, isGap } from "@/lib/review"

type Props = {
  documentId: string
  value: ValueView
  reviewable: boolean
  active: boolean
  onPreview: () => void
}

const metaBadge = "h-4.5 px-1.5 font-mono text-[10px]"

export function ValueRow({
  documentId,
  value: v,
  reviewable,
  active,
  onPreview,
}: Props) {
  const [editing, setEditing] = useState(false)
  const review = useReviewValue(documentId)
  const pending = v.status === "pending"
  const ctx = contextOf(v)

  function approve() {
    review.mutate([v.id, { action: "approved" }], {
      onError: (e) => toast.error(e.message),
    })
  }

  return (
    <li
      onClick={(e) => {
        const target = e.target as HTMLElement
        if (target.closest("button, a, input, textarea, form")) return
        onPreview()
      }}
      className={cn(
        "relative flex cursor-pointer flex-col gap-2 py-4 pl-4 before:absolute before:inset-y-4 before:left-0 before:w-0.5 before:rounded-full",
        active
          ? "before:bg-foreground"
          : "before:bg-transparent hover:before:bg-border"
      )}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {formatFieldName(v.field)}
            </span>
            <Badge
              variant="outline"
              className={cn(metaBadge, "text-muted-foreground")}
            >
              {v.type}
            </Badge>
            {v.changed && (
              <Badge
                variant="outline"
                className={cn(
                  metaBadge,
                  "border-amber-500/40 text-amber-700 dark:text-amber-300"
                )}
              >
                changed
              </Badge>
            )}
            <ReviewState value={v} />
          </div>
          {v.finalValue === null ? (
            <span className="text-sm text-muted-foreground">
              <span className="font-mono text-amber-700 dark:text-amber-300">
                Not found
              </span>
              {v.gapReason && <span> · {v.gapReason}</span>}
            </span>
          ) : (
            <span className="font-mono text-base break-words">
              {formatValue(v.finalValue, ctx)}
            </span>
          )}
          {isGap(v) && v.rawValue && (
            <span className="text-xs text-muted-foreground">
              model read <span className="font-mono">{v.rawValue}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {reviewable && !editing && pending && (
            <Button size="xs" onClick={approve} disabled={review.isPending}>
              <CheckIcon data-icon="inline-start" />
              {isGap(v) ? "Confirm missing" : "Approve"}
            </Button>
          )}
          {reviewable && !editing && (
            <Button size="xs" variant="ghost" onClick={() => setEditing(true)}>
              <PencilIcon data-icon="inline-start" />
              Correct
            </Button>
          )}
          <Button
            size="icon-xs"
            variant="ghost"
            onClick={onPreview}
            aria-label={`Show ${formatFieldName(v.field)} in PDF`}
            title="Show in PDF"
          >
            <FileSearchIcon />
          </Button>
        </div>
      </div>

      {v.evidence && <Evidence evidence={v.evidence} needle={v.rawValue} />}

      <CorrectionDetails value={v} />
      {v.changed && v.previous && (
        <PreviousValue previous={v.previous} value={v} />
      )}

      {editing && (
        <CorrectionForm
          value={v}
          documentId={documentId}
          onDone={() => setEditing(false)}
        />
      )}
    </li>
  )
}

function Evidence({
  evidence,
  needle,
}: {
  evidence: string
  needle: string | null
}) {
  const at = needle ? evidence.toLowerCase().indexOf(needle.toLowerCase()) : -1
  return (
    <p className="line-clamp-2 border-l-2 border-border pl-2 font-mono text-xs leading-relaxed text-muted-foreground">
      {at === -1 ? (
        evidence
      ) : (
        <>
          {evidence.slice(0, at)}
          <span className="text-foreground">
            {evidence.slice(at, at + needle!.length)}
          </span>
          {evidence.slice(at + needle!.length)}
        </>
      )}
    </p>
  )
}

const relativeTime = new Intl.RelativeTimeFormat("en", { numeric: "auto" })

function timeAgo(iso: string) {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
  ]
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) {
      return relativeTime.format(Math.round(seconds / size), unit)
    }
  }
  return "just now"
}

function ReviewState({ value: v }: { value: ValueView }) {
  const r = v.latestReview
  const carriedFrom = r?.carriedFromVersion
  if (carriedFrom != null) {
    return (
      <Badge
        className={cn(
          metaBadge,
          "bg-violet-500/10 text-violet-700 dark:text-violet-300"
        )}
      >
        <HistoryIcon />
        carried over from v{carriedFrom}
      </Badge>
    )
  }
  if (r && (v.status === "approved" || v.status === "corrected")) {
    return (
      <Badge
        className={cn(
          metaBadge,
          "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
        )}
        title={new Date(r.createdAt).toLocaleString()}
      >
        {v.status === "approved" ? <CheckIcon /> : <PencilIcon />}
        {v.status} {timeAgo(r.createdAt)}
      </Badge>
    )
  }
  return null
}

function CorrectionDetails({ value: v }: { value: ValueView }) {
  const r = v.latestReview
  const corrected = r?.correctedValue != null && r.correctedValue !== v.value
  if (!corrected && !r?.note) return null
  return (
    <p className="text-xs text-muted-foreground">
      {corrected && (
        <>
          extracted{" "}
          {v.value === null ? (
            "nothing"
          ) : (
            <span className="font-mono line-through">
              {formatValue(v.value, contextOf(v))}
            </span>
          )}
        </>
      )}
      {corrected && r?.note && " · "}
      {r?.note && <>note: {r.note}</>}
    </p>
  )
}

function PreviousValue({
  previous: p,
  value: v,
}: {
  previous: PreviousValueView
  value: ValueView
}) {
  const r = p.latestReview
  const finalValue = r?.correctedValue ?? p.value
  const ctx = contextOf({ ...v, evidence: p.evidence })
  return (
    <p className="text-xs text-muted-foreground">
      v{p.version}:{" "}
      <span className="font-mono text-foreground">
        {finalValue === null ? "not found" : formatValue(finalValue, ctx)}
      </span>{" "}
      · {p.status.replace("_", " ")}
      {r?.note && <> · note: {r.note}</>}
    </p>
  )
}

const placeholders: Record<ValueView["type"], string> = {
  string: "Correct value",
  date: "YYYY-MM-DD",
  money: "0.00",
  number: "0",
  percent: "0.0",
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
  const unit = unitOf(contextOf(v))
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
            <div className="relative sm:flex-1">
              {unit && (
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-sm text-muted-foreground">
                  {unit}
                </span>
              )}
              <Input
                autoFocus
                aria-label={`Corrected value${unit ? ` (${unit})` : ""}`}
                placeholder={placeholders[v.type]}
                className="font-mono"
                style={
                  unit
                    ? { paddingLeft: `calc(1.25rem + ${unit.length}ch)` }
                    : undefined
                }
                value={field.state.value}
                onChange={(e) => {
                  review.reset()
                  field.handleChange(e.target.value)
                }}
                aria-invalid={
                  field.state.meta.errors.length > 0 || !!review.error
                }
              />
            </div>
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
            <Button type="submit" size="xs" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : "Save correction"}
            </Button>
          )}
        </form.Subscribe>
        <Button type="button" size="xs" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
