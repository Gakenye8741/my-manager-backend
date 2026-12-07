import type { RequestHandler, Request, Response } from "express";

import {
  ReflectServiceError,
  generateWeeklyReviewService,
  listWeeklyReviewsService,
  getWeeklyReviewService,
  updateWeeklyReviewService,
  deleteWeeklyReviewService,
  createMilestoneService,
  listMilestonesService,
  getMilestoneService,
  updateMilestoneService,
  deleteMilestoneService,
  generateCloseoutService,
  listCloseoutsService,
  getCloseoutService,
  updateCloseoutService,
  deleteCloseoutService,
  createRuleService,
  listRulesService,
  getRuleService,
  updateRuleService,
  reorderRulesService,
  deleteRuleService,
  createGoalService,
  listGoalsService,
  getGoalService,
  updateGoalService,
  deleteGoalService,
} from "./reflect.service";

import {
  generateWeeklyReviewValidator,
  updateWeeklyReviewValidator,
  weeklyReviewIdValidator,
  createMilestoneValidator,
  updateMilestoneValidator,
  milestoneIdValidator,
  generateCloseoutValidator,
  updateCloseoutValidator,
  closeoutIdValidator,
  createRuleValidator,
  updateRuleValidator,
  reorderRulesValidator,
  listRulesQueryValidator,
  ruleIdValidator,
  createGoalValidator,
  updateGoalValidator,
  listGoalsQueryValidator,
  goalIdValidator,
} from "../../validators/reflect.validator";

