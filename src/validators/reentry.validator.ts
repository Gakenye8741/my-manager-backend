import { z } from "zod";

const uuidField = z.string().uuid("Must be a UUID");

const dateOnlyField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

// ============================================================================
// LAST-STOP BOOKMARK
// ============================================================================

export const createBookmarkSchema = z
  .object({
    contextLabel: z.string().trim().min(1).max(200),
    projectId: uuidField.optional().nullable(),
    lastFileOrArea: z.string().trim().max(500).optional().nullable(),
    lastStopSummary: z.string().trim().min(1).max(2000),
    nextResumeCommand: z.string().trim().max(1000).optional().nullable(),
    blockerNote: z.string().trim().max(1000).optional().nullable(),
    metadata: z.record(z.unknown()).optional(),
  })
  .strict();

export const updateBookmarkSchema = z
  .object({
    contextLabel: z.string().trim().min(1).max(200).optional(),
    projectId: uuidField.optional().nullable(),
    lastFileOrArea: z.string().trim().max(500).optional().nullable(),
    lastStopSummary: z.string().trim().min(1).max(2000).optional(),
    nextResumeCommand: z.string().trim().max(1000).optional().nullable(),
    blockerNote: z.string().trim().max(1000).optional().nullable(),
    metadata: z.record(z.unknown()).optional().nullable(),
    isResolved: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const listBookmarksQuerySchema = z
  .object({
    includeResolved: z.enum(["true", "false"]).optional(),
    projectId: uuidField.optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

// ============================================================================
// SESSION ROLLOVER
// ============================================================================

const rolloverEntrySchema = z
  .object({
    taskId: uuidField,
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const rolloverSessionSchema = z
  .object({
    tasks: z.array(rolloverEntrySchema).min(1).max(100),
    targetDate: dateOnlyField.optional(),
    targetShiftMode: z.enum(["day", "night"]).optional(),
  })
  .strict();

export const rolloverPreviewQuerySchema = z
  .object({
    date: dateOnlyField.optional(),
  })
  .strict();

// ============================================================================
// TYPES
// ============================================================================

export type TCreateBookmark = z.infer<typeof createBookmarkSchema>;
export type TUpdateBookmark = z.infer<typeof updateBookmarkSchema>;
export type TListBookmarksQuery = z.infer<typeof listBookmarksQuerySchema>;
export type TRolloverSession = z.infer<typeof rolloverSessionSchema>;
export type TRolloverPreviewQuery = z.infer<typeof rolloverPreviewQuerySchema>;