import type { Request, RequestHandler, Response } from "express";

import {
  HealthServiceError,
  deleteHealthLogService,
  getBurnoutStatusService,
  getHealthLogByDateService,
  getRemindersService,
  getSleepStreakService,
  getTodayHealthDashboardService,
  getWorkoutStreakService,
  incrementMealsService,
  incrementWaterService,
  listHealthLogsService,
  logSleepService,
  logWorkoutService,
  updateHealthLogService,
  updateRemindersService,
  upsertHealthLogService,
} from "./health.service";

import {
  incrementMealsSchema,
  incrementWaterSchema,
  listHealthLogsQuerySchema,
  logSleepSchema,
  logWorkoutSchema,
  updateHealthLogSchema,
  updateRemindersSchema,
  upsertHealthLogSchema,
} from "../../validators/health.validator";

// ============================================================================
// HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

const getUserId = (req: Request): string => {
  const user = (req as any).user;
  if (!user?.id) {
    throw new HealthServiceError(
      "Sign in to GNH Command to use this feature.",
      "INVALID_INPUT",
      401
    );
  }
  return user.id as string;
};

const requirePathParam = (
  req: Request,
  res: Response,
  name = "id"
): string | null => {
  const raw = req.params[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string" || !value) {
    res.status(400).json({
      error: `That ${name} doesn't look right. Check the URL and try again.`,
      code: "INVALID_INPUT",
    });
    return null;
  }
  return value;
};

const respondWithError = (
  res: Response,
  tag: string,
  error: unknown,
  fallback: string
): void => {
  console.error(`[${tag}]`, error);

  if (error instanceof HealthServiceError) {
    res.status(error.status).json({
      error: error.message,
      code: error.code,
    });
    return;
  }

  const message = error instanceof Error ? error.message : fallback;
  res.status(500).json({ error: message || fallback });
};

// ============================================================================
// DASHBOARD
// ============================================================================

export const getTodayDashboard: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const date = req.query.date
      ? String(req.query.date)
      : todayDateString();

    const dashboard = await getTodayHealthDashboardService(userId, date);
    res.status(200).json(dashboard);
  } catch (error) {
    respondWithError(
      res,
      "HEALTH DASHBOARD ERROR",
      error,
      "Today's health data couldn't load. Try again."
    );
  }
};

// ============================================================================
// HEALTH LOGS
// ============================================================================

export const upsertHealthLog: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = upsertHealthLogSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const result = await upsertHealthLogService(userId, parsed.data);

    const parts: string[] = [];
    if (result.created) parts.push("Log started for today.");
    else parts.push("Log updated.");
    if (result.burnout.isWarned) {
      parts.push(
        `You've had ${result.burnout.consecutiveLowNights} nights ` +
          `under ${result.burnout.thresholdHours}h — take tonight easy.`
      );
    }

    res.status(result.created ? 201 : 200).json({
      ...result.log,
      burnout: result.burnout,
      message: parts.join(" "),
    });
  } catch (error) {
    respondWithError(
      res,
      "HEALTH LOG UPSERT ERROR",
      error,
      "Health log couldn't be saved. Try again."
    );
  }
};

export const listHealthLogs: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = listHealthLogsQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const items = await listHealthLogsService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "HEALTH LOG LIST ERROR",
      error,
      "Health history couldn't load. Try again."
    );
  }
};

export const getHealthLogByDate: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const date = requirePathParam(req, res, "date");
    if (!date) return;

    const log = await getHealthLogByDateService(userId, date);
    if (!log) {
      res.status(404).json({
        error: "No health log for that date.",
        code: "HEALTH_LOG_NOT_FOUND",
      });
      return;
    }
    res.status(200).json(log);
  } catch (error) {
    respondWithError(
      res,
      "HEALTH LOG GET ERROR",
      error,
      "Health log couldn't load. Try again."
    );
  }
};

