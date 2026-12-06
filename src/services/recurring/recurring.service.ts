import {
  and,
  asc,
  eq,
} from "drizzle-orm";

import db from "../../drizzle/db";
import {
  TSelectSubscription,
  notifications,
  subscriptions,
  users,
} from "../../drizzle/schema";

import type {
  TScanAlerts,
  TSkipCycle,
  TSummaryQuery,
  TToggleAutoRenew,
  TUpcomingQuery,
} from "../../validators/recurring.validator";

// ============================================================================
// CONSTANTS
// ============================================================================

const DEFAULT_UPCOMING_DAYS = 30;

// ============================================================================
// ERRORS
// ============================================================================

export type RecurringErrorCode =
  | "SUBSCRIPTION_NOT_FOUND"
  | "SUBSCRIPTION_INACTIVE"
  | "INVALID_INPUT";

export class RecurringServiceError extends Error {
  public readonly code: RecurringErrorCode;
  public readonly status: number;

  constructor(message: string, code: RecurringErrorCode, status = 400) {
    super(message);
    this.name = "RecurringServiceError";
    this.code = code;
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

const addMonthsToDate = (dateStr: string, months: number): string => {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
};

const addYearsToDate = (dateStr: string, years: number): string => {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
};

const advanceByBillingCycle = (
  dateStr: string,
  cycle: "monthly" | "quarterly" | "yearly" | "one_time"
): string => {
  if (cycle === "monthly") return addMonthsToDate(dateStr, 1);
  if (cycle === "quarterly") return addMonthsToDate(dateStr, 3);
  if (cycle === "yearly") return addYearsToDate(dateStr, 1);
  return dateStr; // one_time doesn't advance
};

const daysBetween = (fromDate: string, toDate: string): number => {
  const from = new Date(`${fromDate}T00:00:00.000Z`).getTime();
  const to = new Date(`${toDate}T00:00:00.000Z`).getTime();
  return Math.round((to - from) / (24 * 60 * 60 * 1000));
};

/**
 * Converts a subscription's amount into a monthly equivalent.
 * one_time subscriptions don't count toward recurring burn.
 */
const toMonthlyEquivalent = (
  amount: string,
  cycle: "monthly" | "quarterly" | "yearly" | "one_time"
): number => {
  const n = parseFloat(amount);
  if (!Number.isFinite(n)) return 0;
  switch (cycle) {
    case "monthly":
      return n;
    case "quarterly":
      return n / 3;
    case "yearly":
      return n / 12;
    case "one_time":
      return 0;
  }
};

const toYearlyEquivalent = (
  amount: string,
  cycle: "monthly" | "quarterly" | "yearly" | "one_time"
): number => toMonthlyEquivalent(amount, cycle) * 12;

/**
 * Computes the effective next renewal date by advancing past-due cycles.
 * Matches the logic used in money.service.ts so both modules agree.
 */
const effectiveRenewalDate = (
  sub: TSelectSubscription,
  today: string
): string => {
  let effective = sub.nextRenewalDate;
  let safety = 0;
  while (effective < today && safety < 100) {
    const next = advanceByBillingCycle(effective, sub.billingCycle);
    if (next === effective) break; // one_time — can't advance
    effective = next;
    safety++;
  }
  return effective;
};

type Urgency = "overdue" | "critical" | "soon" | "upcoming" | "later";

const urgencyFor = (days: number): Urgency => {
  if (days < 0) return "overdue";
  if (days <= 2) return "critical";
  if (days <= 7) return "soon";
  if (days <= 14) return "upcoming";
  return "later";
};

const assertSubscriptionOwnership = async (
  userId: string,
  subscriptionId: string
): Promise<TSelectSubscription> => {
  const sub = await db.query.subscriptions.findFirst({
    where: and(
      eq(subscriptions.id, subscriptionId),
      eq(subscriptions.userId, userId)
    ),
  });
  if (!sub) {
    throw new RecurringServiceError(
      "Bill not found.",
      "SUBSCRIPTION_NOT_FOUND",
      404
    );
  }
  return sub;
};

// ============================================================================
// SUMMARY (monthly burn dashboard)
// ============================================================================

export type RecurringSummary = {
  preferredCurrency: string;
  primary: {
    currency: string;
    monthlyTotal: string;
    yearlyTotal: string;
    activeCount: number;
  };
  byCurrency: Array<{
    currency: string;
    monthlyTotal: string;
    yearlyTotal: string;
    activeCount: number;
  }>;
  byBillingCycle: {
    monthly: number;
    quarterly: number;
    yearly: number;
    one_time: number;
  };
  counts: {
    active: number;
    inactive: number;
    autoRenewOn: number;
    autoRenewOff: number;
  };
  windows: {
    dueToday: number;
    dueThisWeek: number;
    dueThisMonth: number;
    overdue: number;
  };
  nextRenewal: {
    id: string;
    name: string;
    amount: string;
    currency: string;
    effectiveNextRenewalDate: string;
    daysUntilRenewal: number;
    urgency: Urgency;
  } | null;
};

export const getRecurringSummaryService = async (
  userId: string,
  includeInactive: boolean
): Promise<RecurringSummary> => {
  const today = todayDateString();

  // Fetch user's preferred currency (falls back to KES if missing).
  const user = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { preferredCurrency: true },
  });
  const preferredCurrency = user?.preferredCurrency ?? "KES";

