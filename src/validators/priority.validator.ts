import { z } from "zod";

const uuidField = z.string().uuid("Must be a UUID");

const dateOnlyField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

// ============================================================================
// PROJECT FREEZE
// ============================================================================

/**
 * Freeze a project for 1-30 days (default 14) or until a specific date.
 * The two forms are mutually exclusive.
 */
export const freezeProjectSchema = z
  .object({
    days: z.number().int().min(1).max(30).optional(),
    until: dateOnlyField.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (data) => (data.days !== undefined) !== (data.until !== undefined),
    "Provide exactly one of `days` or `until`"
  );

export const updateFreezeSchema = z
  .object({
    days: z.number().int().min(1).max(30).optional(),
    until: dateOnlyField.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.days !== undefined ||
      data.until !== undefined ||
      data.reason !== undefined,
    "Provide at least one field to update"
  )
  .refine(
    (data) => !(data.days !== undefined && data.until !== undefined),
    "Provide at most one of `days` or `until`"
  );

export const listFreezesQuerySchema = z
  .object({
    includeExpired: z.enum(["true", "false"]).optional(),
  })
  .strict();

// ============================================================================
// PICKS (Pick My 3 screen)
// ============================================================================

export const picksQuerySchema = z
  .object({
    date: dateOnlyField.optional(),
    reveal: z.enum(["true", "false"]).optional(),
  })
  .strict();

export const candidatesQuerySchema = z
  .object({
    date: dateOnlyField.optional(),
    shift: z.enum(["day", "night"]).optional(),
    includeFrozen: z.enum(["true", "false"]).optional(),
  })
  .strict();

export const pickTaskSchema = z
  .object({
    order: z.number().int().min(1).max(3).optional(),
  })
  .strict();

// ============================================================================
// TYPES
// ============================================================================

export type TFreezeProject = z.infer<typeof freezeProjectSchema>;
export type TUpdateFreeze = z.infer<typeof updateFreezeSchema>;
export type TListFreezesQuery = z.infer<typeof listFreezesQuerySchema>;
export type TPicksQuery = z.infer<typeof picksQuerySchema>;
export type TCandidatesQuery = z.infer<typeof candidatesQuerySchema>;
export type TPickTask = z.infer<typeof pickTaskSchema>;