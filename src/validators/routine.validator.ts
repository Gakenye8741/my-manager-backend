import { z } from "zod";

// ============================================================================
// SHARED FIELDS — mirror the DB enums
// ============================================================================

const shiftModeField = z.enum(["day", "night"]);
const energyLevelField = z.enum(["high", "normal", "tired"]);
const taskPriorityField = z.enum(["low", "medium", "high", "critical"]);
const taskStatusField = z.enum([
  "todo",
  "in_progress",
  "blocked",
  "done",
  "rolled_over",
]);

const dateOnlyField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

const isoDateTimeField = z
  .string()
  .datetime({ message: "Invalid ISO timestamp" });

const uuidField = z.string().uuid("Must be a UUID");

// ============================================================================
// DAILY TASKS
// ============================================================================

export const createDailyTaskSchema = z
  .object({
    id: uuidField.optional(), // client-supplied id for offline-created tasks
    title: z.string().trim().min(1).max(200),
    notes: z.string().trim().max(2000).optional(),
    shiftMode: shiftModeField.optional(),
    priority: taskPriorityField.optional(),
    status: taskStatusField.optional(),
    isHeavyTask: z.boolean().optional(),
    isRuleOfThree: z.boolean().optional(),
    ruleOfThreeOrder: z.number().int().min(1).max(3).optional().nullable(),
    scheduledDate: dateOnlyField,
    estimatedMinutes: z.number().int().min(1).max(600).optional(),
    projectId: uuidField.optional().nullable(),
  })
  .strict();

export const updateDailyTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    notes: z.string().trim().max(2000).optional().nullable(),
    shiftMode: shiftModeField.optional(),
    priority: taskPriorityField.optional(),
    status: taskStatusField.optional(),
    isHeavyTask: z.boolean().optional(),
    isRuleOfThree: z.boolean().optional(),
    ruleOfThreeOrder: z.number().int().min(1).max(3).optional().nullable(),
    scheduledDate: dateOnlyField.optional(),
    estimatedMinutes: z.number().int().min(1).max(600).optional().nullable(),
    actualMinutes: z.number().int().min(0).max(1440).optional(),
    projectId: uuidField.optional().nullable(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const listDailyTasksQuerySchema = z
  .object({
    date: dateOnlyField.optional(),
    from: dateOnlyField.optional(),
    to: dateOnlyField.optional(),
    shift: shiftModeField.optional(),
    status: taskStatusField.optional(),
    energy: energyLevelField.optional(), // explicit override for today's check-in
    includeRolledOver: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

export const rolloverTaskSchema = z
  .object({
    targetDate: dateOnlyField.optional(), // defaults to tomorrow
    targetShiftMode: shiftModeField.optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const setRuleOfThreeSchema = z
  .object({
    order: z.union([z.number().int().min(1).max(3), z.null()]),
    swapWithTaskId: uuidField.optional(),
  })
  .strict();

// ============================================================================
// ENERGY CHECK-INS
// ============================================================================

export const createEnergyCheckInSchema = z
  .object({
    checkInDate: dateOnlyField.optional(), // defaults to today (UTC)
    shiftMode: shiftModeField.optional(),
    energyLevel: energyLevelField,
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const updateEnergyCheckInSchema = z
  .object({
    shiftMode: shiftModeField.optional(),
    energyLevel: energyLevelField.optional(),
    note: z.string().trim().max(500).optional().nullable(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const listEnergyCheckInsQuerySchema = z
  .object({
    from: dateOnlyField.optional(),
    to: dateOnlyField.optional(),
    limit: z.coerce.number().int().min(1).max(90).optional(),
  })
  .strict();

// ============================================================================
// FOCUS SESSIONS
// ============================================================================

export const createFocusSessionSchema = z
  .object({
    taskId: uuidField.optional(),
    focusMinutes: z.number().int().min(1).max(180).optional(),
    breakMinutes: z.number().int().min(0).max(60).optional(),
    summaryNote: z.string().trim().max(1000).optional(),
    startedAt: isoDateTimeField.optional(),
  })
  .strict();

export const updateFocusSessionSchema = z
  .object({
    endedAt: isoDateTimeField.optional(),
    focusMinutes: z.number().int().min(1).max(180).optional(),
    breakMinutes: z.number().int().min(0).max(60).optional(),
    completedFullCycle: z.boolean().optional(),
    summaryNote: z.string().trim().max(1000).optional().nullable(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const listFocusSessionsQuerySchema = z
  .object({
    from: dateOnlyField.optional(),
    to: dateOnlyField.optional(),
    taskId: uuidField.optional(),
    active: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();

// ============================================================================
// TODAY DASHBOARD
// ============================================================================

export const todayDashboardQuerySchema = z
  .object({
    date: dateOnlyField.optional(),
    shift: shiftModeField.optional(),
  })
  .strict();

// ============================================================================
// TYPES
// ============================================================================

export type TCreateDailyTask = z.infer<typeof createDailyTaskSchema>;
export type TUpdateDailyTask = z.infer<typeof updateDailyTaskSchema>;
export type TListDailyTasksQuery = z.infer<typeof listDailyTasksQuerySchema>;
export type TRolloverTask = z.infer<typeof rolloverTaskSchema>;
export type TSetRuleOfThree = z.infer<typeof setRuleOfThreeSchema>;

export type TCreateEnergyCheckIn = z.infer<typeof createEnergyCheckInSchema>;
export type TUpdateEnergyCheckIn = z.infer<typeof updateEnergyCheckInSchema>;
export type TListEnergyCheckInsQuery = z.infer<typeof listEnergyCheckInsQuerySchema>;

export type TCreateFocusSession = z.infer<typeof createFocusSessionSchema>;
export type TUpdateFocusSession = z.infer<typeof updateFocusSessionSchema>;
export type TListFocusSessionsQuery = z.infer<typeof listFocusSessionsQuerySchema>;

export type TTodayDashboardQuery = z.infer<typeof todayDashboardQuerySchema>;