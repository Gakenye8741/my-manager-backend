import {
  and,
  asc,
  desc,
  eq,
  gte,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";


import {
  TSelectDailyTask,
  TSelectEnergyCheckIn,
  TSelectFocusSession,
  dailyTasks,
  energyCheckIns,
  focusSessions,
  users,
} from "../../drizzle/schema";

import type {
  TCreateDailyTask,
  TCreateEnergyCheckIn,
  TCreateFocusSession,
  TListDailyTasksQuery,
  TListEnergyCheckInsQuery,
  TListFocusSessionsQuery,
  TRolloverTask,
  TSetRuleOfThree,
  TUpdateDailyTask,
  TUpdateEnergyCheckIn,
  TUpdateFocusSession,
} from "../../validators/routine.validator";
import db from "../../drizzle/db";

// ============================================================================
// CONSTANTS
// ============================================================================

const DEFAULT_TASK_LIMIT = 100;
const DEFAULT_CHECK_IN_LIMIT = 30;
const DEFAULT_FOCUS_LIMIT = 50;

// ============================================================================
// ERRORS
// ============================================================================

export type RoutineErrorCode =
  | "TASK_NOT_FOUND"
  | "CHECK_IN_NOT_FOUND"
  | "SESSION_NOT_FOUND"
  | "RULE_OF_THREE_LIMIT"
  | "RULE_OF_THREE_SLOT_TAKEN"
  | "INVALID_ROLLOVER_TARGET"
  | "TASK_ALREADY_CLOSED"
  | "SESSION_ALREADY_ENDED"
  | "SESSION_ALREADY_ACTIVE"
  | "INVALID_TIMELINE"
  | "INVALID_INPUT";

export class RoutineServiceError extends Error {
  public readonly code: RoutineErrorCode;
  public readonly status: number;

  constructor(message: string, code: RoutineErrorCode, status = 400) {
    super(message);
    this.name = "RoutineServiceError";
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

const dayBoundsUtc = (dateStr: string): { start: Date; end: Date } => ({
  start: new Date(`${dateStr}T00:00:00.000Z`),
  end: new Date(`${dateStr}T23:59:59.999Z`),
});

/**
 * Energy filter behaviour:
 *   high  -> all tasks
 *   normal-> all tasks
 *   tired -> only non-heavy tasks (isHeavyTask = false)
 */
const shouldFilterHeavy = (energy: "high" | "normal" | "tired"): boolean =>
  energy === "tired";

const getRuleOfThreeLimit = async (userId: string): Promise<number> => {
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { dailyRuleOfThreeLimit: true },
  });
  return user?.dailyRuleOfThreeLimit ?? 3;
};

const getFocusDefaults = async (
  userId: string
): Promise<{ focusMinutes: number; breakMinutes: number }> => {
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: {
      defaultPomodoroMinutes: true,
      defaultBreakMinutes: true,
    },
  });
  return {
    focusMinutes: user?.defaultPomodoroMinutes ?? 45,
    breakMinutes: user?.defaultBreakMinutes ?? 10,
  };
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
    throw new RoutineServiceError(
      "Task not found",
      "TASK_NOT_FOUND",
      404
    );
  }
  return task;
};

const assertSessionOwnership = async (
  userId: string,
  sessionId: string
): Promise<TSelectFocusSession> => {
  const session = await db.query.focusSessions.findFirst({
    where: and(
      eq(focusSessions.id, sessionId),
      eq(focusSessions.userId, userId),
      isNull(focusSessions.deletedAt)
    ),
  });
  if (!session) {
    throw new RoutineServiceError(
      "Focus session not found",
      "SESSION_NOT_FOUND",
      404
    );
  }
  return session;
};

