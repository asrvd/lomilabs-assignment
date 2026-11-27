"use client"

import { Button } from "@lomi/ui/components/button"
import { ArrowLeftIcon, Loader2Icon, RotateCcwIcon } from "lucide-react"
import Link from "next/link"
import { toast } from "sonner"

import { isProcessing, useDocument, useRetryDocument } from "@/lib/queries"
import { progressLabel, sortByAttention } from "@/lib/review"

import { VersionStatusBadge } from "./status-badge"
import { UploadDialog } from "./upload-dialog"
import { ValueRow } from "./value-row"

export function DocumentDetailView({ id }: { id: string }) {
  const { data: doc, isPending, error } = useDocument(id)
  const retry = useRetryDocument(id)

  if (isPending) {
    return <Shell>Loading…</Shell>
  }
  if (error || !doc) {
    return (
      <Shell>
        <p className="text-destructive">{error?.message ?? "Not found"}</p>
      </Shell>
    )
  }

  const version = doc.currentVersion
  const processing = isProcessing(version.status)
  const reviewable = version.status === "extracted"
  const values = sortByAttention(doc.values)
  const progress = progressLabel(doc.progress)

  return (
    <Shell>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold">{doc.title}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="capitalize">{doc.type.replace("_", " ")}</span>
            <span>·</span>
            <span className="font-mono text-xs">v{version.version}</span>
            <VersionStatusBadge status={version.status} />
            {progress && (
              <>
                <span>·</span>
                <span
                  className={
                    doc.progress.pending > 0
                      ? "font-medium text-amber-700 dark:text-amber-300"
                      : undefined
                  }
                >
                  {progress}
                </span>
              </>
            )}
          </div>
        </div>
        <UploadDialog
          mode="version"
          documentId={doc.id}
          nextVersion={Math.max(...doc.versions.map((v) => v.version), 0) + 1}
        />
      </header>

      {version.status === "failed" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-destructive">
              Extraction failed
            </p>
            <p className="text-sm break-words text-muted-foreground">
              {version.error ?? "Unknown error"}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={retry.isPending}
            onClick={() =>
              retry.mutate(undefined, {
                onSuccess: () => toast.success("Retry queued"),
                onError: (e) => toast.error(e.message),
              })
            }
          >
            <RotateCcwIcon data-icon="inline-start" />
            Retry
          </Button>
        </div>
      )}

      {processing && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" />
          Extracting fields. This page updates automatically.
        </p>
      )}

      {values.length > 0 && (
        <ul className="rounded-2xl border">
          {values.map((v) => (
            <ValueRow
              key={v.id}
              documentId={doc.id}
              value={v}
              reviewable={reviewable}
            />
          ))}
        </ul>
      )}
    </Shell>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <Link
        href="/"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        Documents
      </Link>
      {children}
    </main>
  )
}
