import type { DocumentDetail, ValueView, VersionStatus } from "@lomi/shared"
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query"

import { api } from "./api"

const POLL_MS = 2000

export const uploadMutationKey = ["upload"] as const

export const queryKeys = {
  documents: ["documents"] as const,
  document: (id: string) => ["documents", id] as const,
  version: (id: string, version: number) =>
    ["documents", id, "versions", version] as const,
}

export function isProcessing(status: VersionStatus) {
  return status === "queued" || status === "extracting"
}

export function useDocuments() {
  return useQuery({
    queryKey: queryKeys.documents,
    queryFn: api.listDocuments,
    refetchInterval: (query) =>
      query.state.data?.some((d) => isProcessing(d.currentVersion.status))
        ? POLL_MS
        : false,
  })
}

export function useDocument(id: string) {
  return useQuery({
    queryKey: queryKeys.document(id),
    queryFn: () => api.getDocument(id),
    refetchInterval: (query) => {
      const status = query.state.data?.currentVersion.status
      return status && isProcessing(status) ? POLL_MS : false
    },
  })
}

export function useDocumentVersion(id: string, version: number | null) {
  return useQuery({
    queryKey: queryKeys.version(id, version ?? 0),
    queryFn: () => api.getDocumentVersion(id, version!),
    enabled: version !== null,
    refetchInterval: (query) => {
      const status = query.state.data?.version.status
      return status && isProcessing(status) ? POLL_MS : false
    },
  })
}

function invalidateDocument(qc: QueryClient, id: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: queryKeys.document(id) }),
    qc.invalidateQueries({ queryKey: queryKeys.documents, exact: true }),
  ])
}

export function useCreateDocument() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: uploadMutationKey,
    mutationFn: api.createDocument,
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.documents }),
  })
}

export function useCreateVersion(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: uploadMutationKey,
    mutationFn: (file: File) => api.createVersion(id, file),
    onSuccess: () => invalidateDocument(qc, id),
  })
}

export function useRetryDocument(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.retryDocument(id),
    onSuccess: (res) => {
      qc.setQueryData<DocumentDetail>(queryKeys.document(id), (doc) =>
        doc
          ? {
              ...doc,
              currentVersion: {
                ...doc.currentVersion,
                status: res.currentVersion.status,
                error: res.currentVersion.error,
              },
            }
          : doc
      )
      return invalidateDocument(qc, id)
    },
    onError: () => invalidateDocument(qc, id),
  })
}

export function useReviewValue(documentId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: Parameters<typeof api.reviewValue>) =>
      api.reviewValue(...args),
    onSuccess: (updated: ValueView) => {
      qc.setQueryData<DocumentDetail>(queryKeys.document(documentId), (doc) =>
        doc
          ? {
              ...doc,
              values: doc.values.map((v) =>
                v.id === updated.id ? updated : v
              ),
            }
          : doc
      )
      return invalidateDocument(qc, documentId)
    },
  })
}