const assertCheckInOwnership = async (
  userId: string,
  id: string
): Promise<TSelectEnergyCheckIn> => {
  const checkIn = await db.query.energyCheckIns.findFirst({
    where: and(
      eq(energyCheckIns.id, id),
      eq(energyCheckIns.userId, userId),
      isNull(energyCheckIns.deletedAt)
    ),
  });
  if (!checkIn) {
    throw new RoutineServiceError(
      "Check-in not found",
      "CHECK_IN_NOT_FOUND",
      404
    );
  }
  return checkIn;
};

// ============================================================================
// ENERGY CHECK-INS
// ============================================================================

/**
 * Upsert today's (or the given date's) energy check-in.
 * At most one live check-in exists per (user, date) thanks to the partial
 * unique index in the schema.
 */
export const upsertEnergyCheckInService = async (
  userId: string,
  input: TCreateEnergyCheckIn
): Promise<{ checkIn: TSelectEnergyCheckIn; created: boolean }> => {
  const date = input.checkInDate ?? todayDateString();

  const existing = await db.query.energyCheckIns.findFirst({
    where: and(
      eq(energyCheckIns.userId, userId),
      eq(energyCheckIns.checkInDate, date),
      isNull(energyCheckIns.deletedAt)
    ),
  });

  if (existing) {
    const [updated] = await db
      .update(energyCheckIns)
      .set({
        shiftMode: input.shiftMode ?? existing.shiftMode,
        energyLevel: input.energyLevel,
        note: input.note ?? existing.note,
        updatedAt: new Date(),
      })
      .where(eq(energyCheckIns.id, existing.id))
      .returning();
    return { checkIn: updated, created: false };
  }

  const [created] = await db
    .insert(energyCheckIns)
    .values({
      userId,
      checkInDate: date,
      shiftMode: input.shiftMode ?? "day",
      energyLevel: input.energyLevel,
      note: input.note,
    })
    .returning();

  return { checkIn: created, created: true };
};

export const getEnergyCheckInByDateService = async (
  userId: string,
  date: string
): Promise<TSelectEnergyCheckIn | undefined> => {
  return db.query.energyCheckIns.findFirst({
    where: and(
      eq(energyCheckIns.userId, userId),
      eq(energyCheckIns.checkInDate, date),
      isNull(energyCheckIns.deletedAt)
    ),
  });
};

export const listEnergyCheckInsService = async (
  userId: string,
  query: TListEnergyCheckInsQuery
): Promise<TSelectEnergyCheckIn[]> => {
  const conditions = [
    eq(energyCheckIns.userId, userId),
    isNull(energyCheckIns.deletedAt),
  ];

  if (query.from) conditions.push(gte(energyCheckIns.checkInDate, query.from));
  if (query.to) conditions.push(lte(energyCheckIns.checkInDate, query.to));

  return db.query.energyCheckIns.findMany({
    where: and(...conditions),
    orderBy: [desc(energyCheckIns.checkInDate)],
    limit: query.limit ?? DEFAULT_CHECK_IN_LIMIT,
  });
};

export const updateEnergyCheckInService = async (
  userId: string,
  id: string,
  patch: TUpdateEnergyCheckIn
): Promise<TSelectEnergyCheckIn> => {
  await assertCheckInOwnership(userId, id);

  const [updated] = await db
    .update(energyCheckIns)
    .set({
      ...patch,
      note: patch.note === null ? null : patch.note,
      updatedAt: new Date(),
    })
    .where(eq(energyCheckIns.id, id))
    .returning();

  return updated;
};

export const deleteEnergyCheckInService = async (
  userId: string,
  id: string
): Promise<void> => {
  await assertCheckInOwnership(userId, id);
  await db
    .update(energyCheckIns)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(energyCheckIns.id, id));
};

// ============================================================================
// DAILY TASKS
// ============================================================================

