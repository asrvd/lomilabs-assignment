import { z } from "zod";

const Note = z.string().trim().min(1).max(1000).optional();

// POST /values/:id/review
// Approving a gap (value = null) confirms the field is genuinely absent;
// correcting a gap fills it in.
export const ReviewValueBody = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approved"), note: Note }),
  z.object({
    action: z.literal("corrected"),
    correctedValue: z.string().trim().min(1).max(1000),
    note: Note,
  }),
]);
export type ReviewValueBody = z.infer<typeof ReviewValueBody>;