// ============================================================================
// ALL CUSTOM MESSAGES — edit any string here and it flows through.
// ============================================================================
const MESSAGES = {
  // Weekly Reviews
  weeklyCreated: (weekStart: string, weekEnd: string) =>
    `Weekly review for ${weekStart} → ${weekEnd} generated. Your numbers are ready to reflect on.`,
  weeklyAlreadyExists: (weekStart: string) =>
    `A weekly review for the week of ${weekStart} already exists — returning the saved copy.`,
  weeklyListed: (n: number) =>
    n === 0
      ? "No weekly reviews yet. Generate one to get started."
      : `Retrieved ${n} weekly review${n === 1 ? "" : "s"}.`,
  weeklyLoaded: (weekStart: string) =>
    `Loaded weekly review for the week of ${weekStart}.`,
  weeklyReflectionSaved: (weekStart: string) =>
    `Reflection saved. Your weekly review for ${weekStart} is now complete.`,
  weeklyReflectionCleared: (weekStart: string) =>
    `Reflection cleared for the week of ${weekStart}. You can write a fresh one anytime.`,
  weeklyDeleted: (weekStart: string) =>
    `Weekly review for the week of ${weekStart} removed. The weekly ritual can be regenerated anytime.`,

  // Milestones
  milestoneCreated: (title: string) =>
    `Milestone "${title}" added to your wall. Celebrate it.`,
  milestoneListed: (n: number) =>
    n === 0
      ? "Your milestone wall is empty. Add your first win to start the timeline."
      : `Retrieved ${n} milestone${n === 1 ? "" : "s"} from your wall.`,
  milestoneLoaded: (title: string) => `Loaded milestone "${title}".`,
  milestoneUpdated: (title: string) => `Milestone "${title}" updated.`,
  milestonePhotoAdded: (title: string) =>
    `Photo for milestone "${title}" saved to the media library.`,
  milestonePhotoUpdated: (title: string) =>
    `Photo for milestone "${title}" updated.`,
  milestonePhotoRemoved: (title: string) =>
    `Photo for milestone "${title}" removed. The milestone itself stays on your wall.`,
  milestoneDeleted: (title: string) =>
    `Milestone "${title}" removed from your wall.`,

  // Monthly Closeouts
  closeoutCreated: (monthLabel: string) =>
    `Monthly closeout for ${monthLabel} generated. Time to set next month's theme.`,
  closeoutAlreadyExists: (monthLabel: string) =>
    `A closeout for ${monthLabel} already exists — returning the saved copy.`,
  closeoutListed: (n: number) =>
    n === 0
      ? "No monthly closeouts yet. Generate one at the end of a month to reset for the next."
      : `Retrieved ${n} monthly closeout${n === 1 ? "" : "s"}.`,
  closeoutLoaded: (monthLabel: string) => `Loaded closeout for ${monthLabel}.`,
  closeoutUpdated: (monthLabel: string) =>
    `Closeout for ${monthLabel} updated. Reset ritual saved.`,
  closeoutThemeSaved: (theme: string) =>
    `Next month's theme set to "${theme}". Ship slow, ship solid.`,
  closeoutLessonsSaved: () =>
    "Lessons learned saved. Every month should compound.",
  closeoutBillTargetsSaved: (n: number) =>
    `${n} bill target${n === 1 ? "" : "s"} saved. Your monthly burn is now projected.`,
  closeoutDeleted: (monthLabel: string) =>
    `Closeout for ${monthLabel} removed.`,

  // Playbook Rules
  ruleCreated: (title: string, category: string) =>
    `Rule "${title}" added to your ${category.replace(/_/g, " ")} playbook.`,
  ruleListed: (n: number, category?: string) =>
    n === 0
      ? category
        ? `No rules under "${category.replace(/_/g, " ")}" yet.`
        : "Your playbook is empty. Add your first rule to set the standard."
      : `Retrieved ${n} playbook rule${n === 1 ? "" : "s"}${
          category ? ` under "${category.replace(/_/g, " ")}"` : ""
        }.`,
  ruleLoaded: (title: string) => `Loaded rule "${title}".`,
  ruleUpdated: (title: string) => `Rule "${title}" updated.`,
  rulePinned: (title: string) =>
    `"${title}" pinned to the top of your playbook.`,
  ruleUnpinned: (title: string) => `"${title}" unpinned.`,
  ruleReordered: (n: number) =>
    `Reordered ${n} rule${n === 1 ? "" : "s"}.`,
  ruleDeleted: (title: string) =>
    `Rule "${title}" removed from your playbook.`,

  // Playbook Goals
  goalCreated: (title: string, horizon: string) =>
    `${horizon === "one_year" ? "1-year" : "5-year"} goal "${title}" added.`,
  goalListed: (n: number, horizon?: string) =>
    n === 0
      ? horizon
        ? `No ${horizon === "one_year" ? "1-year" : "5-year"} goals yet.`
        : "No goals yet. Set the horizon, then the target."
      : `Retrieved ${n} ${
          horizon ? (horizon === "one_year" ? "1-year" : "5-year") : ""
        } goal${n === 1 ? "" : "s"}.`,
  goalLoaded: (title: string) => `Loaded goal "${title}".`,
  goalUpdated: (title: string) => `Goal "${title}" updated.`,
  goalCompleted: (title: string) =>
    `"${title}" marked as achieved. Big win — add a milestone to remember it.`,
  goalReopened: (title: string) =>
    `"${title}" reopened. Time to finish what you started.`,
  goalDeleted: (title: string) => `Goal "${title}" removed.`,
};

// ============================================================================
// HELPERS
// ============================================================================

const uid = (req: Request): string => (req as any).user.id as string;

const monthLabel = (monthYear: string): string => {
  const parts = monthYear.split("-").map(Number);
  return new Date(Date.UTC(parts[0], parts[1] - 1, 1)).toLocaleDateString(
    "en-GB",
    { month: "long", year: "numeric" }
  );
};

const respondWithError = (
  res: Response,
  tag: string,
  error: unknown,
  fallback: string
): void => {
  console.error(`[${tag}]`, error);

  if (error instanceof ReflectServiceError) {
    res.status(error.status).json({
      error: error.message,
      code: error.code,
    });
    return;
  }

  const message = error instanceof Error ? error.message : fallback;

  res.status(500).json({
    error: message || fallback,
  });
};

