import { z } from "zod";

// ============================================================================
// SHARED FIELD RULES
// ============================================================================

const isoDateField = z
    .string({
        required_error: "Date is required",
        invalid_type_error: "Date must be a string",
    })
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format")
    .refine((v) => {
        const d = new Date(`${v}T00:00:00Z`);
        return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
    }, "Date must be a real calendar date");

const uuidField = z
    .string({ invalid_type_error: "Must be a string" })
    .trim()
    .uuid("Must be a valid UUID");

const taskTitleField = z
    .string({
        required_error: "Task title is required",
        invalid_type_error: "Task title must be a string",
    })
    .trim()
    .min(1, "Task title cannot be empty")
    .max(300, "Task title cannot exceed 300 characters");

const notesField = z
    .string({ invalid_type_error: "Notes must be a string" })
    .max(5000, "Notes cannot exceed 5000 characters")
    .nullable();

const priorityField = z.enum(["low", "medium", "high", "critical"]);
const shiftModeField = z.enum(["day", "night"]);
const taskStatusField = z.enum([
    "todo",
    "in_progress",
    "blocked",
    "done",
    "rolled_over",
]);
const energyLevelField = z.enum(["high", "normal", "tired"]);

const minutesEstimateField = z
    .number({ invalid_type_error: "Estimated minutes must be a number" })
    .int("Estimated minutes must be a whole number")
    .min(0, "Estimated minutes cannot be negative")
    .max(1440, "Estimated minutes cannot exceed 24 hours");

const ruleOfThreeOrderField = z
    .number({ invalid_type_error: "Rule-of-3 slot must be a number" })
    .int("Rule-of-3 slot must be a whole number")
    .min(1, "Rule-of-3 slot must be 1, 2, or 3")
    .max(3, "Rule-of-3 slot must be 1, 2, or 3");

// ============================================================================
// DAILY TASKS
// ============================================================================

export const createTaskValidator = z
    .object({
        id: uuidField.optional(),
        projectId: uuidField.nullable().optional(),
        title: taskTitleField,
        notes: notesField.optional(),
        shiftMode: shiftModeField.default("night"),
        priority: priorityField.default("medium"),
        isHeavyTask: z.boolean().default(true),
        isRuleOfThree: z.boolean().default(false),
        ruleOfThreeOrder: ruleOfThreeOrderField.optional(),
        scheduledDate: isoDateField,
        estimatedMinutes: minutesEstimateField.default(45),
    })
    .strict()
    .refine(
        (data) =>
            !data.isRuleOfThree || data.ruleOfThreeOrder !== undefined,
        "ruleOfThreeOrder is required when isRuleOfThree is true"
    );

export const updateTaskValidator = z
    .object({
        projectId: uuidField.nullable().optional(),
        title: taskTitleField.optional(),
        notes: notesField.optional(),
        shiftMode: shiftModeField.optional(),
        priority: priorityField.optional(),
        status: taskStatusField.optional(),
        isHeavyTask: z.boolean().optional(),
        isRuleOfThree: z.boolean().optional(),
        ruleOfThreeOrder: ruleOfThreeOrderField.nullable().optional(),
        scheduledDate: isoDateField.optional(),
        estimatedMinutes: minutesEstimateField.optional(),
        actualMinutes: z.number().int().min(0).optional(),
    })
    .strict()
    .refine(
        (data) => Object.keys(data).length > 0,
        "Provide at least one field to update"
    );

export const markTaskStatusValidator = z
    .object({
        status: taskStatusField,
        actualMinutes: z.number().int().min(0).optional(),
    })
    .strict();

export const rolloverTaskValidator = z
    .object({
        reason: z
            .string({
                required_error: "Rollover reason is required",
            })
            .trim()
            .min(1, "Rollover reason cannot be empty")
            .max(500, "Rollover reason cannot exceed 500 characters"),
        toDate: isoDateField.optional(),
    })
    .strict();

export const listTasksQueryValidator = z
    .object({
        from: isoDateField.optional(),
        to: isoDateField.optional(),
        status: taskStatusField.optional(),
        projectId: uuidField.optional(),
        priority: priorityField.optional(),
        shiftMode: shiftModeField.optional(),
        isRuleOfThree: z
            .enum(["true", "false"])
            .transform((v) => v === "true")
            .optional(),
        limit: z.coerce.number().int().min(1).max(500).default(200),
        offset: z.coerce.number().int().min(0).default(0),
    })
    .strict();

