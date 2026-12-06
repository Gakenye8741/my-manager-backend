import { z } from "zod";

const uuidField = z.string().uuid("Must be a UUID");

const billingCycleField = z.enum(["monthly", "quarterly", "yearly", "one_time"]);

// ============================================================================
// SUMMARY
// ============================================================================

export const summaryQuerySchema = z
  .object({
    includeInactive: z.enum(["true", "false"]).optional(),
  })
  .strict();

// ============================================================================
// UPCOMING FEED
// ============================================================================

export const upcomingQuerySchema = z
  .object({
    days: z.coerce.number().int().min(1).max(365).optional(), // default 30
    includeInactive: z.enum(["true", "false"]).optional(),
    includeOverdue: z.enum(["true", "false"]).optional(), // default true
    cycle: billingCycleField.optional(),
  })
  .strict();

// ============================================================================
// ALERTS
// ============================================================================

export const scanAlertsSchema = z
  .object({
    dryRun: z.boolean().optional(), // if true, don't write — just report what would be created
  })
  .strict();

// ============================================================================
// SKIP CYCLE
// ============================================================================

export const skipCycleSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

// ============================================================================
// TOGGLE AUTO-RENEW
// ============================================================================

export const toggleAutoRenewSchema = z
  .object({
    autoRenew: z.boolean(),
  })
  .strict();

// ============================================================================
// TYPES
// ============================================================================

export type TSummaryQuery = z.infer<typeof summaryQuerySchema>;
export type TUpcomingQuery = z.infer<typeof upcomingQuerySchema>;
export type TScanAlerts = z.infer<typeof scanAlertsSchema>;
export type TSkipCycle = z.infer<typeof skipCycleSchema>;
export type TToggleAutoRenew = z.infer<typeof toggleAutoRenewSchema>;