"use client"

import type { DocumentListItem } from "@lomi/shared"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@lomi/ui/components/table"
import { cn } from "@lomi/ui/lib/utils"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { isProcessing, useDocuments } from "@/lib/queries"
import { progressLabel } from "@/lib/review"

import { VersionStatusBadge } from "./status-badge"
import { UploadDialog } from "./upload-dialog"

function attentionRank(d: DocumentListItem) {
  if (d.currentVersion.status === "failed") return 0
  if (d.progress.pending > 0) return 1
  if (isProcessing(d.currentVersion.status)) return 2
  return 3
}

export function DocumentList() {
  const router = useRouter()
  const { data, isPending, error } = useDocuments()

  const docs = data
    ? [...data].sort((a, b) => attentionRank(a) - attentionRank(b))
    : []
  const needsReview = docs.filter((d) => d.progress.pending > 0).length
  const failed = docs.filter((d) => d.currentVersion.status === "failed").length

  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Documents</h1>
          {data && (
            <p className="font-mono text-xs text-muted-foreground">
              {needsReview === 0 && failed === 0
                ? "Nothing needs your attention."
                : [
                    needsReview > 0 && `${needsReview} need review`,
                    failed > 0 && `${failed} failed`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
            </p>
          )}
        </div>
        <UploadDialog mode="document" />
      </header>

      {error && <p className="text-sm text-destructive">{error.message}</p>}

      <div className="rounded-2xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Title</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Version</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-4">Review</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && (
              <TableRow>
                <TableCell colSpan={5} className="pl-4 text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            )}
            {data?.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="pl-4 text-muted-foreground">
                  No documents yet. Upload one to get started.
                </TableCell>
              </TableRow>
            )}
            {docs.map((d) => (
              <TableRow
                key={d.id}
                className="cursor-pointer"
                onClick={() => router.push(`/documents/${d.id}`)}
              >
                <TableCell className="pl-4 font-medium">
                  <Link href={`/documents/${d.id}`}>{d.title}</Link>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {d.type.replace("_", " ")}
                </TableCell>
                <TableCell className="font-mono text-xs">
                  v{d.currentVersion.version}
                </TableCell>
                <TableCell>
                  <VersionStatusBadge status={d.currentVersion.status} />
                </TableCell>
                <TableCell
                  className={cn(
                    "pr-4 font-mono text-xs",
                    d.progress.pending > 0
                      ? "font-medium text-amber-700 dark:text-amber-300"
                      : "text-muted-foreground"
                  )}
                >
                  {progressLabel(d.progress) ?? "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </main>
  )
}