export const bulkRolloverValidator = z
    .object({
        fromDate: isoDateField,
        toDate: isoDateField,
        reason: z.string().trim().min(1).max(500),
    })
    .strict();

export const rescheduleTaskValidator = z
    .object({
        newDate: isoDateField,
    })
    .strict();

// ============================================================================
// ENERGY CHECK-INS
// ============================================================================

export const createEnergyCheckInValidator = z
    .object({
        id: uuidField.optional(),
        checkInDate: isoDateField.optional(),
        shiftMode: shiftModeField.default("day"),
        energyLevel: energyLevelField,
        note: z
            .string()
            .max(1000, "Note cannot exceed 1000 characters")
            .nullable()
            .optional(),
    })
    .strict();

export const upsertEnergyCheckInValidator = createEnergyCheckInValidator;

export const updateEnergyCheckInValidator = z
    .object({
        shiftMode: shiftModeField.optional(),
        energyLevel: energyLevelField.optional(),
        note: z.string().max(1000).nullable().optional(),
    })
    .strict()
    .refine(
        (data) => Object.keys(data).length > 0,
        "Provide at least one field to update"
    );

export const listEnergyQueryValidator = z
    .object({
        from: isoDateField.optional(),
        to: isoDateField.optional(),
        energyLevel: energyLevelField.optional(),
        limit: z.coerce.number().int().min(1).max(365).default(30),
    })
    .strict();

export const energyTrendQueryValidator = z
    .object({
        days: z.coerce.number().int().min(1).max(90).default(14),
    })
    .strict();

// ============================================================================
// FOCUS SESSIONS
// ============================================================================

export const createFocusSessionValidator = z
    .object({
        id: uuidField.optional(),
        taskId: uuidField.optional(),
        focusMinutes: z
            .number()
            .int()
            .min(1, "Focus minutes must be at least 1")
            .max(180, "Focus minutes cannot exceed 180")
            .default(45),
        breakMinutes: z
            .number()
            .int()
            .min(0, "Break minutes cannot be negative")
            .max(60, "Break minutes cannot exceed 60")
            .default(10),
    })
    .strict();

export const startFocusSessionValidator = createFocusSessionValidator;

export const completeFocusSessionValidator = z
    .object({
        completedFullCycle: z.boolean().default(true),
        summaryNote: z.string().max(2000).optional(),
    })
    .strict();

export const abandonFocusSessionValidator = z
    .object({
        reason: z.string().trim().max(500).optional(),
    })
    .strict();

export const listFocusQueryValidator = z
    .object({
        from: isoDateField.optional(),
        to: isoDateField.optional(),
        taskId: uuidField.optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
    })
    .strict();

// ============================================================================
// EXPORTED TYPES
// ============================================================================

export type TCreateTask = z.infer<typeof createTaskValidator>;
export type TUpdateTask = z.infer<typeof updateTaskValidator>;
export type TMarkTaskStatus = z.infer<typeof markTaskStatusValidator>;
export type TRolloverTask = z.infer<typeof rolloverTaskValidator>;
export type TListTasksQuery = z.infer<typeof listTasksQueryValidator>;
export type TBulkRollover = z.infer<typeof bulkRolloverValidator>;
export type TRescheduleTask = z.infer<typeof rescheduleTaskValidator>;

export type TCreateEnergyCheckIn = z.infer<typeof createEnergyCheckInValidator>;
export type TUpsertEnergyCheckIn = z.infer<typeof upsertEnergyCheckInValidator>;
export type TUpdateEnergyCheckIn = z.infer<typeof updateEnergyCheckInValidator>;
export type TListEnergyQuery = z.infer<typeof listEnergyQueryValidator>;
export type TEnergyTrendQuery = z.infer<typeof energyTrendQueryValidator>;

export type TCreateFocusSession = z.infer<typeof createFocusSessionValidator>;
export type TStartFocusSession = z.infer<typeof startFocusSessionValidator>;
export type TCompleteFocusSession = z.infer<typeof completeFocusSessionValidator>;
export type TAbandonFocusSession = z.infer<typeof abandonFocusSessionValidator>;
export type TListFocusQuery = z.infer<typeof listFocusQueryValidator>;