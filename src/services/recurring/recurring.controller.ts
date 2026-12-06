import type { Request, RequestHandler, Response } from "express";

import {
  RecurringServiceError,
  getRecurringSummaryService,
  listPendingAlertsService,
  listUpcomingRenewalsService,
  scanAlertsService,
  skipCycleService,
  toggleAutoRenewService,
} from "./recurring.service";

import {
  scanAlertsSchema,
  skipCycleSchema,
  summaryQuerySchema,
  toggleAutoRenewSchema,
  upcomingQuerySchema,
} from "../../validators/recurring.validator";

// ============================================================================
// HELPERS
// ============================================================================

const getUserId = (req: Request): string => {
  const user = (req as any).user;
  if (!user?.id) {
    throw new RecurringServiceError(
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
  if (error instanceof RecurringServiceError) {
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
// SUMMARY
// ============================================================================

export const getSummary: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = summaryQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const summary = await getRecurringSummaryService(
      userId,
      parsed.data.includeInactive === "true"
    );
    res.status(200).json(summary);
  } catch (error) {
    respondWithError(
      res,
      "RECURRING SUMMARY ERROR",
      error,
      "Burn summary couldn't load. Try again."
    );
  }
};

// ============================================================================
// UPCOMING
// ============================================================================

export const listUpcoming: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = upcomingQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const items = await listUpcomingRenewalsService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "UPCOMING RENEWALS ERROR",
      error,
      "Upcoming renewals couldn't load. Try again."
    );
  }
};

// ============================================================================
// ALERTS
// ============================================================================

export const listPendingAlerts: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const result = await listPendingAlertsService(userId);
    res.status(200).json(result);
  } catch (error) {
    respondWithError(
      res,
      "PENDING ALERTS ERROR",
      error,
      "Pending alerts couldn't load. Try again."
    );
  }
};

export const scanAlerts: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = scanAlertsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const result = await scanAlertsService(userId, parsed.data);

    const message = result.dryRun
      ? `Dry run: ${result.created} alert${result.created === 1 ? "" : "s"} would be created, ${result.skipped} skipped.`
      : result.created === 0
      ? "No new alerts to send."
      : `${result.created} alert${result.created === 1 ? "" : "s"} queued for delivery.`;

    res.status(200).json({ ...result, message });
  } catch (error) {
    respondWithError(
      res,
      "ALERT SCAN ERROR",
      error,
      "Alert scan failed. Try again."
    );
  }
};

// ============================================================================
// SKIP CYCLE
// ============================================================================

export const skipCycle: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;

    const parsed = skipCycleSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const result = await skipCycleService(userId, id, parsed.data);
    res.status(200).json({
      subscription: result.subscription,
      previousRenewalDate: result.previousRenewalDate,
      newRenewalDate: result.newRenewalDate,
      message: result.message,
    });
  } catch (error) {
    respondWithError(
      res,
      "SKIP CYCLE ERROR",
      error,
      "Cycle couldn't be skipped. Try again."
    );
  }
};

// ============================================================================
// TOGGLE AUTO-RENEW
// ============================================================================

export const toggleAutoRenew: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;

    const parsed = toggleAutoRenewSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const sub = await toggleAutoRenewService(userId, id, parsed.data);
    res.status(200).json({
      ...sub,
      message: parsed.data.autoRenew
        ? `"${sub.name}" will auto-renew.`
        : `"${sub.name}" will not auto-renew.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "TOGGLE AUTO-RENEW ERROR",
      error,
      "Auto-renew couldn't be updated. Try again."
    );
  }
};