// ============================================================================
// 07 — WEEKLY REVIEWS
// ============================================================================

export const generateWeeklyReview: RequestHandler = async (req, res) => {
  try {
    const parsed = generateWeeklyReviewValidator.safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const result = await generateWeeklyReviewService(
      uid(req),
      parsed.data.weekStart
    );

    if (result.alreadyExisted) {
      res.status(200).json({
        message: MESSAGES.weeklyAlreadyExists(result.weekStart),
        data: result.data,
      });
      return;
    }

    res.status(201).json({
      message: MESSAGES.weeklyCreated(result.weekStart, result.weekEnd),
      data: result.data,
    });
  } catch (error) {
    respondWithError(res, "GENERATE WEEKLY ERROR", error, "Failed to generate weekly review");
  }
};

export const listWeeklyReviews: RequestHandler = async (req, res) => {
  try {
    const rows = await listWeeklyReviewsService(uid(req));
    res.status(200).json({
      message: MESSAGES.weeklyListed(rows.length),
      data: rows,
    });
  } catch (error) {
    respondWithError(res, "LIST WEEKLY ERROR", error, "Failed to list weekly reviews");
  }
};

export const getWeeklyReview: RequestHandler = async (req, res) => {
  try {
    const parsed = weeklyReviewIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid review ID" });
      return;
    }

    const row = await getWeeklyReviewService(uid(req), parsed.data.id);
    res.status(200).json({
      message: MESSAGES.weeklyLoaded(row.periodStart),
      data: row,
    });
  } catch (error) {
    respondWithError(res, "GET WEEKLY ERROR", error, "Failed to load weekly review");
  }
};

export const updateWeeklyReview: RequestHandler = async (req, res) => {
  try {
    const idParsed = weeklyReviewIdValidator.safeParse(req.params);
    if (!idParsed.success) {
      res.status(400).json({ error: "Invalid review ID" });
      return;
    }

    const bodyParsed = updateWeeklyReviewValidator.safeParse(req.body ?? {});
    if (!bodyParsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: bodyParsed.error.issues,
      });
      return;
    }

    const result = await updateWeeklyReviewService(
      uid(req),
      idParsed.data.id,
      bodyParsed.data.reflectionNote
    );

    res.status(200).json({
      message: result.hadNote
        ? MESSAGES.weeklyReflectionSaved(result.weekStart)
        : MESSAGES.weeklyReflectionCleared(result.weekStart),
      data: result.data,
    });
  } catch (error) {
    respondWithError(res, "UPDATE WEEKLY ERROR", error, "Failed to update weekly review");
  }
};

export const deleteWeeklyReview: RequestHandler = async (req, res) => {
  try {
    const parsed = weeklyReviewIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid review ID" });
      return;
    }

    const result = await deleteWeeklyReviewService(uid(req), parsed.data.id);
    res.status(200).json({ message: MESSAGES.weeklyDeleted(result.weekStart) });
  } catch (error) {
    respondWithError(res, "DELETE WEEKLY ERROR", error, "Failed to delete weekly review");
  }
};

// ============================================================================
// 08 — MILESTONES
// ============================================================================

export const createMilestone: RequestHandler = async (req, res) => {
  try {
    const parsed = createMilestoneValidator.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const created = await createMilestoneService(uid(req), parsed.data);
    res.status(201).json({
      message: MESSAGES.milestoneCreated(created.title),
      data: created,
    });
  } catch (error) {
    respondWithError(res, "CREATE MILESTONE ERROR", error, "Failed to create milestone");
  }
};

export const listMilestones: RequestHandler = async (req, res) => {
  try {
    const rows = await listMilestonesService(uid(req));
    res.status(200).json({
      message: MESSAGES.milestoneListed(rows.length),
      data: rows,
    });
  } catch (error) {
    respondWithError(res, "LIST MILESTONES ERROR", error, "Failed to list milestones");
  }
};

