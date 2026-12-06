import type { Request, RequestHandler, Response } from "express";

import {
  RoutineServiceError,
  createDailyTaskService,
  deleteDailyTaskService,
  deleteEnergyCheckInService,
  deleteFocusSessionService,
  getDailyTaskByIdService,
  getEnergyCheckInByDateService,
  getFocusSessionByIdService,
  getTodayDashboardService,
  listDailyTasksService,
  listEnergyCheckInsService,
  listFocusSessionsService,
  rolloverDailyTaskService,
  setRuleOfThreeService,
  startFocusSessionService,
  updateDailyTaskService,
  updateEnergyCheckInService,
  updateFocusSessionService,
  upsertEnergyCheckInService,
} from "./routine.service";

import {
  createDailyTaskSchema,
  createEnergyCheckInSchema,
  createFocusSessionSchema,
  listDailyTasksQuerySchema,
  listEnergyCheckInsQuerySchema,
  listFocusSessionsQuerySchema,
  rolloverTaskSchema,
  setRuleOfThreeSchema,
  todayDashboardQuerySchema,
  updateDailyTaskSchema,
  updateEnergyCheckInSchema,
  updateFocusSessionSchema,
} from "../../validators/routine.validator";

// ============================================================================
// HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

/**
 * Extracts the authenticated user id from the request.
 * Assumes an upstream middleware (JWT / Clerk) populates `req.user`.
 */
const getUserId = (req: Request): string => {
  const user = (req as any).user;
  if (!user?.id) {
    throw new RoutineServiceError(
      "Sign in to GNH Command to use this feature.",
      "INVALID_INPUT",
      401
    );
  }
  return user.id as string;
};

/**
 * Reads a path parameter and normalises it to a plain string.
 *
 * Express types params as `string | string[]` (arrays are possible via
 * wildcard routes). All `:id` params in this router are single segments, so
 * we take the first element if an array ever arrives — and return null (after
 * sending a 400) if the value is missing or the wrong type.
 */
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

  if (error instanceof RoutineServiceError) {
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

    const parsed = todayDashboardQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const date = parsed.data.date ?? todayDateString();
    const shift = parsed.data.shift;

    const dashboard = await getTodayDashboardService(userId, date, shift);
    res.status(200).json(dashboard);
  } catch (error) {
    respondWithError(
      res,
      "TODAY DASHBOARD ERROR",
      error,
      "Today's dashboard couldn't load. Try again."
    );
  }
};

// ============================================================================
// ENERGY CHECK-INS
// ============================================================================

export const createOrUpdateCheckIn: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = createEnergyCheckInSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const { checkIn, created } = await upsertEnergyCheckInService(
      userId,
      parsed.data
    );

    res.status(created ? 201 : 200).json({
      ...checkIn,
      message: created
        ? "Morning check-in saved."
        : "Check-in updated.",
    });
  } catch (error) {
    respondWithError(
      res,
      "CHECK-IN UPSERT ERROR",
      error,
      "Your check-in couldn't be saved. Try again."
    );
  }
};

export const getTodayCheckIn: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const date = todayDateString();
    const checkIn = await getEnergyCheckInByDateService(userId, date);

    if (!checkIn) {
      res.status(404).json({
        error: "No morning check-in logged for today yet.",
        code: "CHECK_IN_NOT_FOUND",
      });
      return;
    }

    res.status(200).json(checkIn);
  } catch (error) {
    respondWithError(
      res,
      "CHECK-IN TODAY ERROR",
      error,
      "Today's check-in couldn't load. Try again."
    );
  }
};

export const listCheckIns: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = listEnergyCheckInsQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const items = await listEnergyCheckInsService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "CHECK-IN LIST ERROR",
      error,
      "Check-in history couldn't load. Try again."
    );
  }
};

export const updateCheckIn: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const parsed = updateEnergyCheckInSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const updated = await updateEnergyCheckInService(userId, id, parsed.data);
    res.status(200).json({
      ...updated,
      message: "Check-in updated.",
    });
  } catch (error) {
    respondWithError(
      res,
      "CHECK-IN UPDATE ERROR",
      error,
      "Check-in couldn't be updated. Try again."
    );
  }
};

