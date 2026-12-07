import {
  and,
  eq,
  gte,
  lte,
  lt,
  desc,
  asc,
  sql,
  inArray,
} from "drizzle-orm";

import db from "../../drizzle/db";
import {
  periodicReviews,
  milestones,
  mediaAssets,
  playbookRules,
  playbookGoals,
  dailyTasks,
  focusSessions,
  energyCheckIns,
  moneyTransactions,
  invoices,
  projects,
  type TSelectPeriodicReview,
  type TSelectMilestone,
  type TSelectPlaybookRule,
  type TSelectPlaybookGoal,
  type TSelectMediaAsset,
} from "../../drizzle/schema";

// ============================================================================
// ERRORS
// ============================================================================

export type ReflectErrorCode =
  | "WEEKLY_NOT_FOUND"
  | "MILESTONE_NOT_FOUND"
  | "CLOSEOUT_NOT_FOUND"
  | "RULE_NOT_FOUND"
  | "RULE_IDS_MISMATCH"
  | "GOAL_NOT_FOUND"
  | "INVALID_DATE"
  | "INVALID_MONTH"
  | "CONFIG_ERROR";

export class ReflectServiceError extends Error {
  public readonly code: ReflectErrorCode;
  public readonly status: number;

  constructor(message: string, code: ReflectErrorCode, status = 400) {
    super(message);
    this.name = "ReflectServiceError";
    this.code = code;
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ============================================================================
// DATE HELPERS
// ============================================================================

const toUtcDate = (iso: string) => new Date(`${iso}T00:00:00Z`);

const dayAfter = (iso: string) => {
  const d = toUtcDate(iso);
  d.setUTCDate(d.getUTCDate() + 1);
  return d;
};

export const mostRecentSunday = (): string => {
  const now = new Date();
  const d = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
};

export const saturdayOf = (sundayIso: string): string => {
  const d = toUtcDate(sundayIso);
  d.setUTCDate(d.getUTCDate() + 6);
  return d.toISOString().slice(0, 10);
};

export const currentMonthYear = (): string => {
  const n = new Date();
  return `${n.getUTCFullYear()}-${String(n.getUTCMonth() + 1).padStart(2, "0")}`;
};

const monthBounds = (monthYear: string) => {
  const parts = monthYear.split("-").map(Number);
  const y = parts[0];
  const m = parts[1];

  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    throw new ReflectServiceError(
      "Invalid month. Use YYYY-MM (e.g. 2026-01).",
      "INVALID_MONTH",
      400
    );
  }

  const start = new Date(Date.UTC(y, m - 1, 1));
  const endExclusive = new Date(
    Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1)
  );

  return {
    start,
    endExclusive,
    startIso: start.toISOString().slice(0, 10),
    endIso: new Date(endExclusive.getTime() - 1).toISOString().slice(0, 10),
  };
};

// ============================================================================
// WEEKLY SNAPSHOT (internal)
// ============================================================================

interface WeeklySnapshot {
  tasks: {
    completed: number;
    deferred: number;
    inProgress: number;
    blocked: number;
    rolledOver: number;
  };
  money: {
    income: string;
    expense: string;
    net: string;
    invoicesSent: number;
    invoicesPaid: number;
    overdueInvoices: number;
  };
  focus: {
    sessions: number;
    totalMinutes: number;
    avgSessionMinutes: number;
  };
  projects: {
    active: number;
    frozen: number;
    recentlyTouched: string[];
  };
  milestones: { achievedThisWeek: number };
  energy: { checkIns: number; highDays: number; tiredDays: number };
}

