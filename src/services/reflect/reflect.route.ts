import { Router } from "express";

import { requireAuth } from "../../middleware/bearAuth";

import {
  generateWeeklyReview,
  listWeeklyReviews,
  getWeeklyReview,
  updateWeeklyReview,
  deleteWeeklyReview,
  createMilestone,
  listMilestones,
  getMilestone,
  updateMilestone,
  deleteMilestone,
  generateCloseout,
  listCloseouts,
  getCloseout,
  updateCloseout,
  deleteCloseout,
  createRule,
  listRules,
  getRule,
  updateRule,
  reorderRules,
  deleteRule,
  createGoal,
  listGoals,
  getGoal,
  updateGoal,
  deleteGoal,
} from "./reflect.controller";

export const reflectRouter = Router();

// Every reflect endpoint requires an authenticated session.
reflectRouter.use(requireAuth);

// ==========================================
// 07 — WEEKLY REVIEWS
// ==========================================

// Generate a weekly review for the current (or a specific) week.
// Idempotent: re-generating the same week returns the saved review.
reflectRouter.post("/weekly-reviews/generate", generateWeeklyReview);

// List all weekly reviews for the current user.
reflectRouter.get("/weekly-reviews", listWeeklyReviews);

// Load a single weekly review.
reflectRouter.get("/weekly-reviews/:id", getWeeklyReview);

// Save or clear the reflection note on a weekly review.
reflectRouter.patch("/weekly-reviews/:id", updateWeeklyReview);

// Remove a weekly review.
reflectRouter.delete("/weekly-reviews/:id", deleteWeeklyReview);

// ==========================================
// 08 — MILESTONES & WINS
// ==========================================

// Add a milestone to the wall (optionally with a photo).
reflectRouter.post("/milestones", createMilestone);

// List every milestone, newest first.
reflectRouter.get("/milestones", listMilestones);

// Load a single milestone.
reflectRouter.get("/milestones/:id", getMilestone);

// Update a milestone, or attach / replace / remove its photo.
reflectRouter.patch("/milestones/:id", updateMilestone);

// Remove a milestone (the photo detaches but stays in the media library).
reflectRouter.delete("/milestones/:id", deleteMilestone);

// ==========================================
// 18 — MONTHLY CLOSEOUTS
// ==========================================

// Generate a monthly closeout (idempotent per month).
reflectRouter.post("/closeouts/generate", generateCloseout);

// List every closeout, newest first.
reflectRouter.get("/closeouts", listCloseouts);

// Load a single closeout.
reflectRouter.get("/closeouts/:id", getCloseout);

// Save lessons learned, next month's theme, or the bill target list.
reflectRouter.patch("/closeouts/:id", updateCloseout);

// Remove a closeout.
reflectRouter.delete("/closeouts/:id", deleteCloseout);

// ==========================================
// 14 — PLAYBOOK · RULES
// ==========================================

// Add a rule to the playbook.
reflectRouter.post("/playbook/rules", createRule);

// List rules, optionally filtered by category.
reflectRouter.get("/playbook/rules", listRules);

// Load a single rule.
reflectRouter.get("/playbook/rules/:id", getRule);

// Update a rule (rename, re-categorise, pin / unpin).
reflectRouter.patch("/playbook/rules/:id", updateRule);

// Batch reorder rules using an array of IDs in the new display order.
reflectRouter.post("/playbook/rules/reorder", reorderRules);

// Remove a rule.
reflectRouter.delete("/playbook/rules/:id", deleteRule);

// ==========================================
// 14 — PLAYBOOK · GOALS
// ==========================================

// Add a 1-year or 5-year goal.
reflectRouter.post("/playbook/goals", createGoal);

// List goals, optionally filtered by horizon.
reflectRouter.get("/playbook/goals", listGoals);

// Load a single goal.
reflectRouter.get("/playbook/goals/:id", getGoal);

// Update a goal (rename, change horizon, mark done / reopen).
reflectRouter.patch("/playbook/goals/:id", updateGoal);

// Remove a goal.
reflectRouter.delete("/playbook/goals/:id", deleteGoal);

export default reflectRouter;