export function PdfError() {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-dashed px-4 py-6 text-center text-sm">
      <p className="font-medium">Couldn&apos;t display this PDF</p>
      <p className="text-muted-foreground">
        The file may be damaged or password-protected.
      </p>
    </div>
  )
}
