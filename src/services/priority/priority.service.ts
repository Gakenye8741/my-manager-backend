import {
  and,
  asc,
  desc,
  eq,
  gte,
  isNull,
  ne,
  or,
  sql,
} from "drizzle-orm";

import db from "../../drizzle/db";
import {
  TSelectDailyTask,
  TSelectProject,
  dailyTasks,
  projects,
  users,
} from "../../drizzle/schema";

import type {
  TFreezeProject,
  TListFreezesQuery,
  TPickTask,
  TUpdateFreeze,
} from "../../validators/priority.validator";

import { setRuleOfThreeService } from "../routine/routine.service";

// ============================================================================
// CONSTANTS
// ============================================================================

const MAX_FREEZE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// ============================================================================
// ERRORS
// ============================================================================

export type PriorityErrorCode =
  | "PROJECT_NOT_FOUND"
  | "PROJECT_ALREADY_FROZEN"
  | "PROJECT_NOT_FROZEN"
  | "INVALID_FREEZE_DURATION"
  | "INVALID_DATE"
  | "TASK_NOT_FOUND"
  | "TASK_IN_FROZEN_PROJECT"
  | "TASK_ALREADY_DONE"
  | "NO_FREE_SLOTS"
  | "INVALID_INPUT";

export class PriorityServiceError extends Error {
  public readonly code: PriorityErrorCode;
  public readonly status: number;

