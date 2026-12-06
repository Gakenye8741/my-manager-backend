import type { Request, RequestHandler, Response } from "express";

import {
  PriorityServiceError,
  freezeProjectService,
  getPicksForDateService,
  listActiveFreezesService,
  listCandidatesService,
  listFreezableProjectsService,
  pickTaskService,
  unfreezeProjectService,
  unpickTaskService,
  updateFreezeService,
} from "./priority.service";

import {
  candidatesQuerySchema,
  freezeProjectSchema,
  listFreezesQuerySchema,
  pickTaskSchema,
  picksQuerySchema,
  updateFreezeSchema,
} from "../../validators/priority.validator";

// ============================================================================
// HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

const getUserId = (req: Request): string => {
  const user = (req as any).user;
  if (!user?.id) {
    throw new PriorityServiceError(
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

  if (error instanceof PriorityServiceError) {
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
// PROJECT FREEZE
// ============================================================================

export const listFreezes: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = listFreezesQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const items = await listActiveFreezesService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "FREEZE LIST ERROR",
      error,
      "Frozen projects couldn't load. Try again."
    );
  }
};

export const listFreezable: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const items = await listFreezableProjectsService(userId);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "FREEZABLE LIST ERROR",
      error,
      "Freezable projects couldn't load. Try again."
    );
  }
};

export const freezeProject: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const projectId = requirePathParam(req, res, "projectId");
    if (!projectId) return;

    const parsed = freezeProjectSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const project = await freezeProjectService(userId, projectId, parsed.data);
    res.status(201).json({
      ...project,
      message: `"${project.name}" frozen${
        project.daysRemaining != null
          ? ` for ${project.daysRemaining} days`
          : ""
      }.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "FREEZE ERROR",
      error,
      "Project couldn't be frozen. Try again."
    );
  }
};

export const updateFreeze: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const projectId = requirePathParam(req, res, "projectId");
    if (!projectId) return;

    const parsed = updateFreezeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const project = await updateFreezeService(userId, projectId, parsed.data);
    res.status(200).json({
      ...project,
      message: `"${project.name}" freeze updated${
        project.daysRemaining != null
          ? ` (${project.daysRemaining} days remaining)`
          : ""
      }.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "FREEZE UPDATE ERROR",
      error,
      "Freeze couldn't be updated. Try again."
    );
  }
};

export const unfreezeProject: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const projectId = requirePathParam(req, res, "projectId");
    if (!projectId) return;

    const project = await unfreezeProjectService(userId, projectId);
    res.status(200).json({
      ...project,
      message: `"${project.name}" unfrozen. It's active again.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "UNFREEZE ERROR",
      error,
      "Project couldn't be unfrozen. Try again."
    );
  }
};

// ============================================================================
// PICKS
// ============================================================================

export const getPicks: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = picksQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const date = parsed.data.date ?? todayDateString();
    const reveal = parsed.data.reveal === "true";

    const result = await getPicksForDateService(userId, date, reveal);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(
      res,
      "PICKS GET ERROR",
      error,
      "Pick view couldn't load. Try again."
    );
  }
};

export const listCandidates: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = candidatesQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const date = parsed.data.date ?? todayDateString();
    const items = await listCandidatesService(
      userId,
      date,
      parsed.data.shift,
      parsed.data.includeFrozen === "true"
    );
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "CANDIDATES ERROR",
      error,
      "Candidate tasks couldn't load. Try again."
    );
  }
};

export const pickTask: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const taskId = requirePathParam(req, res, "taskId");
    if (!taskId) return;

    const parsed = pickTaskSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const task = await pickTaskService(userId, taskId, parsed.data);
    res.status(200).json({
      ...task,
      message: `"${task.title}" is now pick #${task.ruleOfThreeOrder}.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "PICK ERROR",
      error,
      "Task couldn't be picked. Try again."
    );
  }
};

export const unpickTask: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const taskId = requirePathParam(req, res, "taskId");
    if (!taskId) return;

    const task = await unpickTaskService(userId, taskId);
    res.status(200).json({
      ...task,
      message: `"${task.title}" removed from your picks.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "UNPICK ERROR",
      error,
      "Task couldn't be unpicked. Try again."
    );
  }
};