  const allSubs = await db.query.subscriptions.findMany({
    where: eq(subscriptions.userId, userId),
    orderBy: [asc(subscriptions.nextRenewalDate)],
  });

  const scoped = includeInactive
    ? allSubs
    : allSubs.filter((s) => s.isActive);

  // Build per-currency totals (excluding one_time from burn).
  const currencyMap = new Map<
    string,
    { monthly: number; yearly: number; count: number }
  >();

  const cycleCounts = {
    monthly: 0,
    quarterly: 0,
    yearly: 0,
    one_time: 0,
  };

  let autoRenewOn = 0;
  let autoRenewOff = 0;

  for (const sub of scoped) {
    cycleCounts[sub.billingCycle]++;
    if (sub.autoRenew) autoRenewOn++;
    else autoRenewOff++;

    // one_time not counted in burn totals.
    if (sub.billingCycle === "one_time") continue;

    const monthly = toMonthlyEquivalent(sub.amount, sub.billingCycle);
    const yearly = toYearlyEquivalent(sub.amount, sub.billingCycle);

    const existing = currencyMap.get(sub.currency) ?? {
      monthly: 0,
      yearly: 0,
      count: 0,
    };
    existing.monthly += monthly;
    existing.yearly += yearly;
    existing.count++;
    currencyMap.set(sub.currency, existing);
  }

  const byCurrency = Array.from(currencyMap.entries()).map(
    ([currency, v]) => ({
      currency,
      monthlyTotal: v.monthly.toFixed(2),
      yearlyTotal: v.yearly.toFixed(2),
      activeCount: v.count,
    })
  ).sort((a, b) => a.currency.localeCompare(b.currency));

  const primaryEntry = currencyMap.get(preferredCurrency);
  const primary = {
    currency: preferredCurrency,
    monthlyTotal: (primaryEntry?.monthly ?? 0).toFixed(2),
    yearlyTotal: (primaryEntry?.yearly ?? 0).toFixed(2),
    activeCount: primaryEntry?.count ?? 0,
  };

  // Window counts (only active subscriptions).
  let dueToday = 0;
  let dueThisWeek = 0;
  let dueThisMonth = 0;
  let overdue = 0;

  let next: RecurringSummary["nextRenewal"] = null;

  for (const sub of scoped.filter((s) => s.isActive)) {
    const effective = effectiveRenewalDate(sub, today);
    const days = daysBetween(today, effective);

    if (days < 0) overdue++;
    if (days === 0) dueToday++;
    if (days >= 0 && days <= 7) dueThisWeek++;
    if (days >= 0 && days <= 30) dueThisMonth++;

    if (next === null || days < next.daysUntilRenewal) {
      next = {
        id: sub.id,
        name: sub.name,
        amount: sub.amount,
        currency: sub.currency,
        effectiveNextRenewalDate: effective,
        daysUntilRenewal: days,
        urgency: urgencyFor(days),
      };
    }
  }

