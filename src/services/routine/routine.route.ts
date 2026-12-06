import { Router } from "express";



import {
  createOrUpdateCheckIn,
  createTask,
  deleteCheckIn,
  deleteSession,
  deleteTask,
  getSession,
  getTask,
  getTodayCheckIn,
  getTodayDashboard,
  listCheckIns,
  listSessions,
  listTasks,
  rolloverTask,
  setRuleOfThree,
  startSession,
  updateCheckIn,
  updateSession,
  updateTask,
} from "./routine.controller";
import { requireAuth } from "../../middleware/bearAuth";

export const routineRouter = Router();

// ==========================================
// AUTH
// ==========================================
//
// Every route in this module requires a signed-in user. The middleware
// validates the JWT, attaches `req.user`, and rejects anonymous requests
// with 401.
//
// Must appear BEFORE any route definitions — Express runs middleware in
// registration order, so a `use()` placed after routes would never fire.
routineRouter.use(requireAuth);

// ==========================================
// TODAY HOME
// ==========================================
routineRouter.get("/today", getTodayDashboard);

// ==========================================
// ENERGY CHECK-INS (Morning Check-In screen)
// ==========================================
routineRouter.get("/check-ins/today", getTodayCheckIn);
routineRouter.get("/check-ins", listCheckIns);
routineRouter.post("/check-ins", createOrUpdateCheckIn); // upsert
routineRouter.patch("/check-ins/:id", updateCheckIn);
routineRouter.delete("/check-ins/:id", deleteCheckIn);

// ==========================================
// DAILY TASKS
// ==========================================
routineRouter.get("/tasks", listTasks);
routineRouter.get("/tasks/:id", getTask);
routineRouter.post("/tasks", createTask);
routineRouter.patch("/tasks/:id", updateTask);
routineRouter.delete("/tasks/:id", deleteTask);
routineRouter.post("/tasks/:id/rollover", rolloverTask);
routineRouter.post("/tasks/:id/rule-of-three", setRuleOfThree);

// ==========================================
// FOCUS SESSIONS (Focus Timer screen)
// ==========================================
routineRouter.get("/focus", listSessions);
routineRouter.get("/focus/:id", getSession);
routineRouter.post("/focus", startSession);
routineRouter.patch("/focus/:id", updateSession); // complete / annotate
routineRouter.delete("/focus/:id", deleteSession);

export default routineRouter;