export const getMilestone: RequestHandler = async (req, res) => {
  try {
    const parsed = milestoneIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid milestone ID" });
      return;
    }

    const row = await getMilestoneService(uid(req), parsed.data.id);
    res.status(200).json({
      message: MESSAGES.milestoneLoaded(row.title),
      data: row,
    });
  } catch (error) {
    respondWithError(res, "GET MILESTONE ERROR", error, "Failed to load milestone");
  }
};

export const updateMilestone: RequestHandler = async (req, res) => {
  try {
    const idParsed = milestoneIdValidator.safeParse(req.params);
    if (!idParsed.success) {
      res.status(400).json({ error: "Invalid milestone ID" });
      return;
    }

    const bodyParsed = updateMilestoneValidator.safeParse(req.body ?? {});
    if (!bodyParsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: bodyParsed.error.issues,
      });
      return;
    }

    const result = await updateMilestoneService(
      uid(req),
      idParsed.data.id,
      bodyParsed.data
    );

    let message = MESSAGES.milestoneUpdated(result.data.title);
    if (result.photoAction === "added")
      message = MESSAGES.milestonePhotoAdded(result.data.title);
    else if (result.photoAction === "updated")
      message = MESSAGES.milestonePhotoUpdated(result.data.title);
    else if (result.photoAction === "removed")
      message = MESSAGES.milestonePhotoRemoved(result.data.title);

    res.status(200).json({ message, data: result.data });
  } catch (error) {
    respondWithError(res, "UPDATE MILESTONE ERROR", error, "Failed to update milestone");
  }
};

export const deleteMilestone: RequestHandler = async (req, res) => {
  try {
    const parsed = milestoneIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid milestone ID" });
      return;
    }

    const result = await deleteMilestoneService(uid(req), parsed.data.id);
    res.status(200).json({ message: MESSAGES.milestoneDeleted(result.title) });
  } catch (error) {
    respondWithError(res, "DELETE MILESTONE ERROR", error, "Failed to delete milestone");
  }
};

// ============================================================================
// 18 — MONTHLY CLOSEOUTS
// ============================================================================

export const generateCloseout: RequestHandler = async (req, res) => {
  try {
    const parsed = generateCloseoutValidator.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const result = await generateCloseoutService(
      uid(req),
      parsed.data.monthYear
    );
    const label = monthLabel(result.monthYear);

    if (result.alreadyExisted) {
      res.status(200).json({
        message: MESSAGES.closeoutAlreadyExists(label),
        data: result.data,
      });
      return;
    }

    res.status(201).json({
      message: MESSAGES.closeoutCreated(label),
      data: result.data,
    });
  } catch (error) {
    respondWithError(res, "GENERATE CLOSEOUT ERROR", error, "Failed to generate closeout");
  }
};

export const listCloseouts: RequestHandler = async (req, res) => {
  try {
    const rows = await listCloseoutsService(uid(req));
    res.status(200).json({
      message: MESSAGES.closeoutListed(rows.length),
      data: rows,
    });
  } catch (error) {
    respondWithError(res, "LIST CLOSEOUTS ERROR", error, "Failed to list closeouts");
  }
};

export const getCloseout: RequestHandler = async (req, res) => {
  try {
    const parsed = closeoutIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid closeout ID" });
      return;
    }

    const row = await getCloseoutService(uid(req), parsed.data.id);
    const label = monthLabel(row.periodStart.slice(0, 7));
    res.status(200).json({
      message: MESSAGES.closeoutLoaded(label),
      data: row,
    });
  } catch (error) {
    respondWithError(res, "GET CLOSEOUT ERROR", error, "Failed to load closeout");
  }
};