  const activeCount = allSubs.filter((s) => s.isActive).length;
  const inactiveCount = allSubs.length - activeCount;

  return {
    preferredCurrency,
    primary,
    byCurrency,
    byBillingCycle: cycleCounts,
    counts: {
      active: activeCount,
      inactive: inactiveCount,
      autoRenewOn,
      autoRenewOff,
    },
    windows: { dueToday, dueThisWeek, dueThisMonth, overdue },
    nextRenewal: next,
  };
};

// ============================================================================
// UPCOMING FEED (renewal countdown)
// ============================================================================

export type UpcomingRenewal = {
  id: string;
  name: string;
  provider: string | null;
  amount: string;
  currency: string;
  billingCycle: "monthly" | "quarterly" | "yearly" | "one_time";
  nextRenewalDate: string;
  effectiveNextRenewalDate: string;
  daysUntilRenewal: number;
  urgency: Urgency;
  autoRenew: boolean;
  alertDaysBefore: number;
  lastAlertSentAt: string | null;
  needsAlert: boolean;
};

export const listUpcomingRenewalsService = async (
  userId: string,
  query: TUpcomingQuery
): Promise<UpcomingRenewal[]> => {
  const today = todayDateString();
  const windowDays = query.days ?? DEFAULT_UPCOMING_DAYS;
  const includeInactive = query.includeInactive === "true";
  const includeOverdue = query.includeOverdue !== "false"; // default true

  const conditions = [eq(subscriptions.userId, userId)];
  if (!includeInactive) conditions.push(eq(subscriptions.isActive, true));
  if (query.cycle) conditions.push(eq(subscriptions.billingCycle, query.cycle));

  const rows = await db.query.subscriptions.findMany({
    where: and(...conditions),
    orderBy: [asc(subscriptions.nextRenewalDate)],
  });

  const result: UpcomingRenewal[] = [];

  for (const sub of rows) {
    const effective = effectiveRenewalDate(sub, today);
    const days = daysBetween(today, effective);

    if (!includeOverdue && days < 0) continue;
    if (days > windowDays) continue;

    const needsAlert =
      sub.isActive &&
      days >= 0 &&
      days <= sub.alertDaysBefore;

    result.push({
      id: sub.id,
      name: sub.name,
      provider: sub.provider,
      amount: sub.amount,
      currency: sub.currency,
      billingCycle: sub.billingCycle,
      nextRenewalDate: sub.nextRenewalDate,
      effectiveNextRenewalDate: effective,
      daysUntilRenewal: days,
      urgency: urgencyFor(days),
      autoRenew: sub.autoRenew,
      alertDaysBefore: sub.alertDaysBefore,
      lastAlertSentAt: sub.lastAlertSentAt
        ? sub.lastAlertSentAt.toISOString().slice(0, 10)
        : null,
      needsAlert,
    });
  }

  return result.sort((a, b) => a.daysUntilRenewal - b.daysUntilRenewal);
};

// ============================================================================
// ALERTS
// ============================================================================

export type PendingAlert = {
  subscriptionId: string;
  name: string;
  amount: string;
  currency: string;
  effectiveNextRenewalDate: string;
  daysUntilRenewal: number;
  alertDaysBefore: number;
  lastAlertSentAt: string | null;
  dedupeKey: string;
};

