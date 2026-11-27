import type { ValueStatus, VersionStatus } from "@lomi/shared"
import { Badge } from "@lomi/ui/components/badge"
import { cn } from "@lomi/ui/lib/utils"
import { Loader2Icon } from "lucide-react"

const versionStyles: Record<VersionStatus, string> = {
  queued: "bg-muted text-muted-foreground",
  extracting: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  extracted: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  failed: "bg-destructive/10 text-destructive",
  superseded: "bg-muted text-muted-foreground line-through",
}

export function VersionStatusBadge({ status }: { status: VersionStatus }) {
  return (
    <Badge className={versionStyles[status]}>
      {status === "extracting" && <Loader2Icon className="animate-spin" />}
      {status}
    </Badge>
  )
}

const valueStyles: Record<ValueStatus, string> = {
  pending: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  approved: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  corrected: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  carried_over: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
}

export function ValueStatusBadge({
  status,
  className,
}: {
  status: ValueStatus
  className?: string
}) {
  return (
    <Badge className={cn(valueStyles[status], className)}>
      {status.replace("_", " ")}
    </Badge>
  )
}
