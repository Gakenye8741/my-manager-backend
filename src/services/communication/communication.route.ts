import { Router } from "express";

import { requireAuth } from "../../middleware/bearAuth";

import {
  completeFollowUp,
  createLog,
  deleteLog,
  getClientDetail,
  getFollowUps,
  getLog,
  listClients,
  listLogs,
  updateLog,
} from "./communication.controller";

export const communicationRouter = Router();

// Every route requires a signed-in user.
communicationRouter.use(requireAuth);

// ==========================================
// CLIENT LIST (enriched)
// ==========================================
communicationRouter.get("/clients", listClients);
communicationRouter.get("/clients/:clientId", getClientDetail);

// ==========================================
// FOLLOW-UP REMINDERS
// ==========================================
communicationRouter.get("/followups", getFollowUps);
communicationRouter.post("/logs/:id/complete-followup", completeFollowUp);

// ==========================================
// COMMUNICATION LOGS
// ==========================================
communicationRouter.get("/logs", listLogs);
communicationRouter.get("/logs/:id", getLog);
communicationRouter.post("/logs", createLog);
communicationRouter.patch("/logs/:id", updateLog);
communicationRouter.delete("/logs/:id", deleteLog);

export default communicationRouter;