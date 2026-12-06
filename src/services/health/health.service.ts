import {
  and,
  asc,
  desc,
  eq,
  gte,
  isNull,
  lte,
  sql,
} from "drizzle-orm";

import db from "../../drizzle/db";
import {
  TSelectHealthLog,
  TSelectUserSettings,
  healthLogs,
  notifications,
  userSettings,
} from "../../drizzle/schema";

import type {
  TIncrementMeals,
  TIncrementWater,
  TListHealthLogsQuery,
  TLogSleep,
  TLogWorkout,
  TUpdateHealthLog,
  TUpdateReminders,
  TUpsertHealthLog,
} from "../../validators/health.validator";

// ============================================================================
// CONSTANTS
// ============================================================================

const DEFAULT_LOG_LIMIT = 90;
const STREAK_LOOKBACK_DAYS = 365;

// ============================================================================
// ERRORS
// ============================================================================

export type HealthErrorCode =
  | "HEALTH_LOG_NOT_FOUND"
  | "SETTINGS_NOT_FOUND"
  | "INVALID_INPUT"
  | "QUIET_HOURS_MISMATCH";

export class HealthServiceError extends Error {
  public readonly code: HealthErrorCode;
  public readonly status: number;

  constructor(message: string, code: HealthErrorCode, status = 400) {
    super(message);
    this.name = "HealthServiceError";
    this.code = code;
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

const addDays = (dateStr: string, days: number): string => {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const assertLogOwnership = async (
  userId: string,
  id: string
): Promise<TSelectHealthLog> => {
  const log = await db.query.healthLogs.findFirst({
    where: and(
      eq(healthLogs.id, id),
      eq(healthLogs.userId, userId),
      isNull(healthLogs.deletedAt)
    ),
  });
  if (!log) {
    throw new HealthServiceError(
      "Health log not found.",
      "HEALTH_LOG_NOT_FOUND",
      404
    );
  }
  return log;
};

const getSettings = async (
  userId: string
): Promise<TSelectUserSettings> => {
  const settings = await db.query.userSettings.findFirst({
    where: eq(userSettings.userId, userId),
  });
  if (!settings) {
    throw new HealthServiceError(
      "User settings are missing. Complete onboarding first.",
      "SETTINGS_NOT_FOUND",
      404
    );
  }
  return settings;
};

/**
 * Upsert a log row for a given (userId, logDate).
 *
 * Partial upsert semantics: fields not supplied in `patch` keep their
 * existing values (or column defaults if the row is being created).
 */
const upsertLogRow = async (
  userId: string,
  logDate: string,
  patch: Partial<{
    sleepHours: number | null;
    waterGlasses: number;
    mealsLogged: number;
    workedOut: boolean;
    workoutNote: string | null;
  }>
): Promise<{ log: TSelectHealthLog; created: boolean }> => {
  const existing = await db.query.healthLogs.findFirst({
    where: and(
      eq(healthLogs.userId, userId),
      eq(healthLogs.logDate, logDate),
      isNull(healthLogs.deletedAt)
    ),
  });

  if (existing) {
    const [updated] = await db
      .update(healthLogs)
      .set({
        ...patch,
        updatedAt: new Date(),
      })
      .where(eq(healthLogs.id, existing.id))
      .returning();
    return { log: updated, created: false };
  }

  const [created] = await db
    .insert(healthLogs)
    .values({
      userId,
      logDate,
      sleepHours: patch.sleepHours ?? null,
      waterGlasses: patch.waterGlasses ?? 0,
      mealsLogged: patch.mealsLogged ?? 0,
      workedOut: patch.workedOut ?? false,
      workoutNote: patch.workoutNote ?? null,
    })
    .returning();

  return { log: created, created: true };
};

// ============================================================================
// BURNOUT CHECK
// ============================================================================

export type BurnoutNight = {
  date: string;
  sleepHours: number | null;
  belowThreshold: boolean;
};

export type BurnoutStatus = {
  isWarned: boolean;
  consecutiveLowNights: number;
  thresholdHours: number;
  requiredNights: number;
  recentNights: BurnoutNight[];
};

/**
 * Evaluates whether the user is currently in a burnout-warning state.
 *
 * A "night" counts as low when its `sleepHours` is non-null and below
 * `thresholdHours`. Missing days break the streak. Today is skipped if
 * it has no log yet (grace period — you haven't done today's log).
 */
const evaluateBurnout = async (
  userId: string,
  todayDate: string,
  thresholdHours: number,
  requiredNights: number
): Promise<BurnoutStatus> => {
  const windowStart = addDays(todayDate, -requiredNights);

  const logs = await db.query.healthLogs.findMany({
    where: and(
      eq(healthLogs.userId, userId),
      isNull(healthLogs.deletedAt),
      gte(healthLogs.logDate, windowStart),
      lte(healthLogs.logDate, todayDate)
    ),
  });

  const byDate = new Map<string, TSelectHealthLog>();
  for (const log of logs) byDate.set(log.logDate, log);

  // If today has no log, start from yesterday (grace period).
  const todayLog = byDate.get(todayDate);
  const startOffset = todayLog ? 0 : 1;

  let consecutiveLow = 0;
  const recentNights: BurnoutNight[] = [];

  for (let i = startOffset; i < startOffset + requiredNights; i++) {
    const date = addDays(todayDate, -i);
    const log = byDate.get(date);
    const hours = log?.sleepHours ?? null;
    const belowThreshold =
      hours !== null && hours < thresholdHours;

    recentNights.push({ date, sleepHours: hours, belowThreshold });

    if (belowThreshold) {
      consecutiveLow++;
    } else {
      break; // streak broken by good sleep or missing day
    }
  }

  return {
    isWarned: consecutiveLow >= requiredNights,
    consecutiveLowNights: consecutiveLow,
    thresholdHours,
    requiredNights,
    recentNights,
  };
};

/**
 * Create a burnout-warning notification if the user is currently in a
 * warned state and no notification exists for today yet.
 *
 * Uses the notifications dedupe key (`burnout_warning:<logDate>`) so
 * re-logging the same day doesn't spam the user.
 */
const maybeCreateBurnoutNotification = async (
  userId: string,
  logDate: string,
  status: BurnoutStatus
): Promise<boolean> => {
  if (!status.isWarned) return false;

  const inserted = await db
    .insert(notifications)
    .values({
      userId,
      channel: "both",
      category: "burnout_warning",
      entityType: "health_log",
      dedupeKey: `burnout_warning:${logDate}`,
      title: "Burnout warning",
      body:
        `You've had ${status.consecutiveLowNights} consecutive nights ` +
        `below ${status.thresholdHours} hours of sleep. ` +
        `Consider an early night tonight.`,
      status: "pending",
    })
    .onConflictDoNothing()
    .returning({ id: notifications.id });

  return inserted.length > 0;
};

// ============================================================================
// HEALTH LOGS — CRUD
// ============================================================================

export const upsertHealthLogService = async (
  userId: string,
  input: TUpsertHealthLog
): Promise<{
  log: TSelectHealthLog;
  created: boolean;
  burnout: BurnoutStatus;
  notificationCreated: boolean;
}> => {
  const date = input.logDate ?? todayDateString();
  const settings = await getSettings(userId);

  const patch: Partial<{
    sleepHours: number | null;
    waterGlasses: number;
    mealsLogged: number;
    workedOut: boolean;
    workoutNote: string | null;
  }> = {};

  if (input.sleepHours !== undefined) patch.sleepHours = input.sleepHours;
  if (input.waterGlasses !== undefined) patch.waterGlasses = input.waterGlasses;
  if (input.mealsLogged !== undefined) patch.mealsLogged = input.mealsLogged;
  if (input.workedOut !== undefined) patch.workedOut = input.workedOut;
  if (input.workoutNote !== undefined) patch.workoutNote = input.workoutNote;

  const { log, created } = await upsertLogRow(userId, date, patch);

  // Run the burnout check after the log is persisted so it's reflected.
  const burnout = await evaluateBurnout(
    userId,
    todayDateString(),
    settings.sleepWarningThresholdHours,
    settings.sleepWarningConsecutiveNights
  );

  let notificationCreated = false;
  if (burnout.isWarned) {
    notificationCreated = await maybeCreateBurnoutNotification(
      userId,
      date,
      burnout
    );
    if (log.burnoutWarningTriggered !== true) {
      const [flagged] = await db
        .update(healthLogs)
        .set({ burnoutWarningTriggered: true, updatedAt: new Date() })
        .where(eq(healthLogs.id, log.id))
        .returning();
      return {
        log: flagged,
        created,
        burnout,
        notificationCreated,
      };
    }
  }

  return { log, created, burnout, notificationCreated };
};

export const getHealthLogByDateService = async (
  userId: string,
  date: string
): Promise<TSelectHealthLog | undefined> => {
  return db.query.healthLogs.findFirst({
    where: and(
      eq(healthLogs.userId, userId),
      eq(healthLogs.logDate, date),
      isNull(healthLogs.deletedAt)
    ),
  });
};

export const listHealthLogsService = async (
  userId: string,
  query: TListHealthLogsQuery
): Promise<TSelectHealthLog[]> => {
  const conditions = [
    eq(healthLogs.userId, userId),
    isNull(healthLogs.deletedAt),
  ];

  if (query.from) conditions.push(gte(healthLogs.logDate, query.from));
  if (query.to) conditions.push(lte(healthLogs.logDate, query.to));

  return db.query.healthLogs.findMany({
    where: and(...conditions),
    orderBy: [desc(healthLogs.logDate)],
    limit: query.limit ?? DEFAULT_LOG_LIMIT,
  });
};

export const updateHealthLogService = async (
  userId: string,
  id: string,
  patch: TUpdateHealthLog
): Promise<{
  log: TSelectHealthLog;
  burnout: BurnoutStatus;
}> => {
  await assertLogOwnership(userId, id);

  const [updated] = await db
    .update(healthLogs)
    .set({
      ...patch,
      updatedAt: new Date(),
    })
    .where(eq(healthLogs.id, id))
    .returning();

  const settings = await getSettings(userId);
  const burnout = await evaluateBurnout(
    userId,
    todayDateString(),
    settings.sleepWarningThresholdHours,
    settings.sleepWarningConsecutiveNights
  );

  return { log: updated, burnout };
};

export const deleteHealthLogService = async (
  userId: string,
  id: string
): Promise<void> => {
  await assertLogOwnership(userId, id);
  await db
    .update(healthLogs)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(healthLogs.id, id));
};

// ============================================================================
// QUICK ACTIONS
// ============================================================================

export const logSleepService = async (
  userId: string,
  input: TLogSleep
): Promise<{
  log: TSelectHealthLog;
  created: boolean;
  burnout: BurnoutStatus;
  notificationCreated: boolean;
}> => {
  return upsertHealthLogService(userId, {
    logDate: input.logDate,
    sleepHours: input.hours,
  });
};

export const incrementWaterService = async (
  userId: string,
  input: TIncrementWater
): Promise<TSelectHealthLog> => {
  const date = input.logDate ?? todayDateString();
  const amount = input.glasses ?? 1;

  const existing = await getHealthLogByDateService(userId, date);
  if (existing) {
    const [updated] = await db
      .update(healthLogs)
      .set({
        waterGlasses: sql`${healthLogs.waterGlasses} + ${amount}`,
        updatedAt: new Date(),
      })
      .where(eq(healthLogs.id, existing.id))
      .returning();
    return updated;
  }

  const { log } = await upsertLogRow(userId, date, {
    waterGlasses: amount,
  });
  return log;
};

export const incrementMealsService = async (
  userId: string,
  input: TIncrementMeals
): Promise<TSelectHealthLog> => {
  const date = input.logDate ?? todayDateString();
  const amount = input.meals ?? 1;

  const existing = await getHealthLogByDateService(userId, date);
  if (existing) {
    const [updated] = await db
      .update(healthLogs)
      .set({
        mealsLogged: sql`${healthLogs.mealsLogged} + ${amount}`,
        updatedAt: new Date(),
      })
      .where(eq(healthLogs.id, existing.id))
      .returning();
    return updated;
  }

  const { log } = await upsertLogRow(userId, date, {
    mealsLogged: amount,
  });
  return log;
};

export const logWorkoutService = async (
  userId: string,
  input: TLogWorkout
): Promise<TSelectHealthLog> => {
  const date = input.logDate ?? todayDateString();
  const patch: Partial<{ workedOut: boolean; workoutNote: string | null }> = {
    workedOut: true,
  };
  if (input.note !== undefined) patch.workoutNote = input.note;

  const { log } = await upsertLogRow(userId, date, patch);
  return log;
};

// ============================================================================
// STREAKS
// ============================================================================

export type StreakInfo = {
  current: number;
  best: number;
  lastActiveDate: string | null;
};

/**
 * Workout streak: consecutive days with `workedOut = true`.
 *
 * Grace period — if today isn't marked yet but yesterday was, the streak
 * still stands (you can extend it by working out today).
 */
export const getWorkoutStreakService = async (
  userId: string
): Promise<StreakInfo> => {
  const today = todayDateString();
  const start = addDays(today, -STREAK_LOOKBACK_DAYS);

  const logs = await db.query.healthLogs.findMany({
    where: and(
      eq(healthLogs.userId, userId),
      isNull(healthLogs.deletedAt),
      eq(healthLogs.workedOut, true),
      gte(healthLogs.logDate, start),
      lte(healthLogs.logDate, today)
    ),
    orderBy: [desc(healthLogs.logDate)],
  });

  const dates = logs.map((l) => l.logDate);
  const dateSet = new Set(dates);

  const startOffset = dateSet.has(today) ? 0 : 1;

  let current = 0;
  for (let i = startOffset; i < STREAK_LOOKBACK_DAYS; i++) {
    const date = addDays(today, -i);
    if (dateSet.has(date)) {
      current++;
    } else {
      break;
    }
  }

  // Best streak — walk sorted dates forward
  const sortedAsc = [...dates].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const date of sortedAsc) {
    if (prev !== null && addDays(prev, 1) === date) {
      run++;
    } else {
      run = 1;
    }
    if (run > best) best = run;
    prev = date;
  }

  return {
    current,
    best,
    lastActiveDate: dates[0] ?? null,
  };
};

/**
 * Sleep streak: consecutive nights with `sleepHours >= thresholdHours`.
 */
export const getSleepStreakService = async (
  userId: string
): Promise<StreakInfo & { thresholdHours: number }> => {
  const settings = await getSettings(userId);
  const threshold = settings.sleepWarningThresholdHours;

  const today = todayDateString();
  const start = addDays(today, -STREAK_LOOKBACK_DAYS);

  const logs = await db.query.healthLogs.findMany({
    where: and(
      eq(healthLogs.userId, userId),
      isNull(healthLogs.deletedAt),
      gte(healthLogs.logDate, start),
      lte(healthLogs.logDate, today)
    ),
    orderBy: [desc(healthLogs.logDate)],
  });

  const goodSleepDates = logs
    .filter((l) => l.sleepHours !== null && l.sleepHours >= threshold)
    .map((l) => l.logDate);
  const dateSet = new Set(goodSleepDates);

  const startOffset = dateSet.has(today) ? 0 : 1;

  let current = 0;
  for (let i = startOffset; i < STREAK_LOOKBACK_DAYS; i++) {
    const date = addDays(today, -i);
    if (dateSet.has(date)) {
      current++;
    } else {
      break;
    }
  }

  const sortedAsc = [...goodSleepDates].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const date of sortedAsc) {
    if (prev !== null && addDays(prev, 1) === date) {
      run++;
    } else {
      run = 1;
    }
    if (run > best) best = run;
    prev = date;
  }

