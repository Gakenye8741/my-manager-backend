import type { Request, RequestHandler, Response } from "express";

import {
  CommunicationServiceError,
  completeFollowUpService,
  createLogService,
  deleteLogService,
  getClientDetailService,
  getFollowUpsService,
  getLogByIdService,
  listClientsWithStatsService,
  listLogsService,
  updateLogService,
} from "./communication.service";

import {
  clientListQuerySchema,
  completeFollowUpSchema,
  createLogSchema,
  followUpsQuerySchema,
  listLogsQuerySchema,
  updateLogSchema,
} from "../../validators/communication.validator";

// ============================================================================
// HELPERS
// ============================================================================

const getUserId = (req: Request): string => {
  const user = (req as any).user;
  if (!user?.id) {
    throw new CommunicationServiceError(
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
  if (error instanceof CommunicationServiceError) {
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
// LOGS — CRUD
// ============================================================================

export const createLog: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = createLogSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const log = await createLogService(userId, parsed.data);
    res.status(201).json({
      ...log,
      message: "Conversation logged.",
    });
  } catch (error) {
    respondWithError(
      res,
      "LOG CREATE ERROR",
      error,
      "Log entry couldn't be saved. Try again."
    );
  }
};

export const listLogs: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = listLogsQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const items = await listLogsService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "LOG LIST ERROR",
      error,
      "Communication log couldn't load. Try again."
    );
  }
};

export const getLog: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const log = await getLogByIdService(userId, id);
    res.status(200).json(log);
  } catch (error) {
    respondWithError(
      res,
      "LOG GET ERROR",
      error,
      "Log entry couldn't load. Try again."
    );
  }
};

export const updateLog: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const parsed = updateLogSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const log = await updateLogService(userId, id, parsed.data);
    res.status(200).json({ ...log, message: "Log entry updated." });
  } catch (error) {
    respondWithError(
      res,
      "LOG UPDATE ERROR",
      error,
      "Log entry couldn't be updated. Try again."
    );
  }
};

export const deleteLog: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    await deleteLogService(userId, id);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "LOG DELETE ERROR",
      error,
      "Log entry couldn't be deleted. Try again."
    );
  }
};

// ============================================================================
// FOLLOW-UPS
// ============================================================================

export const completeFollowUp: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const parsed = completeFollowUpSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const log = await completeFollowUpService(userId, id, parsed.data);
    res.status(200).json({
      ...log,
      message: "Follow-up marked as done.",
    });
  } catch (error) {
    respondWithError(
      res,
      "FOLLOW-UP COMPLETE ERROR",
      error,
      "Follow-up couldn't be completed. Try again."
    );
  }
};

export const getFollowUps: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = followUpsQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const feed = await getFollowUpsService(userId, parsed.data);
    res.status(200).json(feed);
  } catch (error) {
    respondWithError(
      res,
      "FOLLOW-UPS FEED ERROR",
      error,
      "Follow-up feed couldn't load. Try again."
    );
  }
};

// ============================================================================
// CLIENTS (enriched with communication stats)
// ============================================================================

export const listClients: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = clientListQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const items = await listClientsWithStatsService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "CLIENT LIST ERROR",
      error,
      "Client list couldn't load. Try again."
    );
  }
};

export const getClientDetail: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "clientId");
    if (!id) return;

    const detail = await getClientDetailService(userId, id);
    res.status(200).json(detail);
  } catch (error) {
    respondWithError(
      res,
      "CLIENT DETAIL ERROR",
      error,
      "Client detail couldn't load. Try again."
    );
  }
};