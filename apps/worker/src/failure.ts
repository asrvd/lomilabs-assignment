import { LlmError } from "@lomi/extraction"

// A failed extraction step, described two ways: `message` is what the person
// reviewing the document sees (DocumentVersion.error), `detail` is the
// technical cause for logs and ExtractionRun.error.
export class ExtractionFailure extends Error {
  readonly detail: string

  constructor(
    message: string,
    readonly retryable: boolean,
    detail?: string,
  ) {
    super(message)
    this.name = "ExtractionFailure"
    this.detail = detail ?? message
  }
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.stack ?? `${err.name}: ${err.message}`
  return String(err)
}

export function missingFile(err: unknown): ExtractionFailure {
  return new ExtractionFailure(
    "The uploaded PDF is missing from storage. Upload the document again.",
    false,
    describe(err),
  )
}

export function unreadablePdf(err: unknown): ExtractionFailure {
  return new ExtractionFailure(
    "The PDF couldn't be read. It may be damaged or password-protected.",
    false,
    describe(err),
  )
}

export function toFailure(err: unknown): ExtractionFailure {
  if (err instanceof ExtractionFailure) return err
  if (err instanceof LlmError) {
    return new ExtractionFailure(err.message, err.retryable, err.detail)
  }
  return new ExtractionFailure(
    "Something went wrong while extracting this document.",
    true,
    describe(err),
  )
}

export function isNotFound(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | undefined)?.code === "ENOENT"
}