  return {
    current,
    best,
    lastActiveDate: goodSleepDates[0] ?? null,
    thresholdHours: threshold,
  };
};

// ============================================================================
// BURNOUT STATUS
// ============================================================================

export const getBurnoutStatusService = async (
  userId: string
): Promise<BurnoutStatus> => {
  const settings = await getSettings(userId);
  return evaluateBurnout(
    userId,
    todayDateString(),
    settings.sleepWarningThresholdHours,
    settings.sleepWarningConsecutiveNights
  );
};

// ============================================================================
// REMINDERS
// ============================================================================

export const getRemindersService = async (
  userId: string
): Promise<{
  hydrationReminderTimes: string[];
  mealReminderTimes: string[];
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  sleepWarningThresholdHours: number;
  sleepWarningConsecutiveNights: number;
}> => {
  const settings = await getSettings(userId);
  return {
    hydrationReminderTimes: settings.hydrationReminderTimes,
    mealReminderTimes: settings.mealReminderTimes,
    quietHoursStart: settings.quietHoursStart,
    quietHoursEnd: settings.quietHoursEnd,
    sleepWarningThresholdHours: settings.sleepWarningThresholdHours,
    sleepWarningConsecutiveNights: settings.sleepWarningConsecutiveNights,
  };
};

export const updateRemindersService = async (
  userId: string,
  input: TUpdateReminders
): Promise<ReturnType<typeof getRemindersService> extends Promise<infer R> ? R : never> => {
  const settings = await getSettings(userId);

  const next: Partial<typeof userSettings.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (input.hydrationReminderTimes !== undefined) {
    // Sort ascending — makes the stored array deterministic.
    next.hydrationReminderTimes = [...input.hydrationReminderTimes].sort();
  }
  if (input.mealReminderTimes !== undefined) {
    next.mealReminderTimes = [...input.mealReminderTimes].sort();
  }
  if (input.quietHoursStart !== undefined) {
    next.quietHoursStart = input.quietHoursStart;
  }
  if (input.quietHoursEnd !== undefined) {
    next.quietHoursEnd = input.quietHoursEnd;
  }
  if (input.sleepWarningThresholdHours !== undefined) {
    next.sleepWarningThresholdHours = input.sleepWarningThresholdHours;
  }
  if (input.sleepWarningConsecutiveNights !== undefined) {
    next.sleepWarningConsecutiveNights = input.sleepWarningConsecutiveNights;
  }

  await db
    .update(userSettings)
    .set(next)
    .where(eq(userSettings.userId, settings.userId));

  return getRemindersService(userId);
};