export const listPendingAlertsService = async (
  userId: string
): Promise<{ pending: PendingAlert[]; count: number }> => {
  const today = todayDateString();

  const rows = await db.query.subscriptions.findMany({
    where: and(
      eq(subscriptions.userId, userId),
      eq(subscriptions.isActive, true)
    ),
    orderBy: [asc(subscriptions.nextRenewalDate)],
  });

  const pending: PendingAlert[] = [];

  for (const sub of rows) {
    const effective = effectiveRenewalDate(sub, today);
    const days = daysBetween(today, effective);

    // Only alert when renewal is in the window AND not in the past.
    // Past-due renewals still alert (they're overdue), but for one_time
    // subscriptions with a fixed past date, use the original date.
    const isInWindow = days >= 0 && days <= sub.alertDaysBefore;
    if (!isInWindow) continue;

    const dedupeKey = `renewal:${sub.id}:${effective}`;
    pending.push({
      subscriptionId: sub.id,
      name: sub.name,
      amount: sub.amount,
      currency: sub.currency,
      effectiveNextRenewalDate: effective,
      daysUntilRenewal: days,
      alertDaysBefore: sub.alertDaysBefore,
      lastAlertSentAt: sub.lastAlertSentAt
        ? sub.lastAlertSentAt.toISOString().slice(0, 10)
        : null,
      dedupeKey,
    });
  }

  return { pending, count: pending.length };
};

export type ScanAlertDetail = {
  subscriptionId: string;
  name: string;
  effectiveNextRenewalDate: string;
  daysUntilRenewal: number;
  action: "created" | "skipped_already_alerted" | "skipped_outside_window" | "skipped_inactive";
  notificationId?: string;
};

export type ScanAlertsResult = {
  scannedAt: string;
  dryRun: boolean;
  scanned: number;
  created: number;
  skipped: number;
  details: ScanAlertDetail[];
};

/**
 * Background job: scans all active subscriptions, creates notifications
 * for any renewal within `alertDaysBefore` that hasn't been alerted yet
 * for its current cycle.
 *
 * Idempotent — relies on notifications.dedupeKey (`renewal:<id>:<date>`).
 * Safe to call multiple times per day.
 */
export const scanAlertsService = async (
  userId: string,
  options: TScanAlerts
): Promise<ScanAlertsResult> => {
  const dryRun = options.dryRun === true;
  const today = todayDateString();

  const rows = await db.query.subscriptions.findMany({
    where: eq(subscriptions.userId, userId),
    orderBy: [asc(subscriptions.nextRenewalDate)],
  });

  const details: ScanAlertDetail[] = [];
  let created = 0;
  let skipped = 0;

  for (const sub of rows) {
    if (!sub.isActive) {
      details.push({
        subscriptionId: sub.id,
        name: sub.name,
        effectiveNextRenewalDate: sub.nextRenewalDate,
        daysUntilRenewal: 0,
        action: "skipped_inactive",
      });
      skipped++;
      continue;
    }

    const effective = effectiveRenewalDate(sub, today);
    const days = daysBetween(today, effective);

    // Not in alert window yet.
    if (days < 0 || days > sub.alertDaysBefore) {
      details.push({
        subscriptionId: sub.id,
        name: sub.name,
        effectiveNextRenewalDate: effective,
        daysUntilRenewal: days,
        action: "skipped_outside_window",
      });
      skipped++;
      continue;
    }

    const dedupeKey = `renewal:${sub.id}:${effective}`;

    if (dryRun) {
      // Check whether a notification already exists without inserting.
      const existing = await db.query.notifications.findFirst({
        where: and(
          eq(notifications.userId, userId),
          eq(notifications.dedupeKey, dedupeKey)
        ),
        columns: { id: true },
      });

      if (existing) {
        details.push({
          subscriptionId: sub.id,
          name: sub.name,
          effectiveNextRenewalDate: effective,
          daysUntilRenewal: days,
          action: "skipped_already_alerted",
          notificationId: existing.id,
        });
        skipped++;
      } else {
        details.push({
          subscriptionId: sub.id,
          name: sub.name,
          effectiveNextRenewalDate: effective,
          daysUntilRenewal: days,
          action: "created",
        });
        created++;
      }
      continue;
    }

    // Live run — attempt insert (idempotent via dedupeKey).
    const formattedAmount = `${sub.amount} ${sub.currency}`;
    const dayWord = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;

    const inserted = await db
      .insert(notifications)
      .values({
        userId,
        channel: "both",
        category: "renewal",
        entityType: "subscription",
        entityId: sub.id,
        dedupeKey,
        title: `Upcoming renewal: ${sub.name}`,
        body: `${sub.name} renews ${dayWord} for ${formattedAmount}.`,
        status: "pending",
      })
      .onConflictDoNothing()
      .returning({ id: notifications.id });

    if (inserted.length > 0) {
      await db
        .update(subscriptions)
        .set({ lastAlertSentAt: new Date(), updatedAt: new Date() })
        .where(eq(subscriptions.id, sub.id));

      details.push({
        subscriptionId: sub.id,
        name: sub.name,
        effectiveNextRenewalDate: effective,
        daysUntilRenewal: days,
        action: "created",
        notificationId: inserted[0].id,
      });
      created++;
    } else {
      details.push({
        subscriptionId: sub.id,
        name: sub.name,
        effectiveNextRenewalDate: effective,
        daysUntilRenewal: days,
        action: "skipped_already_alerted",
      });
      skipped++;
    }
  }

  return {
    scannedAt: new Date().toISOString(),
    dryRun,
    scanned: rows.length,
    created,
    skipped,
    details,
  };
};

