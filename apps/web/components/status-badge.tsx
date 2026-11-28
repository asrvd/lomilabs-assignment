import type { VersionStatus } from "@lomi/shared"
import { Badge } from "@lomi/ui/components/badge"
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
    <Badge className={`font-mono ${versionStyles[status]}`}>
      {status === "extracting" && <Loader2Icon className="animate-spin" />}
      {status}
    </Badge>
  )
}
