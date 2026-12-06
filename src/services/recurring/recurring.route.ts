import { Router } from "express";

import { requireAuth } from "../../middleware/bearAuth";

import {
  getSummary,
  listPendingAlerts,
  listUpcoming,
  scanAlerts,
  skipCycle,
  toggleAutoRenew,
} from "./recurring.controller";

export const recurringRouter = Router();

// Every route requires a signed-in user.
recurringRouter.use(requireAuth);

// ==========================================
// BURN SUMMARY (monthly cost watchdog)
// ==========================================
recurringRouter.get("/summary", getSummary);

// ==========================================
// UPCOMING RENEWALS (countdown feed)
// ==========================================
recurringRouter.get("/upcoming", listUpcoming);

// ==========================================
// ALERTS
// ==========================================
recurringRouter.get("/alerts/pending", listPendingAlerts);
recurringRouter.post("/alerts/scan", scanAlerts);

// ==========================================
// ACTIONS
// ==========================================
recurringRouter.post("/:id/skip", skipCycle);
recurringRouter.patch("/:id/auto-renew", toggleAutoRenew);

export default recurringRouter;