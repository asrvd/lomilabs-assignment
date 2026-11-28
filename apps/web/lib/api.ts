import type {
  ApiError,
  DocumentDetail,
  DocumentListItem,
  DocumentVersionDetail,
  DocumentType,
  ReviewValueBody,
  UploadResponse,
  ValueView,
} from "@lomi/shared"

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public body: ApiError | null
  ) {
    super(body?.message ?? `Request failed (${status})`)
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, init)
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null
    throw new ApiRequestError(res.status, body)
  }
  return res.json() as Promise<T>
}

function postJson<T>(path: string, body?: unknown) {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export const api = {
  listDocuments: () => request<DocumentListItem[]>("/documents"),

  getDocument: (id: string) => request<DocumentDetail>(`/documents/${id}`),

  getDocumentVersion: (id: string, version: number) =>
    request<DocumentVersionDetail>(`/documents/${id}/versions/${version}`),

  versionFileUrl: (id: string, version: number) =>
    `${API_URL}/documents/${id}/versions/${version}/file`,

  createDocument: (input: {
    type: DocumentType
    title?: string
    file: File
  }) => {
    const form = new FormData()
    form.set("type", input.type)
    if (input.title) form.set("title", input.title)
    form.set("file", input.file)
    return request<UploadResponse>("/documents", { method: "POST", body: form })
  },

  createVersion: (id: string, file: File) => {
    const form = new FormData()
    form.set("file", file)
    return request<UploadResponse>(`/documents/${id}/versions`, {
      method: "POST",
      body: form,
    })
  },

  retryDocument: (id: string) =>
    postJson<UploadResponse>(`/documents/${id}/retry`),

  reviewValue: (id: string, body: ReviewValueBody) =>
    postJson<ValueView>(`/values/${id}/review`, body),
}