export const updateCloseout: RequestHandler = async (req, res) => {
  try {
    const idParsed = closeoutIdValidator.safeParse(req.params);
    if (!idParsed.success) {
      res.status(400).json({ error: "Invalid closeout ID" });
      return;
    }

    const bodyParsed = updateCloseoutValidator.safeParse(req.body ?? {});
    if (!bodyParsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: bodyParsed.error.issues,
      });
      return;
    }

    const result = await updateCloseoutService(
      uid(req),
      idParsed.data.id,
      bodyParsed.data
    );

    const label = monthLabel(result.monthYear);
    const fields = result.changedFields;

    let message = MESSAGES.closeoutUpdated(label);
    if (fields.length === 1) {
      if (fields[0] === "lessonsLearned")
        message = MESSAGES.closeoutLessonsSaved();
      else if (fields[0] === "primaryTheme" && result.data.primaryTheme)
        message = MESSAGES.closeoutThemeSaved(result.data.primaryTheme);
      else if (fields[0] === "billTargets")
        message = MESSAGES.closeoutBillTargetsSaved(result.billTargetsCount);
    }

    res.status(200).json({ message, data: result.data });
  } catch (error) {
    respondWithError(res, "UPDATE CLOSEOUT ERROR", error, "Failed to update closeout");
  }
};

export const deleteCloseout: RequestHandler = async (req, res) => {
  try {
    const parsed = closeoutIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid closeout ID" });
      return;
    }

    const result = await deleteCloseoutService(uid(req), parsed.data.id);
    res
      .status(200)
      .json({ message: MESSAGES.closeoutDeleted(monthLabel(result.monthYear)) });
  } catch (error) {
    respondWithError(res, "DELETE CLOSEOUT ERROR", error, "Failed to delete closeout");
  }
};

// ============================================================================
// 14 — PLAYBOOK RULES
// ============================================================================

export const createRule: RequestHandler = async (req, res) => {
  try {
    const parsed = createRuleValidator.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const created = await createRuleService(uid(req), parsed.data);
    res.status(201).json({
      message: MESSAGES.ruleCreated(created.title, created.category),
      data: created,
    });
  } catch (error) {
    respondWithError(res, "CREATE RULE ERROR", error, "Failed to create rule");
  }
};

export const listRules: RequestHandler = async (req, res) => {
  try {
    const parsed = listRulesQueryValidator.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid query",
        details: parsed.error.issues,
      });
      return;
    }

    const rows = await listRulesService(uid(req), parsed.data.category);
    res.status(200).json({
      message: MESSAGES.ruleListed(rows.length, parsed.data.category),
      data: rows,
    });
  } catch (error) {
    respondWithError(res, "LIST RULES ERROR", error, "Failed to list rules");
  }
};

export const getRule: RequestHandler = async (req, res) => {
  try {
    const parsed = ruleIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid rule ID" });
      return;
    }

    const row = await getRuleService(uid(req), parsed.data.id);
    res.status(200).json({
      message: MESSAGES.ruleLoaded(row.title),
      data: row,
    });
  } catch (error) {
    respondWithError(res, "GET RULE ERROR", error, "Failed to load rule");
  }
};

export const updateRule: RequestHandler = async (req, res) => {
  try {
    const idParsed = ruleIdValidator.safeParse(req.params);
    if (!idParsed.success) {
      res.status(400).json({ error: "Invalid rule ID" });
      return;
    }

    const bodyParsed = updateRuleValidator.safeParse(req.body ?? {});
    if (!bodyParsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: bodyParsed.error.issues,
      });
      return;
    }

    const result = await updateRuleService(
      uid(req),
      idParsed.data.id,
      bodyParsed.data
    );

    let message = MESSAGES.ruleUpdated(result.data.title);
    const fields = Object.keys(bodyParsed.data);
    if (fields.length === 1 && fields[0] === "isPinned") {
      message = result.data.isPinned
        ? MESSAGES.rulePinned(result.data.title)
        : MESSAGES.ruleUnpinned(result.data.title);
    }

    res.status(200).json({ message, data: result.data });
  } catch (error) {
    respondWithError(res, "UPDATE RULE ERROR", error, "Failed to update rule");
  }
};