export const createDailyTaskService = async (
  userId: string,
  input: TCreateDailyTask
): Promise<TSelectDailyTask> => {
  // If rule-of-three is requested, validate the slot before inserting.
  if (input.isRuleOfThree) {
    const order = input.ruleOfThreeOrder;
    if (order == null) {
      throw new RoutineServiceError(
        "ruleOfThreeOrder is required when isRuleOfThree is true",
        "INVALID_INPUT",
        400
      );
    }

    const limit = await getRuleOfThreeLimit(userId);
    if (order > limit) {
      throw new RoutineServiceError(
        `Rule of Three limit is ${limit}`,
        "RULE_OF_THREE_LIMIT",
        400
      );
    }

    const conflict = await db.query.dailyTasks.findFirst({
      where: and(
        eq(dailyTasks.userId, userId),
        eq(dailyTasks.scheduledDate, input.scheduledDate),
        eq(dailyTasks.ruleOfThreeOrder, order),
        eq(dailyTasks.isRuleOfThree, true),
        isNull(dailyTasks.deletedAt)
      ),
    });

    if (conflict) {
      throw new RoutineServiceError(
        `Slot ${order} is already taken by task "${conflict.title}"`,
        "RULE_OF_THREE_SLOT_TAKEN",
        409
      );
    }
  }

  const [created] = await db
    .insert(dailyTasks)
    .values({
      id: input.id,
      userId,
      title: input.title,
      notes: input.notes,
      shiftMode: input.shiftMode ?? "night",
      priority: input.priority ?? "medium",
      status: input.status === "rolled_over" ? "todo" : input.status ?? "todo",
      isHeavyTask: input.isHeavyTask ?? true,
      isRuleOfThree: input.isRuleOfThree ?? false,
      ruleOfThreeOrder: input.isRuleOfThree ? input.ruleOfThreeOrder ?? null : null,
      scheduledDate: input.scheduledDate,
      estimatedMinutes: input.estimatedMinutes ?? 45,
      actualMinutes: 0,
      projectId: input.projectId ?? null,
    })
    .returning();

  return created;
};

export const getDailyTaskByIdService = async (
  userId: string,
  id: string
): Promise<TSelectDailyTask> => assertTaskOwnership(userId, id);

export const listDailyTasksService = async (
  userId: string,
  query: TListDailyTasksQuery
): Promise<TSelectDailyTask[]> => {
  const conditions = [
    eq(dailyTasks.userId, userId),
    isNull(dailyTasks.deletedAt),
  ];

  if (query.date) {
    conditions.push(eq(dailyTasks.scheduledDate, query.date));
  }
  if (query.from) conditions.push(gte(dailyTasks.scheduledDate, query.from));
  if (query.to) conditions.push(lte(dailyTasks.scheduledDate, query.to));
  if (query.shift) conditions.push(eq(dailyTasks.shiftMode, query.shift));
  if (query.status) conditions.push(eq(dailyTasks.status, query.status));

  const includeRolledOver = query.includeRolledOver === "true";
  if (!includeRolledOver) {
    conditions.push(ne(dailyTasks.status, "rolled_over"));
  }

  // Energy filter: if not given, fall back to today's check-in.
  let energy = query.energy;
  if (!energy) {
    const date = query.date ?? todayDateString();
    const checkIn = await getEnergyCheckInByDateService(userId, date);
    energy = checkIn?.energyLevel;
  }
  if (energy && shouldFilterHeavy(energy)) {
    conditions.push(eq(dailyTasks.isHeavyTask, false));
  }

  return db.query.dailyTasks.findMany({
    where: and(...conditions),
    orderBy: [
      asc(dailyTasks.scheduledDate),
      // Portable "nulls last" for ruleOfThreeOrder.
      sql`${dailyTasks.ruleOfThreeOrder} IS NULL`,
      asc(dailyTasks.ruleOfThreeOrder),
      desc(dailyTasks.priority),
      asc(dailyTasks.createdAt),
    ],
    limit: query.limit ?? DEFAULT_TASK_LIMIT,
  });
};

