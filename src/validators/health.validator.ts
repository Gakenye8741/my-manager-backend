import { z } from "zod";

const uuidField = z.string().uuid("Must be a UUID");

const dateOnlyField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

/**
 * HH:MM (24-hour). Accepts both `9:30` and `09:30`.
 * Rejects `24:00`, `9:60`, `abc`, etc.
 */
const timeOfDayField = z
  .string()
  .trim()
  .refine((val) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(val);
    if (!match) return false;
    const h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    return h >= 0 && h <= 23 && m >= 0 && m <= 59;
  }, "Time must be HH:MM (24-hour format)");

/**
 * HH:MM or HH:MM:SS — used for quietHoursStart/End which live as
 * Postgres `time` columns (returned as strings like '22:00:00').
 */
const timeField = z
  .string()
  .trim()
  .refine((val) => {
    const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(val);
    if (!match) return false;
    const h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const s = match[3] ? parseInt(match[3], 10) : 0;
    return h >= 0 && h <= 23 && m >= 0 && m <= 59 && s >= 0 && s <= 59;
  }, "Time must be HH:MM or HH:MM:SS");

// ============================================================================
// DAILY HEALTH LOG — full create / update
// ============================================================================

export const upsertHealthLogSchema = z
  .object({
    logDate: dateOnlyField.optional(), // defaults to today
    sleepHours: z
      .number()
      .min(0, "Sleep hours cannot be negative")
      .max(24, "Sleep hours cannot exceed 24")
      .optional()
      .nullable(),
    waterGlasses: z.number().int().min(0).max(50).optional(),
    mealsLogged: z.number().int().min(0).max(20).optional(),
    workedOut: z.boolean().optional(),
    workoutNote: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

export const updateHealthLogSchema = z
  .object({
    sleepHours: z.number().min(0).max(24).optional().nullable(),
    waterGlasses: z.number().int().min(0).max(50).optional(),
    mealsLogged: z.number().int().min(0).max(20).optional(),
    workedOut: z.boolean().optional(),
    workoutNote: z.string().trim().max(500).optional().nullable(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const listHealthLogsQuerySchema = z
  .object({
    from: dateOnlyField.optional(),
    to: dateOnlyField.optional(),
    limit: z.coerce.number().int().min(1).max(365).optional(),
  })
  .strict();

// ============================================================================
// QUICK ACTIONS — sleep, water, meals, workout
// ============================================================================

export const logSleepSchema = z
  .object({
    logDate: dateOnlyField.optional(), // defaults to today
    hours: z
      .number()
      .min(0, "Sleep hours cannot be negative")
      .max(24, "Sleep hours cannot exceed 24"),
  })
  .strict();

export const incrementWaterSchema = z
  .object({
    logDate: dateOnlyField.optional(),
    glasses: z.number().int().min(1).max(20).optional(), // default 1
  })
  .strict();

export const incrementMealsSchema = z
  .object({
    logDate: dateOnlyField.optional(),
    meals: z.number().int().min(1).max(10).optional(), // default 1
  })
  .strict();

export const logWorkoutSchema = z
  .object({
    logDate: dateOnlyField.optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

// ============================================================================
// REMINDERS (userSettings)
// ============================================================================

export const updateRemindersSchema = z
  .object({
    hydrationReminderTimes: z.array(timeOfDayField).max(20).optional(),
    mealReminderTimes: z.array(timeOfDayField).max(10).optional(),
    quietHoursStart: timeField.optional().nullable(),
    quietHoursEnd: timeField.optional().nullable(),
    sleepWarningThresholdHours: z.number().min(1).max(12).optional(),
    sleepWarningConsecutiveNights: z.number().int().min(1).max(7).optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  )
  .refine((data) => {
    // Quiet hours: either both set or both null
    const hasStart = data.quietHoursStart !== undefined;
    const hasEnd = data.quietHoursEnd !== undefined;
    if (!hasStart && !hasEnd) return true; // not touched
    // Both must be present and non-null, or both null
    const startNull = data.quietHoursStart === null;
    const endNull = data.quietHoursEnd === null;
    return startNull === endNull;
  }, "quietHoursStart and quietHoursEnd must both be set or both cleared");

// ============================================================================
// TYPES
// ============================================================================

export type TUpsertHealthLog = z.infer<typeof upsertHealthLogSchema>;
export type TUpdateHealthLog = z.infer<typeof updateHealthLogSchema>;
export type TListHealthLogsQuery = z.infer<typeof listHealthLogsQuerySchema>;
export type TLogSleep = z.infer<typeof logSleepSchema>;
export type TIncrementWater = z.infer<typeof incrementWaterSchema>;
export type TIncrementMeals = z.infer<typeof incrementMealsSchema>;
export type TLogWorkout = z.infer<typeof logWorkoutSchema>;
export type TUpdateReminders = z.infer<typeof updateRemindersSchema>;