export const updateHealthLog: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const parsed = updateHealthLogSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const result = await updateHealthLogService(userId, id, parsed.data);

    res.status(200).json({
      ...result.log,
      burnout: result.burnout,
      message: "Health log updated.",
    });
  } catch (error) {
    respondWithError(
      res,
      "HEALTH LOG UPDATE ERROR",
      error,
      "Health log couldn't be updated. Try again."
    );
  }
};

export const deleteHealthLog: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    await deleteHealthLogService(userId, id);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "HEALTH LOG DELETE ERROR",
      error,
      "Health log couldn't be deleted. Try again."
    );
  }
};

// ============================================================================
// QUICK ACTIONS
// ============================================================================

export const logSleep: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = logSleepSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const result = await logSleepService(userId, parsed.data);

    const parts: string[] = [
      `Logged ${parsed.data.hours}h of sleep.`,
    ];
    if (result.burnout.isWarned) {
      parts.push(
        `Second night running under ${result.burnout.thresholdHours}h — take it easy tonight.`
      );
    }

    res.status(result.created ? 201 : 200).json({
      ...result.log,
      burnout: result.burnout,
      message: parts.join(" "),
    });
  } catch (error) {
    respondWithError(
      res,
      "SLEEP LOG ERROR",
      error,
      "Sleep couldn't be logged. Try again."
    );
  }
};

export const incrementWater: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = incrementWaterSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const log = await incrementWaterService(userId, parsed.data);
    res.status(200).json({
      ...log,
      message: `Water logged (${log.waterGlasses} today).`,
    });
  } catch (error) {
    respondWithError(
      res,
      "WATER ERROR",
      error,
      "Water couldn't be logged. Try again."
    );
  }
};

export const incrementMeals: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = incrementMealsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const log = await incrementMealsService(userId, parsed.data);
    res.status(200).json({
      ...log,
      message: `Meal logged (${log.mealsLogged} today).`,
    });
  } catch (error) {
    respondWithError(
      res,
      "MEALS ERROR",
      error,
      "Meal couldn't be logged. Try again."
    );
  }
};

export const logWorkout: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = logWorkoutSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const log = await logWorkoutService(userId, parsed.data);
    const streak = await getWorkoutStreakService(userId);

    res.status(200).json({
      ...log,
      streak,
      message:
        streak.current > 1
          ? `Workout logged. ${streak.current}-day streak.`
          : "Workout logged. Streak started.",
    });
  } catch (error) {
    respondWithError(
      res,
      "WORKOUT ERROR",
      error,
      "Workout couldn't be logged. Try again."
    );
  }
};

// ============================================================================
// STREAKS & BURNOUT
// ============================================================================

export const getStreaks: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const [workout, sleep] = await Promise.all([
      getWorkoutStreakService(userId),
      getSleepStreakService(userId),
    ]);
    res.status(200).json({ workout, sleep });
  } catch (error) {
    respondWithError(
      res,
      "STREAK ERROR",
      error,
      "Streaks couldn't load. Try again."
    );
  }
};

export const getBurnoutStatus: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const status = await getBurnoutStatusService(userId);
    res.status(200).json(status);
  } catch (error) {
    respondWithError(
      res,
      "BURNOUT ERROR",
      error,
      "Burnout status couldn't load. Try again."
    );
  }
};

// ============================================================================
// REMINDERS
// ============================================================================

export const getReminders: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const reminders = await getRemindersService(userId);
    res.status(200).json(reminders);
  } catch (error) {
    respondWithError(
      res,
      "REMINDERS GET ERROR",
      error,
      "Reminders couldn't load. Try again."
    );
  }
};

export const updateReminders: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = updateRemindersSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const reminders = await updateRemindersService(userId, parsed.data);
    res.status(200).json({
      ...reminders,
      message: "Reminders updated.",
    });
  } catch (error) {
    respondWithError(
      res,
      "REMINDERS UPDATE ERROR",
      error,
      "Reminders couldn't be updated. Try again."
    );
  }
};