// ============================================================================
// TODAY DASHBOARD
// ============================================================================

export type TodayHealthDashboard = {
  date: string;
  log: TSelectHealthLog | null;
  water: { glasses: number };
  meals: { count: number };
  workout: { done: boolean; note: string | null };
  sleep: {
    hours: number | null;
    thresholdHours: number;
    meetsThreshold: boolean;
  };
  streaks: {
    workout: StreakInfo;
    sleep: StreakInfo & { thresholdHours: number };
  };
  burnout: BurnoutStatus;
  reminders: Awaited<ReturnType<typeof getRemindersService>>;
};

export const getTodayHealthDashboardService = async (
  userId: string,
  date: string
): Promise<TodayHealthDashboard> => {
  const [log, settings] = await Promise.all([
    getHealthLogByDateService(userId, date),
    getSettings(userId),
  ]);

  const [workoutStreak, sleepStreak, burnout, reminders] = await Promise.all([
    getWorkoutStreakService(userId),
    getSleepStreakService(userId),
    getBurnoutStatusService(userId),
    getRemindersService(userId),
  ]);

  const sleepHours = log?.sleepHours ?? null;
  const meetsThreshold =
    sleepHours !== null && sleepHours >= settings.sleepWarningThresholdHours;

  return {
    date,
    log: log ?? null,
    water: { glasses: log?.waterGlasses ?? 0 },
    meals: { count: log?.mealsLogged ?? 0 },
    workout: {
      done: log?.workedOut ?? false,
      note: log?.workoutNote ?? null,
    },
    sleep: {
      hours: sleepHours,
      thresholdHours: settings.sleepWarningThresholdHours,
      meetsThreshold,
    },
    streaks: {
      workout: workoutStreak,
      sleep: sleepStreak,
    },
    burnout,
    reminders,
  };
};