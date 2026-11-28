"use client"

import type { ValueView } from "@lomi/shared"
import { Button } from "@lomi/ui/components/button"
import { Tabs, TabsList, TabsTrigger } from "@lomi/ui/components/tabs"
import {
  ArrowLeftIcon,
  ExternalLinkIcon,
  Loader2Icon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  RotateCcwIcon,
} from "lucide-react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useState, useSyncExternalStore } from "react"
import { toast } from "sonner"

import { api } from "@/lib/api"
import {
  isProcessing,
  useDocument,
  useDocumentVersion,
  useRetryDocument,
} from "@/lib/queries"
import { formatFieldName, progressLabel, sortByAttention } from "@/lib/review"

import { ErrorBoundary } from "./error-boundary"
import { PdfError } from "./pdf-error"
import { VersionStatusBadge } from "./status-badge"
import { UploadDialog } from "./upload-dialog"
import { ValueRow } from "./value-row"

const PdfViewer = dynamic(() => import("./pdf-viewer"), {
  ssr: false,
  loading: () => <p className="text-sm text-muted-foreground">Loading PDF…</p>,
})

export function DocumentDetailView({ id }: { id: string }) {
  const current = useDocument(id)
  const [selected, setSelected] = useState<number | null>(null)
  const [preview, setPreview] = useState<{ valueId: string; key: number }>()
  const [pdfOpen, setPdfOpen] = usePdfPanelOpen()
  const retry = useRetryDocument(id)

  const doc = current.data
  const currentNumber = doc?.currentVersion.version
  const viewingOld = selected !== null && selected !== currentNumber
  const old = useDocumentVersion(id, viewingOld ? selected : null)

  if (current.isPending) return <Shell>Loading…</Shell>
  if (current.error || !doc) {
    return (
      <Shell>
        <p className="text-destructive">
          {current.error?.message ?? "Not found"}
        </p>
      </Shell>
    )
  }

  const view = viewingOld
    ? old.data && {
        version: old.data.version,
        values: old.data.values,
        progress: old.data.progress,
      }
    : {
        version: doc.currentVersion,
        values: doc.values,
        progress: doc.progress,
      }

  const version = view?.version
  const reviewable = !viewingOld && version?.status === "extracted"
  const sorted = view ? sortByAttention(view.values) : []
  const needsReview = sorted.filter((v) => v.status === "pending")
  const reviewed = sorted.filter((v) => v.status !== "pending")
  const progress = view && progressLabel(view.progress)
  const active = sorted.find((v) => v.id === preview?.valueId)
  const versionNumber = selected ?? doc.currentVersion.version

  function showInPdf(v: ValueView) {
    setPreview((p) => ({ valueId: v.id, key: (p?.key ?? 0) + 1 }))
    setPdfOpen(true)
  }

  function selectVersion(n: number) {
    setSelected(n === doc!.currentVersion.version ? null : n)
    setPreview(undefined)
  }

  const renderRows = (values: ValueView[]) => (
    <ul className="divide-y">
      {values.map((v) => (
        <ValueRow
          key={v.id}
          documentId={doc.id}
          value={v}
          reviewable={reviewable}
          active={v.id === preview?.valueId}
          onPreview={() => showInPdf(v)}
        />
      ))}
    </ul>
  )

  const fileUrl = api.versionFileUrl(doc.id, versionNumber)

  return (
    <div className="flex min-h-svh flex-col md:flex-row">
      <Shell>
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-xl font-semibold">{doc.title}</h1>
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="capitalize">{doc.type.replace("_", " ")}</span>
              {version && <VersionStatusBadge status={version.status} />}
              {progress && (
                <span
                  className={
                    view.progress.pending > 0
                      ? "font-mono text-xs font-medium text-amber-700 dark:text-amber-300"
                      : "font-mono text-xs"
                  }
                >
                  {progress}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <UploadDialog
              mode="version"
              documentId={doc.id}
              nextVersion={doc.currentVersion.version + 1}
            />
            {!pdfOpen && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPdfOpen(true)}
              >
                <PanelRightOpenIcon data-icon="inline-start" />
                Show PDF
              </Button>
            )}
          </div>
        </header>

        {doc.versions.length > 1 && (
          <Tabs
            value={versionNumber}
            onValueChange={(n) => selectVersion(Number(n))}
          >
            <TabsList>
              {[...doc.versions]
                .sort((a, b) => a.version - b.version)
                .map((v) => (
                  <TabsTrigger key={v.id} value={v.version}>
                    v{v.version}
                    {v.version === doc.currentVersion.version && (
                      <span className="text-muted-foreground">· latest</span>
                    )}
                  </TabsTrigger>
                ))}
            </TabsList>
          </Tabs>
        )}

        {viewingOld && (
          <p className="text-sm text-muted-foreground">
            Viewing v{selected}. Only the latest version can be reviewed.
          </p>
        )}

        {!viewingOld && version?.status === "failed" && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-destructive">
                Extraction failed
              </p>
              <p className="text-sm break-words text-muted-foreground">
                {doc.currentVersion.error ?? "Unknown error"}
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

        {version && isProcessing(version.status) && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" />
            Extracting fields. This page updates automatically.
          </p>
        )}

        <div className="flex flex-col gap-8">
          {viewingOld && old.isPending && (
            <p className="text-sm text-muted-foreground">Loading…</p>
          )}
          {needsReview.length > 0 && (
            <Section title="Needs review" count={needsReview.length}>
              {renderRows(needsReview)}
            </Section>
          )}
          {reviewed.length > 0 && (
            <Section title="Reviewed" count={reviewed.length}>
              {renderRows(reviewed)}
            </Section>
          )}
        </div>
      </Shell>

      {pdfOpen && (
        <aside className="flex h-[80svh] shrink-0 flex-col border-t md:sticky md:top-0 md:h-svh md:w-[min(50vw,780px)] md:border-t-0 md:border-l">
          <div className="flex items-center justify-between gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
            <span className="min-w-0 truncate">
              {active ? (
                <>
                  <span className="font-medium text-foreground capitalize">
                    {formatFieldName(active.field)}
                  </span>
                  {!active.evidence && " · no quote to highlight"}
                </>
              ) : (
                `v${versionNumber}.pdf`
              )}
            </span>
            <div className="flex items-center">
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Open PDF in new tab"
                title="Open in new tab"
                render={<a href={fileUrl} target="_blank" rel="noreferrer" />}
                nativeButton={false}
              >
                <ExternalLinkIcon />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label="Hide PDF"
                title="Hide PDF"
                onClick={() => setPdfOpen(false)}
              >
                <PanelRightCloseIcon />
              </Button>
            </div>
          </div>
          <div data-pdf-scroll className="min-h-0 flex-1 overflow-y-auto p-4">
            <ErrorBoundary key={fileUrl} fallback={<PdfError />}>
              <PdfViewer
                url={fileUrl}
                evidence={active?.evidence ?? null}
                focusKey={preview?.key ?? 0}
              />
            </ErrorBoundary>
          </div>
        </aside>
      )}
    </div>
  )
}

const PDF_OPEN_KEY = "pdf-panel-open"
const pdfOpenListeners = new Set<() => void>()
let pdfOpenFallback = true

function readPdfOpen() {
  try {
    return localStorage.getItem(PDF_OPEN_KEY) !== "false"
  } catch {
    return pdfOpenFallback
  }
}

function subscribePdfOpen(listener: () => void) {
  pdfOpenListeners.add(listener)
  return () => {
    pdfOpenListeners.delete(listener)
  }
}

function usePdfPanelOpen() {
  const open = useSyncExternalStore(subscribePdfOpen, readPdfOpen, () => true)
  function setOpen(next: boolean) {
    pdfOpenFallback = next
    try {
      localStorage.setItem(PDF_OPEN_KEY, String(next))
    } catch {
      // Storage blocked (private mode etc.); the in-memory fallback is used.
    }
    pdfOpenListeners.forEach((l) => l())
  }
  return [open, setOpen] as const
}

function Section({
  title,
  count,
  children,
}: {
  title: string
  count: number
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-sm font-medium">
        {title}{" "}
        <span className="font-mono text-xs text-muted-foreground">{count}</span>
      </h2>
      {children}
    </section>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl min-w-0 flex-1 flex-col gap-6 p-6">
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
