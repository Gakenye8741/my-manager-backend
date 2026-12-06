import { Router } from "express";

import { requireAuth } from "../../middleware/bearAuth";

import {
  deleteHealthLog,
  getBurnoutStatus,
  getHealthLogByDate,
  getReminders,
  getStreaks,
  getTodayDashboard,
  incrementMeals,
  incrementWater,
  listHealthLogs,
  logSleep,
  logWorkout,
  updateHealthLog,
  updateReminders,
  upsertHealthLog,
} from "./health.controller";

export const healthRouter = Router();

// Every route requires a signed-in user.
healthRouter.use(requireAuth);

// ==========================================
// TODAY DASHBOARD
// ==========================================
healthRouter.get("/today", getTodayDashboard);

// ==========================================
// HEALTH LOGS
// ==========================================
healthRouter.get("/logs", listHealthLogs);
healthRouter.get("/logs/:date", getHealthLogByDate);
healthRouter.post("/logs", upsertHealthLog);        // upsert today (or given date)
healthRouter.patch("/logs/:id", updateHealthLog);   // edit a specific log
healthRouter.delete("/logs/:id", deleteHealthLog);

// ==========================================
// QUICK ACTIONS
// ==========================================
healthRouter.post("/sleep", logSleep);
healthRouter.post("/water", incrementWater);
healthRouter.post("/meals", incrementMeals);
healthRouter.post("/workout", logWorkout);

// ==========================================
// STREAKS & BURNOUT
// ==========================================
healthRouter.get("/streaks", getStreaks);
healthRouter.get("/burnout", getBurnoutStatus);

// ==========================================
// REMINDERS
// ==========================================
healthRouter.get("/reminders", getReminders);
healthRouter.patch("/reminders", updateReminders);

export default healthRouter;