const buildWeeklySnapshot = async (
  userId: string,
  weekStart: string,
  weekEnd: string
): Promise<WeeklySnapshot> => {
  const start = toUtcDate(weekStart);
  const endExclusive = dayAfter(weekEnd);

  const taskCounts = await db
    .select({ status: dailyTasks.status, n: sql<number>`count(*)::int` })
    .from(dailyTasks)
    .where(
      and(
        eq(dailyTasks.userId, userId),
        gte(dailyTasks.scheduledDate, weekStart),
        lte(dailyTasks.scheduledDate, weekEnd),
        sql`${dailyTasks.deletedAt} IS NULL`
      )
    )
    .groupBy(dailyTasks.status);

  const tasksByStatus = Object.fromEntries(
    taskCounts.map((r) => [r.status, Number(r.n)])
  ) as Record<string, number>;

  const [completedTaskTimestamps] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(dailyTasks)
    .where(
      and(
        eq(dailyTasks.userId, userId),
        sql`${dailyTasks.deletedAt} IS NULL`,
        gte(dailyTasks.completedAt, start),
        lt(dailyTasks.completedAt, endExclusive)
      )
    );

  const [money] = await db
    .select({
      income: sql<string>`coalesce(sum(case when ${moneyTransactions.type} = 'income' then ${moneyTransactions.amount} else 0 end), 0)::text`,
      expense: sql<string>`coalesce(sum(case when ${moneyTransactions.type} = 'expense' then ${moneyTransactions.amount} else 0 end), 0)::text`,
    })
    .from(moneyTransactions)
    .where(
      and(
        eq(moneyTransactions.userId, userId),
        gte(moneyTransactions.transactionDate, weekStart),
        lte(moneyTransactions.transactionDate, weekEnd)
      )
    );

  const income = Number(money?.income ?? "0");
  const expense = Number(money?.expense ?? "0");

  const [sentCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        gte(invoices.issuedDate, weekStart),
        lte(invoices.issuedDate, weekEnd)
      )
    );

  const [paidCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        eq(invoices.status, "paid"),
        gte(invoices.paidAt, start),
        lt(invoices.paidAt, endExclusive)
      )
    );

  const [overdueCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        eq(invoices.status, "overdue"),
        lte(invoices.dueDate, weekEnd)
      )
    );

  const [focus] = await db
    .select({
      n: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${focusSessions.focusMinutes}), 0)::int`,
    })
    .from(focusSessions)
    .where(
      and(
        eq(focusSessions.userId, userId),
        gte(focusSessions.startedAt, start),
        lt(focusSessions.startedAt, endExclusive),
        sql`${focusSessions.deletedAt} IS NULL`
      )
    );

  const focusCount = Number(focus?.n ?? 0);
  const focusTotal = Number(focus?.total ?? 0);

  const userProjects = await db
    .select({
      slug: projects.slug,
      status: projects.status,
      updatedAt: projects.updatedAt,
    })
    .from(projects)
    .where(eq(projects.userId, userId));

  const active = userProjects.filter((p) => p.status === "active").length;
  const frozen = userProjects.filter((p) => p.status === "frozen").length;
  const recentlyTouched = userProjects
    .filter((p) => new Date(p.updatedAt) >= start)
    .map((p) => p.slug)
    .slice(0, 5);

  const [mileCount] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(milestones)
    .where(
      and(
        eq(milestones.userId, userId),
        gte(milestones.achievedDate, weekStart),
        lte(milestones.achievedDate, weekEnd)
      )
    );

  const energy = await db
    .select({ level: energyCheckIns.energyLevel, n: sql<number>`count(*)::int` })
    .from(energyCheckIns)
    .where(
      and(
        eq(energyCheckIns.userId, userId),
        gte(energyCheckIns.checkInDate, weekStart),
        lte(energyCheckIns.checkInDate, weekEnd),
        sql`${energyCheckIns.deletedAt} IS NULL`
      )
    )
    .groupBy(energyCheckIns.energyLevel);

  const energyByLevel = Object.fromEntries(
    energy.map((r) => [r.level, Number(r.n)])
  ) as Record<string, number>;

  return {
    tasks: {
      completed: Number(completedTaskTimestamps?.n ?? 0),
      deferred: tasksByStatus.rolled_over ?? 0,
      inProgress: tasksByStatus.in_progress ?? 0,
      blocked: tasksByStatus.blocked ?? 0,
      rolledOver: tasksByStatus.rolled_over ?? 0,
    },
    money: {
      income: income.toFixed(2),
      expense: expense.toFixed(2),
      net: (income - expense).toFixed(2),
      invoicesSent: Number(sentCount?.n ?? 0),
      invoicesPaid: Number(paidCount?.n ?? 0),
      overdueInvoices: Number(overdueCount?.n ?? 0),
    },
    focus: {
      sessions: focusCount,
      totalMinutes: focusTotal,
      avgSessionMinutes: focusCount > 0 ? Math.round(focusTotal / focusCount) : 0,
    },
    projects: { active, frozen, recentlyTouched },
    milestones: { achievedThisWeek: Number(mileCount?.n ?? 0) },
    energy: {
      checkIns: Object.values(energyByLevel).reduce((a, b) => a + b, 0),
      highDays: energyByLevel.high ?? 0,
      tiredDays: energyByLevel.tired ?? 0,
    },
  };
};

// ============================================================================
// MONTHLY SNAPSHOT (internal)
// ============================================================================

interface MonthlySnapshot {
  tasks: { completed: number; deferred: number; rolledOver: number };
  money: {
    income: string;
    expense: string;
    net: string;
    savingsAdded: string;
    totalBills: string;
    invoicesSent: number;
    invoicesPaid: number;
  };
  focus: {
    sessions: number;
    totalMinutes: number;
    avgSessionMinutes: number;
    bestDayMinutes: number;
  };
  projects: {
    active: number;
    frozen: number;
    shipped: number;
    attention: { slug: string; touches: number }[];
  };
  milestones: { achievedThisMonth: number };
  reflections: { weeklyReviewsWritten: number; weeklyCompletionAvg: number };
}

const buildMonthlySnapshot = async (
  userId: string,
  monthYear: string
): Promise<MonthlySnapshot> => {
  const { start, endExclusive, startIso, endIso } = monthBounds(monthYear);

  const taskCounts = await db
    .select({ status: dailyTasks.status, n: sql<number>`count(*)::int` })
    .from(dailyTasks)
    .where(
      and(
        eq(dailyTasks.userId, userId),
        gte(dailyTasks.scheduledDate, startIso),
        lte(dailyTasks.scheduledDate, endIso),
        sql`${dailyTasks.deletedAt} IS NULL`
      )
    )
    .groupBy(dailyTasks.status);

  const tasksByStatus = Object.fromEntries(
    taskCounts.map((r) => [r.status, Number(r.n)])
  ) as Record<string, number>;

  const [money] = await db
    .select({
      income: sql<string>`coalesce(sum(case when ${moneyTransactions.type} = 'income' then ${moneyTransactions.amount} else 0 end), 0)::text`,
      expense: sql<string>`coalesce(sum(case when ${moneyTransactions.type} = 'expense' then ${moneyTransactions.amount} else 0 end), 0)::text`,
      savings: sql<string>`coalesce(sum(case when ${moneyTransactions.type} = 'transfer' then ${moneyTransactions.amount} else 0 end), 0)::text`,
    })
    .from(moneyTransactions)
    .where(
      and(
        eq(moneyTransactions.userId, userId),
        gte(moneyTransactions.transactionDate, startIso),
        lte(moneyTransactions.transactionDate, endIso)
      )
    );

  const income = Number(money?.income ?? "0");
  const expense = Number(money?.expense ?? "0");
  const savings = Number(money?.savings ?? "0");

  const [invSent] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        gte(invoices.issuedDate, startIso),
        lte(invoices.issuedDate, endIso)
      )
    );

  const [invPaid] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        eq(invoices.status, "paid"),
        gte(invoices.paidAt, start),
        lt(invoices.paidAt, endExclusive)
      )
    );

  const [focus] = await db
    .select({
      n: sql<number>`count(*)::int`,
      total: sql<number>`coalesce(sum(${focusSessions.focusMinutes}), 0)::int`,
      best: sql<number>`coalesce(max(${focusSessions.focusMinutes}), 0)::int`,
    })
    .from(focusSessions)
    .where(
      and(
        eq(focusSessions.userId, userId),
        gte(focusSessions.startedAt, start),
        lt(focusSessions.startedAt, endExclusive),
        sql`${focusSessions.deletedAt} IS NULL`
      )
    );

  const focusCount = Number(focus?.n ?? 0);
  const focusTotal = Number(focus?.total ?? 0);

  const userProjects = await db
    .select({
      slug: projects.slug,
      status: projects.status,
      updatedAt: projects.updatedAt,
    })
    .from(projects)
    .where(eq(projects.userId, userId));

  const active = userProjects.filter((p) => p.status === "active").length;
  const frozen = userProjects.filter((p) => p.status === "frozen").length;
  const shipped = userProjects.filter(
    (p) => p.status === "shipped" && new Date(p.updatedAt) >= start
  ).length;

  const attention = userProjects
    .filter((p) => new Date(p.updatedAt) >= start)
    .map((p) => ({ slug: p.slug, touches: 1 }));

  const [miles] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(milestones)
    .where(
      and(
        eq(milestones.userId, userId),
        gte(milestones.achievedDate, startIso),
        lte(milestones.achievedDate, endIso)
      )
    );

  const weeklyReviews = await db
    .select({ highlights: periodicReviews.highlights })
    .from(periodicReviews)
    .where(
      and(
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "weekly"),
        gte(periodicReviews.periodStart, startIso),
        lte(periodicReviews.periodStart, endIso)
      )
    );

  const weeklyReviewsWritten = weeklyReviews.length;
  const withNotes = weeklyReviews.filter(
    (w) => w.highlights && w.highlights.trim().length > 0
  ).length;

  return {
    tasks: {
      completed: tasksByStatus.done ?? 0,
      deferred: tasksByStatus.rolled_over ?? 0,
      rolledOver: tasksByStatus.rolled_over ?? 0,
    },
    money: {
      income: income.toFixed(2),
      expense: expense.toFixed(2),
      net: (income - expense).toFixed(2),
      savingsAdded: savings.toFixed(2),
      totalBills: "0.00",
      invoicesSent: Number(invSent?.n ?? 0),
      invoicesPaid: Number(invPaid?.n ?? 0),
    },
    focus: {
      sessions: focusCount,
      totalMinutes: focusTotal,
      avgSessionMinutes:
        focusCount > 0 ? Math.round(focusTotal / focusCount) : 0,
      bestDayMinutes: Number(focus?.best ?? 0),
    },
    projects: { active, frozen, shipped, attention },
    milestones: { achievedThisMonth: Number(miles?.n ?? 0) },
    reflections: {
      weeklyReviewsWritten,
      weeklyCompletionAvg:
        weeklyReviewsWritten > 0
          ? Math.round((withNotes / weeklyReviewsWritten) * 100)
          : 0,
    },
  };
};

// ============================================================================
// 07 — WEEKLY REVIEWS
// ============================================================================

export interface GenerateWeeklyReviewResult {
  data: TSelectPeriodicReview;
  alreadyExisted: boolean;
  weekStart: string;
  weekEnd: string;
}

export const generateWeeklyReviewService = async (
  userId: string,
  weekStartInput?: string
): Promise<GenerateWeeklyReviewResult> => {
  const weekStart = weekStartInput ?? mostRecentSunday();
  const weekEnd = saturdayOf(weekStart);

  const [existing] = await db
    .select()
    .from(periodicReviews)
    .where(
      and(
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "weekly"),
        eq(periodicReviews.periodStart, weekStart)
      )
    )
    .limit(1);

  if (existing) {
    return {
      data: existing,
      alreadyExisted: true,
      weekStart,
      weekEnd,
    };
  }

  const snapshot = await buildWeeklySnapshot(userId, weekStart, weekEnd);

  const [created] = await db
    .insert(periodicReviews)
    .values({
      userId,
      periodType: "weekly",
      periodStart: weekStart,
      periodEnd: weekEnd,
      tasksCompleted: snapshot.tasks.completed,
      tasksDeferred: snapshot.tasks.deferred,
      totalFocusMinutes: snapshot.focus.totalMinutes,
      incomeTotal: snapshot.money.income,
      expenseTotal: snapshot.money.expense,
      metadata: { snapshot },
    })
    .returning();

  if (!created) {
    throw new ReflectServiceError(
      "Failed to generate weekly review.",
      "CONFIG_ERROR",
      500
    );
  }

  return { data: created, alreadyExisted: false, weekStart, weekEnd };
};

export const listWeeklyReviewsService = async (
  userId: string
): Promise<TSelectPeriodicReview[]> => {
  return db
    .select()
    .from(periodicReviews)
    .where(
      and(
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "weekly")
      )
    )
    .orderBy(desc(periodicReviews.periodStart));
};

export const getWeeklyReviewService = async (
  userId: string,
  id: string
): Promise<TSelectPeriodicReview> => {
  const [row] = await db
    .select()
    .from(periodicReviews)
    .where(
      and(
        eq(periodicReviews.id, id),
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "weekly")
      )
    )
    .limit(1);

  if (!row) {
    throw new ReflectServiceError(
      "Weekly review not found. It may have been deleted, or it belongs to a different account.",
      "WEEKLY_NOT_FOUND",
      404
    );
  }

  return row;
};

export interface UpdateWeeklyReviewResult {
  data: TSelectPeriodicReview;
  hadNote: boolean;
  weekStart: string;
}

export const updateWeeklyReviewService = async (
  userId: string,
  id: string,
  reflectionNote: string | null | undefined
): Promise<UpdateWeeklyReviewResult> => {
  const [updated] = await db
    .update(periodicReviews)
    .set({
      highlights: reflectionNote ?? null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(periodicReviews.id, id),
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "weekly")
      )
    )
    .returning();

  if (!updated) {
    throw new ReflectServiceError(
      "Weekly review not found. It may have been deleted, or it belongs to a different account.",
      "WEEKLY_NOT_FOUND",
      404
    );
  }

  return {
    data: updated,
    hadNote: !!reflectionNote && reflectionNote.trim().length > 0,
    weekStart: updated.periodStart,
  };
};

export interface DeleteWeeklyReviewResult {
  weekStart: string;
}

export const deleteWeeklyReviewService = async (
  userId: string,
  id: string
): Promise<DeleteWeeklyReviewResult> => {
  const [deleted] = await db
    .delete(periodicReviews)
    .where(
      and(
        eq(periodicReviews.id, id),
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "weekly")
      )
    )
    .returning();

  if (!deleted) {
    throw new ReflectServiceError(
      "Weekly review not found. It may have been deleted, or it belongs to a different account.",
      "WEEKLY_NOT_FOUND",
      404
    );
  }

  return { weekStart: deleted.periodStart };
};

// ============================================================================
// 08 — MILESTONES
// ============================================================================

export interface MilestoneWithPhoto extends TSelectMilestone {
  photoUrl: string | null;
}

export interface CreateMilestoneInput {
  title: string;
  description?: string;
  achievedDate: string;
  photoUrl?: string;
  domain?: string;
}

export const createMilestoneService = async (
  userId: string,
  input: CreateMilestoneInput
): Promise<MilestoneWithPhoto> => {
  const [created] = await db
    .insert(milestones)
    .values({
      userId,
      title: input.title,
      description: input.description ?? null,
      achievedDate: input.achievedDate,
      domain: input.domain ?? "career",
    })
    .returning();

  if (!created) {
    throw new ReflectServiceError(
      "Failed to create milestone.",
      "CONFIG_ERROR",
      500
    );
  }

  if (input.photoUrl) {
    await db.insert(mediaAssets).values({
      userId,
      milestoneId: created.id,
      albumType: "milestone",
      title: created.title,
      cloudinaryPublicId: `ext:${created.id}:${Date.now()}`,
      secureUrl: input.photoUrl,
      mimeType: "image/jpeg",
    });
  }

  return { ...created, photoUrl: input.photoUrl ?? null };
};

export const listMilestonesService = async (
  userId: string
): Promise<MilestoneWithPhoto[]> => {
  const rows = await db
    .select()
    .from(milestones)
    .where(eq(milestones.userId, userId))
    .orderBy(desc(milestones.achievedDate), desc(milestones.createdAt));

  if (rows.length === 0) return [];

  const photoRows = await db
    .select({
      milestoneId: mediaAssets.milestoneId,
      secureUrl: mediaAssets.secureUrl,
    })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.userId, userId),
        eq(mediaAssets.albumType, "milestone"),
        inArray(
          mediaAssets.milestoneId,
          rows.map((r) => r.id)
        )
      )
    );

  const photoMap = new Map<string, string | null>();
  for (const p of photoRows) {
    if (p.milestoneId) photoMap.set(p.milestoneId, p.secureUrl);
  }

  return rows.map((m) => ({
    ...m,
    photoUrl: photoMap.get(m.id) ?? null,
  }));
};

export const getMilestoneService = async (
  userId: string,
  id: string
): Promise<MilestoneWithPhoto> => {
  const [row] = await db
    .select()
    .from(milestones)
    .where(and(eq(milestones.id, id), eq(milestones.userId, userId)))
    .limit(1);

  if (!row) {
    throw new ReflectServiceError(
      "Milestone not found. It may have been deleted, or it belongs to a different account.",
      "MILESTONE_NOT_FOUND",
      404
    );
  }

  const [photo] = await db
    .select({ secureUrl: mediaAssets.secureUrl })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.userId, userId),
        eq(mediaAssets.milestoneId, row.id),
        eq(mediaAssets.albumType, "milestone")
      )
    )
    .limit(1);

  return { ...row, photoUrl: photo?.secureUrl ?? null };
};

export interface UpdateMilestoneInput {
  title?: string;
  description?: string | null;
  achievedDate?: string;
  photoUrl?: string | null;
  domain?: string | null;
}

export interface UpdateMilestoneResult {
  data: MilestoneWithPhoto;
  photoAction: "added" | "updated" | "removed" | null;
}

export const updateMilestoneService = async (
  userId: string,
  id: string,
  input: UpdateMilestoneInput
): Promise<UpdateMilestoneResult> => {
  const [existing] = await db
    .select()
    .from(milestones)
    .where(and(eq(milestones.id, id), eq(milestones.userId, userId)))
    .limit(1);

  if (!existing) {
    throw new ReflectServiceError(
      "Milestone not found. It may have been deleted, or it belongs to a different account.",
      "MILESTONE_NOT_FOUND",
      404
    );
  }

  let photoAction: "added" | "updated" | "removed" | null = null;

  if (input.photoUrl === null) {
    await db
      .delete(mediaAssets)
      .where(
        and(
          eq(mediaAssets.userId, userId),
          eq(mediaAssets.milestoneId, existing.id),
          eq(mediaAssets.albumType, "milestone")
        )
      );
    photoAction = "removed";
  } else if (typeof input.photoUrl === "string") {
    const [existingPhoto] = await db
      .select()
      .from(mediaAssets)
      .where(
        and(
          eq(mediaAssets.userId, userId),
          eq(mediaAssets.milestoneId, existing.id),
          eq(mediaAssets.albumType, "milestone")
        )
      )
      .limit(1);

    if (existingPhoto) {
      await db
        .update(mediaAssets)
        .set({ secureUrl: input.photoUrl, updatedAt: new Date() })
        .where(eq(mediaAssets.id, existingPhoto.id));
      photoAction = "updated";
    } else {
      await db.insert(mediaAssets).values({
        userId,
        milestoneId: existing.id,
        albumType: "milestone",
        title: existing.title,
        cloudinaryPublicId: `ext:${existing.id}:${Date.now()}`,
        secureUrl: input.photoUrl,
        mimeType: "image/jpeg",
      });
      photoAction = "added";
    }
  }

  // -----------------------------------------------------------------------
  // Build the update object explicitly so:
  //   - `description` (nullable in schema) passes through, including null
  //   - `title` / `achievedDate` (NOT NULL) pass through only when present
  //   - `domain` (NOT NULL in schema) NEVER receives null — null means
  //     "no change" here, because the DB constraint would reject it anyway.
  // -----------------------------------------------------------------------
  const { photoUrl: _ignoredPhoto, ...raw } = input;

  const fieldUpdates: Partial<typeof milestones.$inferInsert> = {};

  if (raw.title !== undefined) {
    fieldUpdates.title = raw.title;
  }
  if (raw.description !== undefined) {
    fieldUpdates.description = raw.description; // nullable column → null is OK
  }
  if (raw.achievedDate !== undefined) {
    fieldUpdates.achievedDate = raw.achievedDate;
  }
  if (raw.domain !== undefined && raw.domain !== null) {
    fieldUpdates.domain = raw.domain; // NOT NULL column → drop null
  }

  const hasFieldUpdates = Object.keys(fieldUpdates).length > 0;

  let row = existing;
  if (hasFieldUpdates) {
    const [updatedRow] = await db
      .update(milestones)
      .set({ ...fieldUpdates, updatedAt: new Date() })
      .where(eq(milestones.id, existing.id))
      .returning();
    row = updatedRow;
  }

  // Re-resolve photo
  const [freshPhoto] = await db
    .select({ secureUrl: mediaAssets.secureUrl })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.userId, userId),
        eq(mediaAssets.milestoneId, row.id),
        eq(mediaAssets.albumType, "milestone")
      )
    )
    .limit(1);

  return {
    data: { ...row, photoUrl: freshPhoto?.secureUrl ?? null },
    photoAction,
  };
};

export interface DeleteMilestoneResult {
  title: string;
}

export const deleteMilestoneService = async (
  userId: string,
  id: string
): Promise<DeleteMilestoneResult> => {
  const [deleted] = await db
    .delete(milestones)
    .where(and(eq(milestones.id, id), eq(milestones.userId, userId)))
    .returning();

  if (!deleted) {
    throw new ReflectServiceError(
      "Milestone not found. It may have been deleted, or it belongs to a different account.",
      "MILESTONE_NOT_FOUND",
      404
    );
  }

  return { title: deleted.title };
};

// ============================================================================
// 18 — MONTHLY CLOSEOUTS
// ============================================================================

export interface GenerateCloseoutResult {
  data: TSelectPeriodicReview;
  alreadyExisted: boolean;
  monthYear: string;
}

export const generateCloseoutService = async (
  userId: string,
  monthYearInput?: string
): Promise<GenerateCloseoutResult> => {
  const monthYear = monthYearInput ?? currentMonthYear();
  const { startIso, endIso } = monthBounds(monthYear);

  const [existing] = await db
    .select()
    .from(periodicReviews)
    .where(
      and(
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "monthly"),
        eq(periodicReviews.periodStart, startIso)
      )
    )
    .limit(1);

  if (existing) {
    return { data: existing, alreadyExisted: true, monthYear };
  }

  const snapshot = await buildMonthlySnapshot(userId, monthYear);

  const [created] = await db
    .insert(periodicReviews)
    .values({
      userId,
      periodType: "monthly",
      periodStart: startIso,
      periodEnd: endIso,
      tasksCompleted: snapshot.tasks.completed,
      tasksDeferred: snapshot.tasks.deferred,
      totalFocusMinutes: snapshot.focus.totalMinutes,
      incomeTotal: snapshot.money.income,
      expenseTotal: snapshot.money.expense,
      metadata: { snapshot, billTargets: [] },
    })
    .returning();

  if (!created) {
    throw new ReflectServiceError(
      "Failed to generate monthly closeout.",
      "CONFIG_ERROR",
      500
    );
  }

  return { data: created, alreadyExisted: false, monthYear };
};

export const listCloseoutsService = async (
  userId: string
): Promise<TSelectPeriodicReview[]> => {
  return db
    .select()
    .from(periodicReviews)
    .where(
      and(
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "monthly")
      )
    )
    .orderBy(desc(periodicReviews.periodStart));
};

export const getCloseoutService = async (
  userId: string,
  id: string
): Promise<TSelectPeriodicReview> => {
  const [row] = await db
    .select()
    .from(periodicReviews)
    .where(
      and(
        eq(periodicReviews.id, id),
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "monthly")
      )
    )
    .limit(1);

  if (!row) {
    throw new ReflectServiceError(
      "Closeout not found. It may have been deleted, or it belongs to a different account.",
      "CLOSEOUT_NOT_FOUND",
      404
    );
  }

  return row;
};

export interface UpdateCloseoutInput {
  lessonsLearned?: string | null;
  nextPeriodFocus?: string | null;
  primaryTheme?: string | null;
  billTargets?: { label: string; amount: string }[] | null;
}

export interface UpdateCloseoutResult {
  data: TSelectPeriodicReview;
  monthYear: string;
  changedFields: string[];
  billTargetsCount: number;
}

export const updateCloseoutService = async (
  userId: string,
  id: string,
  input: UpdateCloseoutInput
): Promise<UpdateCloseoutResult> => {
  const [existing] = await db
    .select()
    .from(periodicReviews)
    .where(
      and(
        eq(periodicReviews.id, id),
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "monthly")
      )
    )
    .limit(1);

  if (!existing) {
    throw new ReflectServiceError(
      "Closeout not found. It may have been deleted, or it belongs to a different account.",
      "CLOSEOUT_NOT_FOUND",
      404
    );
  }

  const { billTargets, lessonsLearned, nextPeriodFocus, primaryTheme } = input;

  let nextMetadata = existing.metadata as Record<string, unknown> | null;
  if (billTargets !== undefined) {
    nextMetadata = {
      ...(nextMetadata ?? {}),
      billTargets: billTargets ?? [],
    };
  }

  const [updated] = await db
    .update(periodicReviews)
    .set({
      ...(lessonsLearned !== undefined
        ? { lessonsLearned: lessonsLearned ?? null }
        : {}),
      ...(nextPeriodFocus !== undefined
        ? { nextPeriodFocus: nextPeriodFocus ?? null }
        : {}),
      ...(primaryTheme !== undefined
        ? { primaryTheme: primaryTheme ?? null }
        : {}),
      ...(nextMetadata !== existing.metadata ? { metadata: nextMetadata } : {}),
      updatedAt: new Date(),
    })
    .where(eq(periodicReviews.id, existing.id))
    .returning();

  if (!updated) {
    throw new ReflectServiceError(
      "Failed to update closeout.",
      "CONFIG_ERROR",
      500
    );
  }

  return {
    data: updated,
    monthYear: updated.periodStart.slice(0, 7),
    changedFields: Object.keys(input),
    billTargetsCount: billTargets?.length ?? 0,
  };
};

export interface DeleteCloseoutResult {
  monthYear: string;
}

export const deleteCloseoutService = async (
  userId: string,
  id: string
): Promise<DeleteCloseoutResult> => {
  const [deleted] = await db
    .delete(periodicReviews)
    .where(
      and(
        eq(periodicReviews.id, id),
        eq(periodicReviews.userId, userId),
        eq(periodicReviews.periodType, "monthly")
      )
    )
    .returning();

  if (!deleted) {
    throw new ReflectServiceError(
      "Closeout not found. It may have been deleted, or it belongs to a different account.",
      "CLOSEOUT_NOT_FOUND",
      404
    );
  }

  return { monthYear: deleted.periodStart.slice(0, 7) };
};

// ============================================================================
// 14 — PLAYBOOK RULES
// ============================================================================

export interface CreateRuleInput {
  category:
    | "freelance_pricing"
    | "client_red_flag"
    | "engineering_standard"
    | "life_goal";
  title: string;
  ruleBody: string;
  isPinned?: boolean;
  sortOrder?: number;
}

export const createRuleService = async (
  userId: string,
  input: CreateRuleInput
): Promise<TSelectPlaybookRule> => {
  const [created] = await db
    .insert(playbookRules)
    .values({
      userId,
      category: input.category,
      title: input.title,
      ruleBody: input.ruleBody,
      isPinned: input.isPinned ?? true,
      sortOrder: input.sortOrder ?? 0,
    })
    .returning();

  if (!created) {
    throw new ReflectServiceError(
      "Failed to create playbook rule.",
      "CONFIG_ERROR",
      500
    );
  }

  return created;
};

export const listRulesService = async (
  userId: string,
  category?: string
): Promise<TSelectPlaybookRule[]> => {
  const where = category
    ? and(eq(playbookRules.userId, userId), eq(playbookRules.category, category as any))
    : eq(playbookRules.userId, userId);

  return db
    .select()
    .from(playbookRules)
    .where(where)
    .orderBy(
      desc(playbookRules.isPinned),
      asc(playbookRules.sortOrder),
      asc(playbookRules.createdAt)
    );
};

export const getRuleService = async (
  userId: string,
  id: string
): Promise<TSelectPlaybookRule> => {
  const [row] = await db
    .select()
    .from(playbookRules)
    .where(and(eq(playbookRules.id, id), eq(playbookRules.userId, userId)))
    .limit(1);

  if (!row) {
    throw new ReflectServiceError(
      "Playbook rule not found. It may have been deleted, or it belongs to a different account.",
      "RULE_NOT_FOUND",
      404
    );
  }

  return row;
};

export interface UpdateRuleInput {
  category?:
    | "freelance_pricing"
    | "client_red_flag"
    | "engineering_standard"
    | "life_goal";
  title?: string;
  ruleBody?: string;
  isPinned?: boolean;
  sortOrder?: number;
}

export interface UpdateRuleResult {
  data: TSelectPlaybookRule;
  pinChanged: boolean;
}

export const updateRuleService = async (
  userId: string,
  id: string,
  input: UpdateRuleInput
): Promise<UpdateRuleResult> => {
  const [updated] = await db
    .update(playbookRules)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(playbookRules.id, id), eq(playbookRules.userId, userId)))
    .returning();

  if (!updated) {
    throw new ReflectServiceError(
      "Playbook rule not found. It may have been deleted, or it belongs to a different account.",
      "RULE_NOT_FOUND",
      404
    );
  }

  return {
    data: updated,
    pinChanged: input.isPinned !== undefined,
  };
};

export interface ReorderRulesResult {
  count: number;
}

export const reorderRulesService = async (
  userId: string,
  orderedIds: string[]
): Promise<ReorderRulesResult> => {
  const existing = await db
    .select({ id: playbookRules.id })
    .from(playbookRules)
    .where(
      and(
        eq(playbookRules.userId, userId),
        inArray(playbookRules.id, orderedIds)
      )
    );

  if (existing.length !== orderedIds.length) {
    throw new ReflectServiceError(
      "One or more rule IDs could not be found on your account. Refresh and try again.",
      "RULE_IDS_MISMATCH",
      400
    );
  }

  await db.transaction(async (tx) => {
    for (let i = 0; i < orderedIds.length; i++) {
      await tx
        .update(playbookRules)
        .set({ sortOrder: i, updatedAt: new Date() })
        .where(eq(playbookRules.id, orderedIds[i]));
    }
  });

  return { count: orderedIds.length };
};

export interface DeleteRuleResult {
  title: string;
}

export const deleteRuleService = async (
  userId: string,
  id: string
): Promise<DeleteRuleResult> => {
  const [deleted] = await db
    .delete(playbookRules)
    .where(and(eq(playbookRules.id, id), eq(playbookRules.userId, userId)))
    .returning();

  if (!deleted) {
    throw new ReflectServiceError(
      "Playbook rule not found. It may have been deleted, or it belongs to a different account.",
      "RULE_NOT_FOUND",
      404
    );
  }

  return { title: deleted.title };
};

// ============================================================================
// 14 — PLAYBOOK GOALS
// ============================================================================

export interface CreateGoalInput {
  horizon: "one_year" | "five_year";
  title: string;
  sortOrder?: number;
}

export const createGoalService = async (
  userId: string,
  input: CreateGoalInput
): Promise<TSelectPlaybookGoal> => {
  const [created] = await db
    .insert(playbookGoals)
    .values({
      userId,
      horizon: input.horizon,
      title: input.title,
      sortOrder: input.sortOrder ?? 0,
    })
    .returning();

  if (!created) {
    throw new ReflectServiceError(
      "Failed to create playbook goal.",
      "CONFIG_ERROR",
      500
    );
  }

  return created;
};

export const listGoalsService = async (
  userId: string,
  horizon?: "one_year" | "five_year"
): Promise<TSelectPlaybookGoal[]> => {
  const where = horizon
    ? and(eq(playbookGoals.userId, userId), eq(playbookGoals.horizon, horizon))
    : eq(playbookGoals.userId, userId);

  return db
    .select()
    .from(playbookGoals)
    .where(where)
    .orderBy(
      asc(playbookGoals.horizon),
      asc(playbookGoals.sortOrder),
      asc(playbookGoals.createdAt)
    );
};

export const getGoalService = async (
  userId: string,
  id: string
): Promise<TSelectPlaybookGoal> => {
  const [row] = await db
    .select()
    .from(playbookGoals)
    .where(and(eq(playbookGoals.id, id), eq(playbookGoals.userId, userId)))
    .limit(1);

  if (!row) {
    throw new ReflectServiceError(
      "Playbook goal not found. It may have been deleted, or it belongs to a different account.",
      "GOAL_NOT_FOUND",
      404
    );
  }

  return row;
};

export interface UpdateGoalInput {
  horizon?: "one_year" | "five_year";
  title?: string;
  isDone?: boolean;
  sortOrder?: number;
}

export interface UpdateGoalResult {
  data: TSelectPlaybookGoal;
  doneChanged: boolean;
}

export const updateGoalService = async (
  userId: string,
  id: string,
  input: UpdateGoalInput
): Promise<UpdateGoalResult> => {
  const [updated] = await db
    .update(playbookGoals)
    .set({ ...input, updatedAt: new Date() })
    .where(and(eq(playbookGoals.id, id), eq(playbookGoals.userId, userId)))
    .returning();

  if (!updated) {
    throw new ReflectServiceError(
      "Playbook goal not found. It may have been deleted, or it belongs to a different account.",
      "GOAL_NOT_FOUND",
      404
    );
  }

  return {
    data: updated,
    doneChanged: input.isDone !== undefined,
  };
};

export interface DeleteGoalResult {
  title: string;
}

export const deleteGoalService = async (
  userId: string,
  id: string
): Promise<DeleteGoalResult> => {
  const [deleted] = await db
    .delete(playbookGoals)
    .where(and(eq(playbookGoals.id, id), eq(playbookGoals.userId, userId)))
    .returning();

  if (!deleted) {
    throw new ReflectServiceError(
      "Playbook goal not found. It may have been deleted, or it belongs to a different account.",
      "GOAL_NOT_FOUND",
      404
    );
  }

  return { title: deleted.title };
};