export const updateDailyTaskService = async (
  userId: string,
  id: string,
  patch: TUpdateDailyTask
): Promise<TSelectDailyTask> => {
  if (patch.status === "rolled_over") {
    throw new RoutineServiceError(
      "Use the rollover endpoint to mark a task as rolled_over",
      "INVALID_INPUT",
      400
    );
  }

  const existing = await assertTaskOwnership(userId, id);

  // Rule-of-three slot validation when changing the order or the date.
  const targetOrder =
    patch.isRuleOfThree === false
      ? null
      : patch.ruleOfThreeOrder !== undefined
      ? patch.ruleOfThreeOrder
      : existing.ruleOfThreeOrder;
  const targetIsRoT =
    patch.isRuleOfThree !== undefined
      ? patch.isRuleOfThree
      : existing.isRuleOfThree;
  const targetDate = patch.scheduledDate ?? existing.scheduledDate;

  if (targetIsRoT && targetOrder != null) {
    const limit = await getRuleOfThreeLimit(userId);
    if (targetOrder > limit) {
      throw new RoutineServiceError(
        `Rule of Three limit is ${limit}`,
        "RULE_OF_THREE_LIMIT",
        400
      );
    }

    const slotChanged =
      targetOrder !== existing.ruleOfThreeOrder ||
      targetDate !== existing.scheduledDate;

    if (slotChanged) {
      const conflict = await db.query.dailyTasks.findFirst({
        where: and(
          eq(dailyTasks.userId, userId),
          eq(dailyTasks.scheduledDate, targetDate),
          eq(dailyTasks.ruleOfThreeOrder, targetOrder),
          eq(dailyTasks.isRuleOfThree, true),
          isNull(dailyTasks.deletedAt),
          ne(dailyTasks.id, id)
        ),
      });
      if (conflict) {
        throw new RoutineServiceError(
          `Slot ${targetOrder} is already taken by task "${conflict.title}"`,
          "RULE_OF_THREE_SLOT_TAKEN",
          409
        );
      }
    }
  }

  const next: Record<string, unknown> = { ...patch };

  // Rule-of-three unset
  if (patch.isRuleOfThree === false) {
    next.ruleOfThreeOrder = null;
  }

  // Completion bookkeeping
  if (patch.status === "done" && existing.status !== "done") {
    next.completedAt = new Date();
  } else if (patch.status && patch.status !== "done" && existing.status === "done") {
    next.completedAt = null;
  }

  next.updatedAt = new Date();

  const [updated] = await db
    .update(dailyTasks)
    .set(next)
    .where(eq(dailyTasks.id, id))
    .returning();

  return updated;
};

export const deleteDailyTaskService = async (
  userId: string,
  id: string
): Promise<void> => {
  await assertTaskOwnership(userId, id);
  await db
    .update(dailyTasks)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(dailyTasks.id, id));
};

/**
 * Rolls a task over to a target date.
 * Original task -> status "rolled_over" with a reason.
 * New task on the target date -> status "todo", `rolledOverFromId` = original.
 * Rule-of-three slot is NOT carried over (user must re-slot on the new date).
 */