  constructor(message: string, code: PriorityErrorCode, status = 400) {
    super(message);
    this.name = "PriorityServiceError";
    this.code = code;
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

const addDays = (dateStr: string, days: number): string => {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const daysBetween = (fromDate: string, toDate: string): number => {
  const from = new Date(`${fromDate}T00:00:00.000Z`).getTime();
  const to = new Date(`${toDate}T00:00:00.000Z`).getTime();
  return Math.max(0, Math.ceil((to - from) / DAY_MS));
};

const getRuleOfThreeLimit = async (userId: string): Promise<number> => {
  const u = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { dailyRuleOfThreeLimit: true },
  });
  return u?.dailyRuleOfThreeLimit ?? 3;
};

/**
 * A project is "effectively frozen" iff:
 *   status === 'frozen' AND (frozenUntil is null OR frozenUntil >= today)
 *
 * Lazy expiry: past `frozenUntil` dates are treated as unfrozen on read,
 * without mutating the row. Unfreeze-on-write (`PATCH`/`DELETE`) is what
 * actually clears `frozenUntil`.
 */
const isProjectEffectivelyFrozen = (
  project: TSelectProject,
  today: string
): boolean => {
  if (project.status !== "frozen") return false;
  if (!project.frozenUntil) return true;
  return project.frozenUntil >= today;
};

const assertProjectOwnership = async (
  userId: string,
  projectId: string
): Promise<TSelectProject> => {
  const project = await db.query.projects.findFirst({
    where: and(
      eq(projects.id, projectId),
      eq(projects.userId, userId)
    ),
  });
  if (!project) {
    throw new PriorityServiceError(
      "Project not found.",
      "PROJECT_NOT_FOUND",
      404
    );
  }
  return project;
};

const assertTaskOwnership = async (
  userId: string,
  taskId: string
): Promise<TSelectDailyTask> => {
  const task = await db.query.dailyTasks.findFirst({
    where: and(
      eq(dailyTasks.id, taskId),
      eq(dailyTasks.userId, userId),
      isNull(dailyTasks.deletedAt)
    ),
  });
  if (!task) {
    throw new PriorityServiceError(
      "Task not found.",
      "TASK_NOT_FOUND",
      404
    );
  }
  return task;
};

/**
 * Returns the ids of projects that are currently frozen (effectively).
 * Tasks linked to these projects are hidden from pick views.
 */
const getFrozenProjectIds = async (
  userId: string,
  today: string
): Promise<Set<string>> => {
  const rows = await db.query.projects.findMany({
    where: and(
      eq(projects.userId, userId),
      eq(projects.status, "frozen"),
      or(
        isNull(projects.frozenUntil),
        gte(projects.frozenUntil, today)
      )
    ),
    columns: { id: true },
  });
  return new Set(rows.map((p) => p.id));
};

// ============================================================================
// PROJECT FREEZE — CRUD
// ============================================================================

export type FrozenProjectView = TSelectProject & {
  daysRemaining: number | null;
};

export const listActiveFreezesService = async (
  userId: string,
  query: TListFreezesQuery
): Promise<FrozenProjectView[]> => {
  const today = todayDateString();
  const includeExpired = query.includeExpired === "true";

  const conditions = [
    eq(projects.userId, userId),
    eq(projects.status, "frozen"),
  ];

  if (!includeExpired) {
    conditions.push(
      or(
        isNull(projects.frozenUntil),
        gte(projects.frozenUntil, today)
      ) as any
    );
  }

  const rows = await db.query.projects.findMany({
    where: and(...conditions),
    orderBy: [asc(projects.frozenUntil), asc(projects.name)],
  });

  return rows.map((p) => ({
    ...p,
    daysRemaining: p.frozenUntil
      ? daysBetween(today, p.frozenUntil)
      : null, // indefinite
  }));
};

export const listFreezableProjectsService = async (
  userId: string
): Promise<TSelectProject[]> => {
  // Projects with status = 'active' are candidates for freezing.
  return db.query.projects.findMany({
    where: and(
      eq(projects.userId, userId),
      eq(projects.status, "active")
    ),
    orderBy: [asc(projects.name)],
  });
};

export const freezeProjectService = async (
  userId: string,
  projectId: string,
  input: TFreezeProject
): Promise<FrozenProjectView> => {
  const project = await assertProjectOwnership(userId, projectId);
  const today = todayDateString();

  if (isProjectEffectivelyFrozen(project, today)) {
    throw new PriorityServiceError(
      `"${project.name}" is already frozen. Use PATCH to extend or shorten.`,
      "PROJECT_ALREADY_FROZEN",
      409
    );
  }

  let frozenUntil: string;

  if (input.days !== undefined) {
    if (input.days < 1 || input.days > MAX_FREEZE_DAYS) {
      throw new PriorityServiceError(
        `Freeze must be between 1 and ${MAX_FREEZE_DAYS} days.`,
        "INVALID_FREEZE_DURATION",
        400
      );
    }
    frozenUntil = addDays(today, input.days);
  } else {
    // `until` — validator guaranteed non-undefined when days is absent
    const until = input.until!;
    if (until < today) {
      throw new PriorityServiceError(
        "Cannot freeze until a past date.",
        "INVALID_DATE",
        400
      );
    }
    const maxDate = addDays(today, MAX_FREEZE_DAYS);
    if (until > maxDate) {
      throw new PriorityServiceError(
        `Freeze cannot extend beyond ${MAX_FREEZE_DAYS} days (${maxDate}).`,
        "INVALID_FREEZE_DURATION",
        400
      );
    }
    frozenUntil = until;
  }

  const [updated] = await db
    .update(projects)
    .set({
      status: "frozen",
      frozenUntil,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, projectId))
    .returning();

  return {
    ...updated,
    daysRemaining: daysBetween(today, frozenUntil),
  };
};

export const updateFreezeService = async (
  userId: string,
  projectId: string,
  input: TUpdateFreeze
): Promise<FrozenProjectView> => {
  const project = await assertProjectOwnership(userId, projectId);
  const today = todayDateString();

  if (!isProjectEffectivelyFrozen(project, today)) {
    throw new PriorityServiceError(
      `"${project.name}" isn't currently frozen.`,
      "PROJECT_NOT_FROZEN",
      409
    );
  }

  let frozenUntil: string | undefined;

  if (input.days !== undefined) {
    if (input.days < 1 || input.days > MAX_FREEZE_DAYS) {
      throw new PriorityServiceError(
        `Freeze must be between 1 and ${MAX_FREEZE_DAYS} days.`,
        "INVALID_FREEZE_DURATION",
        400
      );
    }
    frozenUntil = addDays(today, input.days);
  } else if (input.until !== undefined) {
    if (input.until < today) {
      throw new PriorityServiceError(
        "Cannot freeze until a past date.",
        "INVALID_DATE",
        400
      );
    }
    const maxDate = addDays(today, MAX_FREEZE_DAYS);
    if (input.until > maxDate) {
      throw new PriorityServiceError(
        `Freeze cannot extend beyond ${MAX_FREEZE_DAYS} days (${maxDate}).`,
        "INVALID_FREEZE_DURATION",
        400
      );
    }
    frozenUntil = input.until;
  }

  const [updated] = await db
    .update(projects)
    .set({
      ...(frozenUntil !== undefined ? { frozenUntil } : {}),
      updatedAt: new Date(),
    })
    .where(eq(projects.id, projectId))
    .returning();

  return {
    ...updated,
    daysRemaining: updated.frozenUntil
      ? daysBetween(today, updated.frozenUntil)
      : null,
  };
};

export const unfreezeProjectService = async (
  userId: string,
  projectId: string
): Promise<TSelectProject> => {
  const project = await assertProjectOwnership(userId, projectId);
  const today = todayDateString();

  if (!isProjectEffectivelyFrozen(project, today)) {
    throw new PriorityServiceError(
      `"${project.name}" isn't currently frozen.`,
      "PROJECT_NOT_FROZEN",
      409
    );
  }

  const [updated] = await db
    .update(projects)
    .set({
      status: "active",
      frozenUntil: null,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, projectId))
    .returning();

  return updated;
};

// ============================================================================
// PICKS — "Pick My 3" screen
// ============================================================================

export type PickSlot = {
  order: number;
  task: TSelectDailyTask | null;
};

export type HiddenSummary = {
  total: number;
  fromFrozenProjects: number;
  fromNonPickTasks: number;
};

export type PicksResponse = {
  date: string;
  limit: number;
  slots: PickSlot[];
  picksComplete: boolean;
  hidden: HiddenSummary;
  revealedTasks?: TSelectDailyTask[];
};

export const getPicksForDateService = async (
  userId: string,
  date: string,
  reveal: boolean
): Promise<PicksResponse> => {
  const today = todayDateString();
  const limit = await getRuleOfThreeLimit(userId);
  const frozenProjectIds = await getFrozenProjectIds(userId, today);

  const allTasks = await db.query.dailyTasks.findMany({
    where: and(
      eq(dailyTasks.userId, userId),
      eq(dailyTasks.scheduledDate, date),
      isNull(dailyTasks.deletedAt),
      ne(dailyTasks.status, "rolled_over")
    ),
    orderBy: [
      // Portable "nulls last" for ruleOfThreeOrder: `IS NULL` evaluates to
      // a boolean, and Postgres sorts false before true, so non-null slots
      // land first. The follow-up `asc` orders the non-null slots 1..N.
      sql`${dailyTasks.ruleOfThreeOrder} IS NULL`,
      asc(dailyTasks.ruleOfThreeOrder),
      asc(dailyTasks.createdAt),
    ],
  });

  const picksByOrder = new Map<number, TSelectDailyTask>();
  for (const t of allTasks) {
    if (t.isRuleOfThree && t.ruleOfThreeOrder != null) {
      picksByOrder.set(t.ruleOfThreeOrder, t);
    }
  }

  const slots: PickSlot[] = Array.from({ length: limit }, (_, i) => ({
    order: i + 1,
    task: picksByOrder.get(i + 1) ?? null,
  }));

  const picked = slots.filter((s) => s.task).map((s) => s.task!);
  const picksComplete =
    picked.length === limit && picked.every((t) => t.status === "done");

  const frozenTasks = allTasks.filter(
    (t) =>
      !t.isRuleOfThree &&
      t.projectId &&
      frozenProjectIds.has(t.projectId)
  );
  const nonPickTasks = allTasks.filter(
    (t) =>
      !t.isRuleOfThree &&
      !(t.projectId && frozenProjectIds.has(t.projectId))
  );

  const hidden: HiddenSummary = {
    total: frozenTasks.length + nonPickTasks.length,
    fromFrozenProjects: frozenTasks.length,
    fromNonPickTasks: nonPickTasks.length,
  };

  const response: PicksResponse = {
    date,
    limit,
    slots,
    picksComplete,
    hidden,
  };

  if (reveal) {
    response.revealedTasks = [...nonPickTasks, ...frozenTasks];
  }

  return response;
};

export const listCandidatesService = async (
  userId: string,
  date: string,
  shift: "day" | "night" | undefined,
  includeFrozen: boolean
): Promise<TSelectDailyTask[]> => {
  const today = todayDateString();
  const frozenProjectIds = includeFrozen
    ? new Set<string>()
    : await getFrozenProjectIds(userId, today);

  const conditions = [
    eq(dailyTasks.userId, userId),
    eq(dailyTasks.scheduledDate, date),
    isNull(dailyTasks.deletedAt),
    ne(dailyTasks.status, "rolled_over"),
    ne(dailyTasks.status, "done"),
    eq(dailyTasks.isRuleOfThree, false),
  ];

  if (shift) conditions.push(eq(dailyTasks.shiftMode, shift));

  const tasks = await db.query.dailyTasks.findMany({
    where: and(...conditions),
    orderBy: [desc(dailyTasks.priority), asc(dailyTasks.createdAt)],
  });

  return tasks.filter(
    (t) => !(t.projectId && frozenProjectIds.has(t.projectId))
  );
};

export const pickTaskService = async (
  userId: string,
  taskId: string,
  input: TPickTask
): Promise<TSelectDailyTask> => {
  const task = await assertTaskOwnership(userId, taskId);
  const today = todayDateString();
  const frozenProjectIds = await getFrozenProjectIds(userId, today);

  if (task.projectId && frozenProjectIds.has(task.projectId)) {
    throw new PriorityServiceError(
      "This task belongs to a frozen project. Unfreeze the project first.",
      "TASK_IN_FROZEN_PROJECT",
      409
    );
  }

  if (task.status === "done") {
    throw new PriorityServiceError(
      "Cannot pick a completed task.",
      "TASK_ALREADY_DONE",
      400
    );
  }

  if (task.status === "rolled_over") {
    throw new PriorityServiceError(
      "Cannot pick a rolled-over task.",
      "INVALID_INPUT",
      400
    );
  }

  let targetOrder = input.order;

  if (targetOrder === undefined) {
    // Auto-assign next free slot.
    const limit = await getRuleOfThreeLimit(userId);
    const existing = await db.query.dailyTasks.findMany({
      where: and(
        eq(dailyTasks.userId, userId),
        eq(dailyTasks.scheduledDate, task.scheduledDate),
        eq(dailyTasks.isRuleOfThree, true),
        isNull(dailyTasks.deletedAt)
      ),
      columns: { ruleOfThreeOrder: true },
    });
    const taken = new Set(existing.map((e) => e.ruleOfThreeOrder));
    for (let i = 1; i <= limit; i++) {
      if (!taken.has(i)) {
        targetOrder = i;
        break;
      }
    }
    if (targetOrder === undefined) {
      throw new PriorityServiceError(
        `All ${limit} pick slots are taken. Unpick one first.`,
        "NO_FREE_SLOTS",
        409
      );
    }
  }

  // Delegate to routine's rule-of-three service for the actual slot write
  // (handles swap, validation, transaction).
  return setRuleOfThreeService(userId, taskId, { order: targetOrder });
};

export const unpickTaskService = async (
  userId: string,
  taskId: string
): Promise<TSelectDailyTask> => {
  await assertTaskOwnership(userId, taskId);
  return setRuleOfThreeService(userId, taskId, { order: null });
};