export const reorderRules: RequestHandler = async (req, res) => {
  try {
    const parsed = reorderRulesValidator.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const result = await reorderRulesService(uid(req), parsed.data.orderedIds);
    res.status(200).json({ message: MESSAGES.ruleReordered(result.count) });
  } catch (error) {
    respondWithError(res, "REORDER RULES ERROR", error, "Failed to reorder rules");
  }
};

export const deleteRule: RequestHandler = async (req, res) => {
  try {
    const parsed = ruleIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid rule ID" });
      return;
    }

    const result = await deleteRuleService(uid(req), parsed.data.id);
    res.status(200).json({ message: MESSAGES.ruleDeleted(result.title) });
  } catch (error) {
    respondWithError(res, "DELETE RULE ERROR", error, "Failed to delete rule");
  }
};

// ============================================================================
// 14 — PLAYBOOK GOALS
// ============================================================================

export const createGoal: RequestHandler = async (req, res) => {
  try {
    const parsed = createGoalValidator.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const created = await createGoalService(uid(req), parsed.data);
    res.status(201).json({
      message: MESSAGES.goalCreated(created.title, created.horizon),
      data: created,
    });
  } catch (error) {
    respondWithError(res, "CREATE GOAL ERROR", error, "Failed to create goal");
  }
};

export const listGoals: RequestHandler = async (req, res) => {
  try {
    const parsed = listGoalsQueryValidator.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid query",
        details: parsed.error.issues,
      });
      return;
    }

    const rows = await listGoalsService(uid(req), parsed.data.horizon);
    res.status(200).json({
      message: MESSAGES.goalListed(rows.length, parsed.data.horizon),
      data: rows,
    });
  } catch (error) {
    respondWithError(res, "LIST GOALS ERROR", error, "Failed to list goals");
  }
};

export const getGoal: RequestHandler = async (req, res) => {
  try {
    const parsed = goalIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid goal ID" });
      return;
    }

    const row = await getGoalService(uid(req), parsed.data.id);
    res.status(200).json({
      message: MESSAGES.goalLoaded(row.title),
      data: row,
    });
  } catch (error) {
    respondWithError(res, "GET GOAL ERROR", error, "Failed to load goal");
  }
};

export const updateGoal: RequestHandler = async (req, res) => {
  try {
    const idParsed = goalIdValidator.safeParse(req.params);
    if (!idParsed.success) {
      res.status(400).json({ error: "Invalid goal ID" });
      return;
    }

    const bodyParsed = updateGoalValidator.safeParse(req.body ?? {});
    if (!bodyParsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: bodyParsed.error.issues,
      });
      return;
    }

    const result = await updateGoalService(
      uid(req),
      idParsed.data.id,
      bodyParsed.data
    );

    let message = MESSAGES.goalUpdated(result.data.title);
    const fields = Object.keys(bodyParsed.data);
    if (fields.length === 1 && fields[0] === "isDone") {
      message = result.data.isDone
        ? MESSAGES.goalCompleted(result.data.title)
        : MESSAGES.goalReopened(result.data.title);
    }

    res.status(200).json({ message, data: result.data });
  } catch (error) {
    respondWithError(res, "UPDATE GOAL ERROR", error, "Failed to update goal");
  }
};

export const deleteGoal: RequestHandler = async (req, res) => {
  try {
    const parsed = goalIdValidator.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid goal ID" });
      return;
    }

    const result = await deleteGoalService(uid(req), parsed.data.id);
    res.status(200).json({ message: MESSAGES.goalDeleted(result.title) });
  } catch (error) {
    respondWithError(res, "DELETE GOAL ERROR", error, "Failed to delete goal");
  }
};