// ============================================================================
// SKIP CYCLE (advance without recording a transaction)
// ============================================================================

export type SkipCycleResult = {
  subscription: TSelectSubscription;
  previousRenewalDate: string;
  newRenewalDate: string;
  message: string;
};

/**
 * Advances the renewal date by one cycle WITHOUT recording an expense.
 * Useful for:
 *   - "I paid this month manually but don't want a ledger entry"
 *   - "Pausing one cycle"
 *   - "This is my last payment — advance once, then deactivate"
 *
 * Does NOT create a transaction. Does NOT touch money_transactions.
 * Resets lastAlertSentAt so the next cycle can alert.
 */
export const skipCycleService = async (
  userId: string,
  subscriptionId: string,
  input: TSkipCycle
): Promise<SkipCycleResult> => {
  const sub = await assertSubscriptionOwnership(userId, subscriptionId);

  if (!sub.isActive) {
    throw new RecurringServiceError(
      "This bill is inactive. Reactivate it before skipping a cycle.",
      "SUBSCRIPTION_INACTIVE",
      409
    );
  }

  if (sub.billingCycle === "one_time") {
    throw new RecurringServiceError(
      "One-time bills can't be skipped — they don't have a cycle. Delete or mark inactive instead.",
      "INVALID_INPUT",
      400
    );
  }

  const today = todayDateString();
  const currentEffective = effectiveRenewalDate(sub, today);
  const newRenewalDate = advanceByBillingCycle(
    currentEffective,
    sub.billingCycle
  );

  // Append trace to notes (no dedicated column exists).
  const traceDate = today;
  const trace = `Skipped cycle on ${traceDate}${
    input.reason ? ` — ${input.reason}` : ""
  }`;

  const updatedNotes = sub.notes
    ? `${sub.notes}\n${trace}`
    : trace;

  const [updated] = await db
    .update(subscriptions)
    .set({
      nextRenewalDate: newRenewalDate,
      lastAlertSentAt: null, // allow alerting the next cycle
      notes: updatedNotes,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.id, subscriptionId))
    .returning();

  return {
    subscription: updated,
    previousRenewalDate: currentEffective,
    newRenewalDate,
    message: `Cycle skipped. Next renewal: ${newRenewalDate}.`,
  };
};

// ============================================================================
// TOGGLE AUTO-RENEW
// ============================================================================

export const toggleAutoRenewService = async (
  userId: string,
  subscriptionId: string,
  input: TToggleAutoRenew
): Promise<TSelectSubscription> => {
  await assertSubscriptionOwnership(userId, subscriptionId);

  const [updated] = await db
    .update(subscriptions)
    .set({ autoRenew: input.autoRenew, updatedAt: new Date() })
    .where(eq(subscriptions.id, subscriptionId))
    .returning();

  return updated;
};