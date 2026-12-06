import { Router } from "express";

import { requireAuth } from "../../middleware/bearAuth";

import {
  freezeProject,
  getPicks,
  listCandidates,
  listFreezable,
  listFreezes,
  pickTask,
  unfreezeProject,
  unpickTask,
  updateFreeze,
} from "./priority.controller";

export const priorityRouter = Router();

// Every route requires a signed-in user.
priorityRouter.use(requireAuth);

// ==========================================
// PICK MY 3
// ==========================================
priorityRouter.get("/picks", getPicks);
priorityRouter.get("/picks/candidates", listCandidates);
priorityRouter.post("/picks/:taskId", pickTask);
priorityRouter.delete("/picks/:taskId", unpickTask);

// ==========================================
// PROJECT FREEZE MODE
// ==========================================
priorityRouter.get("/freezes", listFreezes);
priorityRouter.get("/freezes/available", listFreezable);
priorityRouter.post("/freezes/:projectId", freezeProject);
priorityRouter.patch("/freezes/:projectId", updateFreeze);
priorityRouter.delete("/freezes/:projectId", unfreezeProject);

export default priorityRouter;