export const rolloverDailyTaskService = async (
  userId: string,
  id: string,
  input: TRolloverTask
): Promise<{ original: TSelectDailyTask; created: TSelectDailyTask }> => {
  const original = await assertTaskOwnership(userId, id);

  if (original.status === "done") {
    throw new RoutineServiceError(
      "Cannot roll over a completed task",
      "TASK_ALREADY_CLOSED",
      400
    );
  }
  if (original.status === "rolled_over") {
    throw new RoutineServiceError(
      "Task has already been rolled over",
      "TASK_ALREADY_CLOSED",
      400
    );
  }

  const targetDate = input.targetDate ?? addDays(original.scheduledDate, 1);
  if (targetDate < todayDateString()) {
    throw new RoutineServiceError(
      "Cannot roll over to a date in the past",
      "INVALID_ROLLOVER_TARGET",
      400
    );
  }

  const result = await db.transaction(async (tx) => {
    const [rolled] = await tx
      .update(dailyTasks)
      .set({
        status: "rolled_over",
        rolloverReason: input.reason ?? null,
        updatedAt: new Date(),
      })
      .where(eq(dailyTasks.id, id))
      .returning();

    const [created] = await tx
      .insert(dailyTasks)
      .values({
        userId,
        title: original.title,
        notes: original.notes,
        shiftMode: input.targetShiftMode ?? original.shiftMode,
        priority: original.priority,
        status: "todo",
        isHeavyTask: original.isHeavyTask,
        isRuleOfThree: false,
        ruleOfThreeOrder: null,
        scheduledDate: targetDate,
        estimatedMinutes: original.estimatedMinutes,
        actualMinutes: 0,
        rolledOverFromId: original.id,
        projectId: original.projectId,
      })
      .returning();

    return { original: rolled, created };
  });

  return result;
};

/**
 * Assigns (or unsets) a rule-of-three slot.
 * Pass `swapWithTaskId` to swap slots with the current occupant of `order`.
 */
export const setRuleOfThreeService = async (
  userId: string,
  id: string,
  input: TSetRuleOfThree
): Promise<TSelectDailyTask> => {
  const task = await assertTaskOwnership(userId, id);

  if (input.order === null) {
    const [updated] = await db
      .update(dailyTasks)
      .set({
        isRuleOfThree: false,
        ruleOfThreeOrder: null,
        updatedAt: new Date(),
      })
      .where(eq(dailyTasks.id, id))
      .returning();
    return updated;
  }

  const limit = await getRuleOfThreeLimit(userId);
  if (input.order > limit) {
    throw new RoutineServiceError(
      `Rule of Three limit is ${limit}`,
      "RULE_OF_THREE_LIMIT",
      400
    );
  }

  const occupant = await db.query.dailyTasks.findFirst({
    where: and(
      eq(dailyTasks.userId, userId),
      eq(dailyTasks.scheduledDate, task.scheduledDate),
      eq(dailyTasks.ruleOfThreeOrder, input.order),
      eq(dailyTasks.isRuleOfThree, true),
      isNull(dailyTasks.deletedAt),
      ne(dailyTasks.id, id)
    ),
  });

  if (occupant && input.swapWithTaskId !== occupant.id) {
    throw new RoutineServiceError(
      `Slot ${input.order} is already taken by task "${occupant.title}"`,
      "RULE_OF_THREE_SLOT_TAKEN",
      409
    );
  }

  return db.transaction(async (tx) => {
    if (occupant && input.swapWithTaskId === occupant.id) {
      await tx
        .update(dailyTasks)
        .set({
          isRuleOfThree: false,
          ruleOfThreeOrder: null,
          updatedAt: new Date(),
        })
        .where(eq(dailyTasks.id, occupant.id));
    }

    const [updated] = await tx
      .update(dailyTasks)
      .set({
        isRuleOfThree: true,
        ruleOfThreeOrder: input.order,
        updatedAt: new Date(),
      })
      .where(eq(dailyTasks.id, id))
      .returning();

    return updated;
  });
};

// ============================================================================
// FOCUS SESSIONS
// ============================================================================

export const startFocusSessionService = async (
  userId: string,
  input: TCreateFocusSession
): Promise<TSelectFocusSession> => {
  // Only one active session at a time.
  const active = await db.query.focusSessions.findFirst({
    where: and(
      eq(focusSessions.userId, userId),
      isNull(focusSessions.endedAt),
      isNull(focusSessions.deletedAt)
    ),
  });
  if (active) {
    throw new RoutineServiceError(
      "You already have an active focus session. Complete or abandon it first.",
      "SESSION_ALREADY_ACTIVE",
      409
    );
  }

  if (input.taskId) {
    await assertTaskOwnership(userId, input.taskId);
  }

  const defaults = await getFocusDefaults(userId);

  const [created] = await db
    .insert(focusSessions)
    .values({
      userId,
      taskId: input.taskId ?? null,
      focusMinutes: input.focusMinutes ?? defaults.focusMinutes,
      breakMinutes: input.breakMinutes ?? defaults.breakMinutes,
      summaryNote: input.summaryNote,
      startedAt: input.startedAt ? new Date(input.startedAt) : new Date(),
    })
    .returning();

  return created;
};

