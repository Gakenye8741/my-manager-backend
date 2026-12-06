import { z } from "zod";

const uuidField = z.string().uuid("Must be a UUID");

const dateOnlyField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

const channelField = z.enum([
  "whatsapp",
  "email",
  "call",
  "sms",
  "telegram",
]);

const urlField = z
  .string()
  .trim()
  .max(1000)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  }, "Must be a valid http(s) URL");

// ============================================================================
// LOG CREATE / UPDATE
// ============================================================================
//
// Accepts BOTH a raw `agreedScopeOrDecision` (free text) AND structured
// fields (`deliverables`, `paymentTerms`, `previewLink`). If any structured
// field is provided, the service composes them into `agreedScopeOrDecision`
// using a parseable `## Header` format. If `agreedScopeOrDecision` is also
// provided alongside structured fields, the structured fields win — the
// raw text is treated as a fallback only.

const structuredFieldsShape = {
  deliverables: z.string().trim().max(4000).optional(),
  paymentTerms: z.string().trim().max(2000).optional(),
  previewLink: urlField.optional(),
};

export const createLogSchema = z
  .object({
    clientId: uuidField,
    projectId: uuidField.optional().nullable(),
    invoiceId: uuidField.optional().nullable(),
    channel: channelField,
    summary: z.string().trim().min(1).max(4000), // feedback / what they said
    agreedScopeOrDecision: z.string().trim().max(8000).optional(),
    ...structuredFieldsShape,
    followUpDate: dateOnlyField.optional().nullable(),
    followUpCompleted: z.boolean().optional(),
  })
  .strict();

export const updateLogSchema = z
  .object({
    projectId: uuidField.optional().nullable(),
    invoiceId: uuidField.optional().nullable(),
    channel: channelField.optional(),
    summary: z.string().trim().min(1).max(4000).optional(),
    agreedScopeOrDecision: z.string().trim().max(8000).optional().nullable(),
    deliverables: z.string().trim().max(4000).optional().nullable(),
    paymentTerms: z.string().trim().max(2000).optional().nullable(),
    previewLink: urlField.optional().nullable(),
    followUpDate: dateOnlyField.optional().nullable(),
    followUpCompleted: z.boolean().optional(),
  })
  .strict()
  .refine(
    (d) => Object.keys(d).length > 0,
    "Provide at least one field to update"
  );

export const completeFollowUpSchema = z
  .object({
    note: z.string().trim().max(1000).optional(), // appended to summary
  })
  .strict();

// ============================================================================
// LIST / QUERIES
// ============================================================================

export const listLogsQuerySchema = z
  .object({
    clientId: uuidField.optional(),
    projectId: uuidField.optional(),
    invoiceId: uuidField.optional(),
    channel: channelField.optional(),
    followUpStatus: z.enum(["pending", "overdue", "completed", "none"]).optional(),
    from: dateOnlyField.optional(), // createdAt range
    to: dateOnlyField.optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

export const clientListQuerySchema = z
  .object({
    search: z.string().trim().max(200).optional(),
    includeNoLogs: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

export const followUpsQuerySchema = z
  .object({
    days: z.coerce.number().int().min(1).max(365).optional(), // upcoming window, default 30
    includeCompleted: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

// ============================================================================
// TYPES
// ============================================================================

export type TCreateLog = z.infer<typeof createLogSchema>;
export type TUpdateLog = z.infer<typeof updateLogSchema>;
export type TCompleteFollowUp = z.infer<typeof completeFollowUpSchema>;
export type TListLogsQuery = z.infer<typeof listLogsQuerySchema>;
export type TClientListQuery = z.infer<typeof clientListQuerySchema>;
export type TFollowUpsQuery = z.infer<typeof followUpsQuerySchema>;