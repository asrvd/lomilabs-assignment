import { DocumentFields, type DocumentType, type ValueView } from "@lomi/shared";
import type { ValueWithLineage } from "../services/documents.service";
import { toValueView } from "./documents";

export function toReviewedValue(r: { value: ValueWithLineage; documentType: DocumentType }): ValueView {
  const def = DocumentFields[r.documentType].find((d) => d.field === r.value.field);
  return toValueView(r.value, def?.type ?? "string");
}
