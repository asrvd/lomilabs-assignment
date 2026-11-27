import { DocumentDetailView } from "@/components/document-detail"

export default async function Page(props: PageProps<"/documents/[id]">) {
  const { id } = await props.params
  return <DocumentDetailView id={id} />
}
