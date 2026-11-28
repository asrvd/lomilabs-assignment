"use client"

import { DocumentTypeSchema, type DocumentType } from "@lomi/shared"
import { Button } from "@lomi/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@lomi/ui/components/dialog"
import { Input } from "@lomi/ui/components/input"
import { Label } from "@lomi/ui/components/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@lomi/ui/components/select"
import { useForm } from "@tanstack/react-form"
import { useIsMutating } from "@tanstack/react-query"
import { UploadIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import {
  uploadMutationKey,
  useCreateDocument,
  useCreateVersion,
} from "@/lib/queries"

const typeLabels: Record<DocumentType, string> = {
  invoice: "Invoice",
  lease: "Lease",
  market_report: "Market report",
}

const typeItems = DocumentTypeSchema.options.map((value) => ({
  value,
  label: typeLabels[value],
}))

type Props =
  | { mode: "document" }
  | { mode: "version"; documentId: string; nextVersion: number }

export function UploadDialog(props: Props) {
  const [open, setOpen] = useState(false)
  const isVersion = props.mode === "version"
  const uploading = useIsMutating({ mutationKey: uploadMutationKey }) > 0

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && uploading) return
        setOpen(next)
      }}
    >
      <DialogTrigger
        disabled={uploading}
        render={
          <Button variant={isVersion ? "outline" : "default"} size="sm" />
        }
      >
        <UploadIcon data-icon="inline-start" />
        {isVersion ? "Upload new version" : "Upload document"}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {isVersion ? `Upload v${props.nextVersion}` : "Upload document"}
          </DialogTitle>
        </DialogHeader>
        {isVersion ? (
          <VersionForm
            documentId={props.documentId}
            onDone={() => setOpen(false)}
          />
        ) : (
          <DocumentForm onDone={() => setOpen(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function DocumentForm({ onDone }: { onDone: () => void }) {
  const create = useCreateDocument()
  const form = useForm({
    defaultValues: {
      type: "invoice" as DocumentType,
      title: "",
      file: null as File | null,
    },
    onSubmit: async ({ value }) => {
      if (!value.file) return
      await create.mutateAsync({
        type: value.type,
        title: value.title.trim() || undefined,
        file: value.file,
      })
      toast.success("Uploaded, extraction queued")
      onDone()
    },
  })

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit().catch(() => {})
      }}
    >
      <fieldset disabled={create.isPending} className="grid gap-4">
        <form.Field name="type">
          {(field) => (
            <div className="grid gap-2">
              <Label>Type</Label>
              <Select
                items={typeItems}
                value={field.state.value}
                onValueChange={(v) => v && field.handleChange(v)}
                disabled={create.isPending}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {typeItems.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </form.Field>

        <form.Field name="title">
          {(field) => (
            <div className="grid gap-2">
              <Label htmlFor={field.name}>
                Title <span className="text-muted-foreground">(optional)</span>
              </Label>
              <Input
                id={field.name}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value)}
                onBlur={field.handleBlur}
                placeholder="Defaults to the file name"
              />
            </div>
          )}
        </form.Field>

        <form.Field name="file" validators={{ onSubmit: requirePdf }}>
          {(field) => (
            <PdfInput
              id={field.name}
              error={field.state.meta.errors[0]}
              onChange={(f) => {
                create.reset()
                field.handleChange(f)
              }}
            />
          )}
        </form.Field>
      </fieldset>

      {create.error && (
        <p className="text-sm text-destructive">{create.error.message}</p>
      )}

      <DialogFooter>
        <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting]}>
          {([canSubmit, isSubmitting]) => (
            <Button
              type="submit"
              disabled={!canSubmit || isSubmitting || create.isPending}
            >
              {isSubmitting || create.isPending ? "Uploading…" : "Upload"}
            </Button>
          )}
        </form.Subscribe>
      </DialogFooter>
    </form>
  )
}

function VersionForm({
  documentId,
  onDone,
}: {
  documentId: string
  onDone: () => void
}) {
  const upload = useCreateVersion(documentId)
  const form = useForm({
    defaultValues: { file: null as File | null },
    onSubmit: async ({ value }) => {
      if (!value.file) return
      await upload.mutateAsync(value.file)
      toast.success("New version uploaded, extraction queued")
      onDone()
    },
  })

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit().catch(() => {})
      }}
    >
      <fieldset disabled={upload.isPending} className="grid gap-4">
        <form.Field name="file" validators={{ onSubmit: requirePdf }}>
          {(field) => (
            <PdfInput
              id={field.name}
              error={field.state.meta.errors[0]}
              onChange={(f) => {
                upload.reset()
                field.handleChange(f)
              }}
            />
          )}
        </form.Field>
      </fieldset>
      <p className="text-xs text-muted-foreground">
        Reviews on unchanged fields carry over automatically.
      </p>
      {upload.error && (
        <p className="text-sm text-destructive">{upload.error.message}</p>
      )}
      <DialogFooter>
        <form.Subscribe selector={(s) => [s.canSubmit, s.isSubmitting]}>
          {([canSubmit, isSubmitting]) => (
            <Button
              type="submit"
              disabled={!canSubmit || isSubmitting || upload.isPending}
            >
              {isSubmitting || upload.isPending ? "Uploading…" : "Upload"}
            </Button>
          )}
        </form.Subscribe>
      </DialogFooter>
    </form>
  )
}

const requirePdf = ({ value }: { value: File | null }) =>
  value ? undefined : "Choose a PDF"

function PdfInput({
  id,
  error,
  onChange,
}: {
  id: string
  error: unknown
  onChange: (file: File | null) => void
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>PDF</Label>
      <Input
        id={id}
        type="file"
        accept="application/pdf"
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
      />
      {error != null && (
        <p className="text-sm text-destructive">{String(error)}</p>
      )}
    </div>
  )
}