export const deleteCheckIn: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    await deleteEnergyCheckInService(userId, id);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "CHECK-IN DELETE ERROR",
      error,
      "Check-in couldn't be removed. Try again."
    );
  }
};

// ============================================================================
// DAILY TASKS
// ============================================================================

export const createTask: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = createDailyTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const created = await createDailyTaskService(userId, parsed.data);
    res.status(201).json({
      ...created,
      message: "Task added to today's slate.",
    });
  } catch (error) {
    respondWithError(
      res,
      "TASK CREATE ERROR",
      error,
      "Task couldn't be added to today's slate. Try again."
    );
  }
};

export const listTasks: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = listDailyTasksQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const items = await listDailyTasksService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "TASK LIST ERROR",
      error,
      "Tasks couldn't load. Try again."
    );
  }
};

export const getTask: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const task = await getDailyTaskByIdService(userId, id);
    res.status(200).json(task);
  } catch (error) {
    respondWithError(
      res,
      "TASK GET ERROR",
      error,
      "Task couldn't load. Try again."
    );
  }
};

export const updateTask: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const parsed = updateDailyTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const updated = await updateDailyTaskService(userId, id, parsed.data);
    res.status(200).json({
      ...updated,
      message: "Task updated.",
    });
  } catch (error) {
    respondWithError(
      res,
      "TASK UPDATE ERROR",
      error,
      "Task couldn't be updated. Try again."
    );
  }
};

export const deleteTask: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    await deleteDailyTaskService(userId, id);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "TASK DELETE ERROR",
      error,
      "Task couldn't be deleted. Try again."
    );
  }
};

export const rolloverTask: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const parsed = rolloverTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const result = await rolloverDailyTaskService(userId, id, parsed.data);
    res.status(200).json({
      ...result,
      message: "Task rolled over. It'll appear on the target date.",
    });
  } catch (error) {
    respondWithError(
      res,
      "TASK ROLLOVER ERROR",
      error,
      "Task couldn't roll over to the next day. Try again."
    );
  }
};

export const setRuleOfThree: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const parsed = setRuleOfThreeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const updated = await setRuleOfThreeService(userId, id, parsed.data);
    res.status(200).json({
      ...updated,
      message:
        parsed.data.order === null
          ? "Rule of Three slot cleared."
          : `Rule of Three slot ${parsed.data.order} assigned.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "RULE OF THREE ERROR",
      error,
      "Rule of Three slot couldn't be assigned. Try again."
    );
  }
};

// ============================================================================
// FOCUS SESSIONS
// ============================================================================

export const startSession: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = createFocusSessionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const created = await startFocusSessionService(userId, parsed.data);
    res.status(201).json({
      ...created,
      message: "Focus session started. Protect the block.",
    });
  } catch (error) {
    respondWithError(
      res,
      "FOCUS START ERROR",
      error,
      "Focus session couldn't start. Try again."
    );
  }
};

export const listSessions: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = listFocusSessionsQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const items = await listFocusSessionsService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "FOCUS LIST ERROR",
      error,
      "Focus history couldn't load. Try again."
    );
  }
};

export const getSession: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const session = await getFocusSessionByIdService(userId, id);
    res.status(200).json(session);
  } catch (error) {
    respondWithError(
      res,
      "FOCUS GET ERROR",
      error,
      "Focus session couldn't load. Try again."
    );
  }
};

export const updateSession: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const parsed = updateFocusSessionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const updated = await updateFocusSessionService(userId, id, parsed.data);
    res.status(200).json({
      ...updated,
      message: parsed.data.endedAt
        ? "Focus session complete. Nice work."
        : "Focus session saved.",
    });
  } catch (error) {
    respondWithError(
      res,
      "FOCUS UPDATE ERROR",
      error,
      "Focus session couldn't be updated. Try again."
    );
  }
};

export const deleteSession: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    await deleteFocusSessionService(userId, id);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "FOCUS DELETE ERROR",
      error,
      "Focus session couldn't be deleted. Try again."
    );
  }
};