export const updateFocusSessionService = async (
  userId: string,
  id: string,
  patch: TUpdateFocusSession
): Promise<TSelectFocusSession> => {
  const existing = await assertSessionOwnership(userId, id);

  if (existing.endedAt && patch.endedAt) {
    throw new RoutineServiceError(
      "Session has already ended",
      "SESSION_ALREADY_ENDED",
      409
    );
  }

  if (patch.endedAt) {
    const endedAt = new Date(patch.endedAt);
    if (endedAt <= existing.startedAt) {
      throw new RoutineServiceError(
        "endedAt must be after startedAt",
        "INVALID_TIMELINE",
        400
      );
    }
  }

  const [updated] = await db
    .update(focusSessions)
    .set({
      ...(patch.endedAt ? { endedAt: new Date(patch.endedAt) } : {}),
      ...(patch.focusMinutes !== undefined
        ? { focusMinutes: patch.focusMinutes }
        : {}),
      ...(patch.breakMinutes !== undefined
        ? { breakMinutes: patch.breakMinutes }
        : {}),
      ...(patch.completedFullCycle !== undefined
        ? { completedFullCycle: patch.completedFullCycle }
        : {}),
      ...(patch.summaryNote !== undefined
        ? { summaryNote: patch.summaryNote }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(focusSessions.id, id))
    .returning();

  return updated;
};

export const listFocusSessionsService = async (
  userId: string,
  query: TListFocusSessionsQuery
): Promise<TSelectFocusSession[]> => {
  const conditions = [
    eq(focusSessions.userId, userId),
    isNull(focusSessions.deletedAt),
  ];

  if (query.from) {
    conditions.push(gte(focusSessions.startedAt, dayBoundsUtc(query.from).start));
  }
  if (query.to) {
    conditions.push(lte(focusSessions.startedAt, dayBoundsUtc(query.to).end));
  }
  if (query.taskId) conditions.push(eq(focusSessions.taskId, query.taskId));
  if (query.active === "true") conditions.push(isNull(focusSessions.endedAt));
  if (query.active === "false") conditions.push(sql`${focusSessions.endedAt} IS NOT NULL`);

  return db.query.focusSessions.findMany({
    where: and(...conditions),
    orderBy: [desc(focusSessions.startedAt)],
    limit: query.limit ?? DEFAULT_FOCUS_LIMIT,
  });
};

export const getFocusSessionByIdService = async (
  userId: string,
  id: string
): Promise<TSelectFocusSession> => assertSessionOwnership(userId, id);

export const deleteFocusSessionService = async (
  userId: string,
  id: string
): Promise<void> => {
  await assertSessionOwnership(userId, id);
  await db
    .update(focusSessions)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(focusSessions.id, id));
};

// ============================================================================
// TODAY DASHBOARD
// ============================================================================

export type TodayDashboard = {
  date: string;
  effectiveShift: "day" | "night";
  effectiveEnergy: "high" | "normal" | "tired";
  checkIn: TSelectEnergyCheckIn | null;
  ruleOfThreeLimit: number;
  ruleOfThree: Array<{
    order: number;
    task: TSelectDailyTask | null;
  }>;
  dayShift: { tasks: TSelectDailyTask[]; counts: Record<string, number> };
  nightShift: { tasks: TSelectDailyTask[]; counts: Record<string, number> };
  focus: {
    today: {
      sessionsCount: number;
      totalMinutes: number;
      currentSession: TSelectFocusSession | null;
    };
    defaults: { focusMinutes: number; breakMinutes: number };
  };
};

const countByStatus = (tasks: TSelectDailyTask[]): Record<string, number> => {
  const counts: Record<string, number> = {
    todo: 0,
    in_progress: 0,
    blocked: 0,
    done: 0,
    rolled_over: 0,
  };
  for (const t of tasks) {
    counts[t.status] = (counts[t.status] ?? 0) + 1;
  }
  return counts;
};

export const getTodayDashboardService = async (
  userId: string,
  date: string,
  shiftOverride?: "day" | "night"
): Promise<TodayDashboard> => {
  const checkIn = await getEnergyCheckInByDateService(userId, date);

  const effectiveEnergy = checkIn?.energyLevel ?? "normal";
  const effectiveShift = shiftOverride ?? checkIn?.shiftMode ?? "day";

  const [ruleOfThreeLimit, focusDefaults] = await Promise.all([
    getRuleOfThreeLimit(userId),
    getFocusDefaults(userId),
  ]);

  // Fetch all tasks for this date (both shifts) in one query, then split.
  const allTasks = await db.query.dailyTasks.findMany({
    where: and(
      eq(dailyTasks.userId, userId),
      eq(dailyTasks.scheduledDate, date),
      isNull(dailyTasks.deletedAt),
      ne(dailyTasks.status, "rolled_over")
    ),
    orderBy: [
      asc(dailyTasks.shiftMode),
      // Portable "nulls last" for ruleOfThreeOrder.
      sql`${dailyTasks.ruleOfThreeOrder} IS NULL`,
      asc(dailyTasks.ruleOfThreeOrder),
      desc(dailyTasks.priority),
      asc(dailyTasks.createdAt),
    ],
  });

  const filterByEnergy = (tasks: TSelectDailyTask[]) =>
    shouldFilterHeavy(effectiveEnergy)
      ? tasks.filter((t) => !t.isHeavyTask)
      : tasks;

  const dayTasks = filterByEnergy(allTasks.filter((t) => t.shiftMode === "day"));
  const nightTasks = filterByEnergy(allTasks.filter((t) => t.shiftMode === "night"));

  // Build the fixed 1..limit rule-of-three slots.
  const slotMap = new Map<number, TSelectDailyTask>();
  for (const t of allTasks) {
    if (t.isRuleOfThree && t.ruleOfThreeOrder != null) {
      slotMap.set(t.ruleOfThreeOrder, t);
    }
  }
  const ruleOfThree = Array.from({ length: ruleOfThreeLimit }, (_, i) => ({
    order: i + 1,
    task: slotMap.get(i + 1) ?? null,
  }));

  // Focus stats for the date.
  const { start, end } = dayBoundsUtc(date);
  const sessionsForDay = await db.query.focusSessions.findMany({
    where: and(
      eq(focusSessions.userId, userId),
      gte(focusSessions.startedAt, start),
      lte(focusSessions.startedAt, end),
      isNull(focusSessions.deletedAt)
    ),
  });

  const completed = sessionsForDay.filter((s) => s.endedAt !== null);
  const current = sessionsForDay.find((s) => s.endedAt === null) ?? null;

  const totalMinutes = completed.reduce(
    (sum, s) => sum + (s.focusMinutes ?? 0),
    0
  );

  return {
    date,
    effectiveShift,
    effectiveEnergy,
    checkIn: checkIn ?? null,
    ruleOfThreeLimit,
    ruleOfThree,
    dayShift: { tasks: dayTasks, counts: countByStatus(dayTasks) },
    nightShift: { tasks: nightTasks, counts: countByStatus(nightTasks) },
    focus: {
      today: {
        sessionsCount: completed.length,
        totalMinutes,
        currentSession: current,
      },
      defaults: focusDefaults,
    },
  };
};