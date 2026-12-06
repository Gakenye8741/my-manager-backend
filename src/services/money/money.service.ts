import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  isNull,
  like,
  lte,
  ne,
  or,
  sql,
  sum,
} from "drizzle-orm";

import db from "../../drizzle/db";
import {
  TSelectClient,
  TSelectInvoice,
  TSelectMoneyTransaction,
  TSelectSavingsBucket,
  TSelectSubscription,
  clients,
  invoices,
  moneyTransactions,
  savingsBuckets,
  subscriptions,
} from "../../drizzle/schema";

import type {
  TCreateClient,
  TCreateInvoice,
  TCreateSavingsBucket,
  TCreateSubscription,
  TCreateTransaction,
  TListClientsQuery,
  TListInvoicesQuery,
  TListSubscriptionsQuery,
  TListTransactionsQuery,
  TPaySubscription,
  TRecordPayment,
  TSavingsMovement,
  TUpdateClient,
  TUpdateInvoice,
  TUpdateSavingsBucket,
  TUpdateSubscription,
} from "../../validators/money.validator";

// ============================================================================
// CONSTANTS
// ============================================================================

const DEFAULT_CLIENTS_LIMIT = 100;
const DEFAULT_INVOICES_LIMIT = 100;
const DEFAULT_TRANSACTIONS_LIMIT = 200;
const DEFAULT_UPCOMING_DAYS = 30;

// ============================================================================
// ERRORS
// ============================================================================

export type MoneyErrorCode =
  | "CLIENT_NOT_FOUND"
  | "CLIENT_HAS_INVOICES"
  | "INVOICE_NOT_FOUND"
  | "INVOICE_NOT_EDITABLE"
  | "INVOICE_NOT_DELETABLE"
  | "INVOICE_ALREADY_PAID"
  | "INVOICE_ALREADY_CANCELLED"
  | "INVOICE_NOT_SENDABLE"
  | "INVOICE_NUMBER_CONFLICT"
  | "OVERPAYMENT"
  | "INVALID_STATUS_TRANSITION"
  | "SUBSCRIPTION_NOT_FOUND"
  | "BUCKET_NOT_FOUND"
  | "BUCKET_INSUFFICIENT_FUNDS"
  | "TRANSACTION_NOT_FOUND"
  | "TRANSACTION_NOT_DELETABLE"
  | "INVALID_INPUT";

export class MoneyServiceError extends Error {
  public readonly code: MoneyErrorCode;
  public readonly status: number;

  constructor(message: string, code: MoneyErrorCode, status = 400) {
    super(message);
    this.name = "MoneyServiceError";
    this.code = code;
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ============================================================================
// HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

const monthBounds = (
  fromDate?: string,
  toDate?: string
): { from: string; to: string } => {
  const today = todayDateString();
  if (fromDate && toDate) return { from: fromDate, to: toDate };
  // default: current month
  const d = new Date(`${today}T00:00:00.000Z`);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  const first = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  const last = new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
  return { from: fromDate ?? first, to: toDate ?? last };
};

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
  return dateStr; // one_time does not advance
};

const daysBetween = (fromDate: string, toDate: string): number => {
  const from = new Date(`${fromDate}T00:00:00.000Z`).getTime();
  const to = new Date(`${toDate}T00:00:00.000Z`).getTime();
  return Math.round((to - from) / (24 * 60 * 60 * 1000));
};

const isUniqueViolation = (err: unknown): boolean => {
  const e = err as { code?: string; cause?: { code?: string } };
  return (e?.code ?? e?.cause?.code) === "23505";
};

const isForeignKeyViolation = (err: unknown): boolean => {
  const e = err as { code?: string; cause?: { code?: string } };
  return (e?.code ?? e?.cause?.code) === "23503";
};

// ============================================================================
// OWNERSHIP ASSERTIONS
// ============================================================================

const assertClientOwnership = async (
  userId: string,
  clientId: string
): Promise<TSelectClient> => {
  const client = await db.query.clients.findFirst({
    where: and(eq(clients.id, clientId), eq(clients.userId, userId)),
  });
  if (!client) {
    throw new MoneyServiceError(
      "Client not found.",
      "CLIENT_NOT_FOUND",
      404
    );
  }
  return client;
};

const assertInvoiceOwnership = async (
  userId: string,
  invoiceId: string
): Promise<TSelectInvoice> => {
  const invoice = await db.query.invoices.findFirst({
    where: and(eq(invoices.id, invoiceId), eq(invoices.userId, userId)),
  });
  if (!invoice) {
    throw new MoneyServiceError(
      "Invoice not found.",
      "INVOICE_NOT_FOUND",
      404
    );
  }
  return invoice;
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
    throw new MoneyServiceError(
      "Bill not found.",
      "SUBSCRIPTION_NOT_FOUND",
      404
    );
  }
  return sub;
};

const assertBucketOwnership = async (
  userId: string,
  bucketId: string
): Promise<TSelectSavingsBucket> => {
  const bucket = await db.query.savingsBuckets.findFirst({
    where: and(
      eq(savingsBuckets.id, bucketId),
      eq(savingsBuckets.userId, userId)
    ),
  });
  if (!bucket) {
    throw new MoneyServiceError(
      "Savings bucket not found.",
      "BUCKET_NOT_FOUND",
      404
    );
  }
  return bucket;
};

// ============================================================================
// INVOICE NUMBER GENERATION
// ============================================================================

const generateInvoiceNumber = async (
  userId: string,
  issuedDate: string
): Promise<string> => {
  const month = issuedDate.slice(0, 7).replace("-", ""); // "202612"
  const prefix = `INV-${month}-`;

  const existing = await db.query.invoices.findMany({
    where: and(
      eq(invoices.userId, userId),
      like(invoices.invoiceNumber, `${prefix}%`)
    ),
    columns: { invoiceNumber: true },
    orderBy: [desc(invoices.invoiceNumber)],
    limit: 1,
  });

  let nextSeq = 1;
  if (existing.length > 0) {
    const parsed = parseInt(existing[0].invoiceNumber.replace(prefix, ""), 10);
    if (!isNaN(parsed)) nextSeq = parsed + 1;
  }
  return `${prefix}${String(nextSeq).padStart(4, "0")}`;
};

export const previewNextInvoiceNumberService = async (
  userId: string,
  issuedDate?: string
): Promise<{ invoiceNumber: string; issuedDate: string }> => {
  const date = issuedDate ?? todayDateString();
  const invoiceNumber = await generateInvoiceNumber(userId, date);
  return { invoiceNumber, issuedDate: date };
};

// ============================================================================
// CLIENTS
// ============================================================================

export const createClientService = async (
  userId: string,
  input: TCreateClient
): Promise<TSelectClient> => {
  const [created] = await db
    .insert(clients)
    .values({
      userId,
      name: input.name,
      company: input.company ?? null,
      email: input.email ?? null,
      phone: input.phone ?? null,
      currency: input.currency ?? "KES",
      notes: input.notes ?? null,
    })
    .returning();
  return created;
};

export const listClientsService = async (
  userId: string,
  query: TListClientsQuery
): Promise<
  Array<TSelectClient & { invoiceCount: number; outstandingTotal: string }>
> => {
  const conditions = [eq(clients.userId, userId)];
  if (query.search) {
    const s = `%${query.search}%`;
    conditions.push(
      or(
        sql`${clients.name} ILIKE ${s}`,
        sql`${clients.company} ILIKE ${s}`,
        sql`${clients.email} ILIKE ${s}`
      ) as any
    );
  }

  const rows = await db.query.clients.findMany({
    where: and(...conditions),
    orderBy: [asc(clients.name)],
    limit: query.limit ?? DEFAULT_CLIENTS_LIMIT,
  });

  if (rows.length === 0) return [];

  const clientIds = rows.map((c) => c.id);

  const invoiceStats = await db
    .select({
      clientId: invoices.clientId,
      invoiceCount: count(),
      outstandingTotal: sql<string>`COALESCE(SUM(${invoices.amount} - ${invoices.amountPaid}), 0)::text`,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        sql`${invoices.clientId} = ANY(${sql.raw(`ARRAY[${clientIds.map((id) => `'${id}'::uuid`).join(",")}]`)})`,
        or(
          eq(invoices.status, "sent"),
          eq(invoices.status, "overdue")
        )
      )
    )
    .groupBy(invoices.clientId);

  const statMap = new Map(
    invoiceStats.map((s) => [s.clientId, s])
  );

  return rows.map((c) => {
    const stat = statMap.get(c.id);
    return {
      ...c,
      invoiceCount: stat?.invoiceCount ?? 0,
      outstandingTotal: stat?.outstandingTotal ?? "0.00",
    };
  });
};

export const getClientByIdService = async (
  userId: string,
  clientId: string
): Promise<
  TSelectClient & {
    invoiceCount: number;
    outstandingTotal: string;
    recentInvoices: TSelectInvoice[];
  }
> => {
  const client = await assertClientOwnership(userId, clientId);

  const recentInvoices = await db.query.invoices.findMany({
    where: and(
      eq(invoices.userId, userId),
      eq(invoices.clientId, clientId)
    ),
    orderBy: [desc(invoices.issuedDate)],
    limit: 5,
  });

  const [stats] = await db
    .select({
      invoiceCount: count(),
      outstandingTotal: sql<string>`COALESCE(SUM(${invoices.amount} - ${invoices.amountPaid}), 0)::text`,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        eq(invoices.clientId, clientId),
        or(
          eq(invoices.status, "sent"),
          eq(invoices.status, "overdue")
        )
      )
    );

  return {
    ...client,
    invoiceCount: stats?.invoiceCount ?? 0,
    outstandingTotal: stats?.outstandingTotal ?? "0.00",
    recentInvoices,
  };
};

export const updateClientService = async (
  userId: string,
  clientId: string,
  patch: TUpdateClient
): Promise<TSelectClient> => {
  await assertClientOwnership(userId, clientId);

  const [updated] = await db
    .update(clients)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(clients.id, clientId))
    .returning();
  return updated;
};

export const deleteClientService = async (
  userId: string,
  clientId: string
): Promise<void> => {
  await assertClientOwnership(userId, clientId);

  try {
    await db.delete(clients).where(eq(clients.id, clientId));
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      throw new MoneyServiceError(
        "Cannot delete this client — they still have invoices. Delete or reassign those invoices first.",
        "CLIENT_HAS_INVOICES",
        409
      );
    }
    throw err;
  }
};

// ============================================================================
// INVOICES
// ============================================================================

export const createInvoiceService = async (
  userId: string,
  input: TCreateInvoice
): Promise<TSelectInvoice> => {
  await assertClientOwnership(userId, input.clientId);

  const issuedDate = input.issuedDate ?? todayDateString();
  if (input.dueDate < issuedDate) {
    throw new MoneyServiceError(
      "Due date cannot be before the issue date.",
      "INVALID_INPUT",
      400
    );
  }

  const userProvidedNumber = !!input.invoiceNumber;
  const initialStatus = input.status ?? "draft";

  // Retry loop for auto-generated invoice numbers (unique constraint).
  const maxAttempts = userProvidedNumber ? 1 : 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const invoiceNumber =
      input.invoiceNumber ?? (await generateInvoiceNumber(userId, issuedDate));

    try {
      const [created] = await db
        .insert(invoices)
        .values({
          userId,
          clientId: input.clientId,
          invoiceNumber,
          title: input.title,
          amount: input.amount,
          currency: input.currency ?? "KES",
          status: initialStatus,
          gateway: input.gateway ?? null,
          paymentReference: input.paymentLink ?? null,
          issuedDate,
          dueDate: input.dueDate,
          amountPaid: "0.00",
        })
        .returning();
      return created;
    } catch (err) {
      if (isUniqueViolation(err)) {
        if (userProvidedNumber) {
          throw new MoneyServiceError(
            `Invoice number "${invoiceNumber}" is already in use.`,
            "INVOICE_NUMBER_CONFLICT",
            409
          );
        }
        if (attempt < maxAttempts) continue;
      }
      throw err;
    }
  }

  throw new MoneyServiceError(
    "Could not allocate an invoice number. Try again.",
    "INVOICE_NUMBER_CONFLICT",
    500
  );
};

export type InvoiceWithClient = TSelectInvoice & {
  client: Pick<TSelectClient, "id" | "name" | "company" | "email">;
  isOverdue: boolean;
  remainingAmount: string;
  message?: string;
};

export const listInvoicesService = async (
  userId: string,
  query: TListInvoicesQuery
): Promise<InvoiceWithClient[]> => {
  const conditions = [eq(invoices.userId, userId)];
  if (query.status) conditions.push(eq(invoices.status, query.status));
  if (query.clientId) conditions.push(eq(invoices.clientId, query.clientId));
  if (query.from) conditions.push(gte(invoices.issuedDate, query.from));
  if (query.to) conditions.push(lte(invoices.issuedDate, query.to));

  const today = todayDateString();
  if (query.overdueOnly === "true") {
    conditions.push(eq(invoices.status, "sent"));
    conditions.push(sql`${invoices.dueDate} < ${today}`);
  }

  const rows = await db.query.invoices.findMany({
    where: and(...conditions),
    orderBy: [desc(invoices.issuedDate), desc(invoices.createdAt)],
    limit: query.limit ?? DEFAULT_INVOICES_LIMIT,
    with: {
      client: {
        columns: { id: true, name: true, company: true, email: true },
      },
    },
  });

  return rows.map((row) => {
    const { client, ...invoice } = row;
    const amountNum = parseFloat(invoice.amount);
    const paidNum = parseFloat(invoice.amountPaid);
    const remainingNum = Math.max(0, amountNum - paidNum);
    const isOverdue =
      invoice.status === "sent" &&
      invoice.dueDate < today &&
      remainingNum > 0;

    return {
      ...invoice,
      client: client!,
      isOverdue,
      remainingAmount: remainingNum.toFixed(2),
    };
  });
};

export const getInvoiceByIdService = async (
  userId: string,
  invoiceId: string
): Promise<
  TSelectInvoice & {
    client: TSelectClient;
    isOverdue: boolean;
    remainingAmount: string;
    payments: TSelectMoneyTransaction[];
  }
> => {
  const invoice = await assertInvoiceOwnership(userId, invoiceId);
  const client = await assertClientOwnership(userId, invoice.clientId);

  const payments = await db.query.moneyTransactions.findMany({
    where: and(
      eq(moneyTransactions.userId, userId),
      eq(moneyTransactions.invoiceId, invoiceId),
      eq(moneyTransactions.type, "income")
    ),
    orderBy: [desc(moneyTransactions.transactionDate)],
  });

  const today = todayDateString();
  const amountNum = parseFloat(invoice.amount);
  const paidNum = parseFloat(invoice.amountPaid);
  const remainingNum = Math.max(0, amountNum - paidNum);
  const isOverdue =
    invoice.status === "sent" &&
    invoice.dueDate < today &&
    remainingNum > 0;

  return {
    ...invoice,
    client,
    isOverdue,
    remainingAmount: remainingNum.toFixed(2),
    payments,
  };
};

export const updateInvoiceService = async (
  userId: string,
  invoiceId: string,
  patch: TUpdateInvoice
): Promise<TSelectInvoice> => {
  const invoice = await assertInvoiceOwnership(userId, invoiceId);

  if (invoice.status === "paid" || invoice.status === "cancelled") {
    throw new MoneyServiceError(
      `Cannot edit a ${invoice.status} invoice.`,
      "INVOICE_NOT_EDITABLE",
      409
    );
  }

  const updateData: Partial<typeof invoices.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (patch.title !== undefined) updateData.title = patch.title;
  if (patch.currency !== undefined) updateData.currency = patch.currency;
  if (patch.dueDate !== undefined) updateData.dueDate = patch.dueDate;
  if (patch.issuedDate !== undefined) updateData.issuedDate = patch.issuedDate;
  if (patch.gateway !== undefined) updateData.gateway = patch.gateway;
  if (patch.paymentLink !== undefined) {
    updateData.paymentReference = patch.paymentLink;
  }
  if (patch.amount !== undefined) {
    // Cannot reduce amount below what's already paid.
    const paidNum = parseFloat(invoice.amountPaid);
    if (parseFloat(patch.amount) < paidNum) {
      throw new MoneyServiceError(
        `Amount cannot be less than already-paid amount (${invoice.amountPaid}).`,
        "INVALID_INPUT",
        400
      );
    }
    updateData.amount = patch.amount;
  }

  // Keep dueDate >= issuedDate invariant.
  const newIssued = updateData.issuedDate ?? invoice.issuedDate;
  const newDue = updateData.dueDate ?? invoice.dueDate;
  if (newDue < newIssued) {
    throw new MoneyServiceError(
      "Due date cannot be before the issue date.",
      "INVALID_INPUT",
      400
    );
  }

  const [updated] = await db
    .update(invoices)
    .set(updateData)
    .where(eq(invoices.id, invoiceId))
    .returning();
  return updated;
};

export const deleteInvoiceService = async (
  userId: string,
  invoiceId: string
): Promise<void> => {
  const invoice = await assertInvoiceOwnership(userId, invoiceId);

  if (invoice.status !== "draft") {
    throw new MoneyServiceError(
      "Only draft invoices can be deleted. Cancel a sent invoice instead.",
      "INVOICE_NOT_DELETABLE",
      409
    );
  }
  if (parseFloat(invoice.amountPaid) > 0) {
    throw new MoneyServiceError(
      "Cannot delete an invoice with recorded payments.",
      "INVOICE_NOT_DELETABLE",
      409
    );
  }

  await db.delete(invoices).where(eq(invoices.id, invoiceId));
};

export const sendInvoiceService = async (
  userId: string,
  invoiceId: string
): Promise<TSelectInvoice> => {
  const invoice = await assertInvoiceOwnership(userId, invoiceId);

  if (invoice.status !== "draft") {
    throw new MoneyServiceError(
      `Cannot send an invoice that is already ${invoice.status}.`,
      "INVOICE_NOT_SENDABLE",
      409
    );
  }

  const [updated] = await db
    .update(invoices)
    .set({
      status: "sent",
      issuedDate:
        invoice.issuedDate ?? todayDateString(),
      updatedAt: new Date(),
    })
    .where(eq(invoices.id, invoiceId))
    .returning();
  return updated;
};

export const cancelInvoiceService = async (
  userId: string,
  invoiceId: string
): Promise<TSelectInvoice> => {
  const invoice = await assertInvoiceOwnership(userId, invoiceId);

  if (invoice.status === "paid") {
    throw new MoneyServiceError(
      "Cannot cancel a paid invoice.",
      "INVOICE_ALREADY_PAID",
      409
    );
  }
  if (invoice.status === "cancelled") {
    throw new MoneyServiceError(
      "Invoice is already cancelled.",
      "INVOICE_ALREADY_CANCELLED",
      409
    );
  }
  if (parseFloat(invoice.amountPaid) > 0) {
    throw new MoneyServiceError(
      "Cannot cancel an invoice with recorded payments.",
      "INVALID_STATUS_TRANSITION",
      409
    );
  }

  const [updated] = await db
    .update(invoices)
    .set({ status: "cancelled", updatedAt: new Date() })
    .where(eq(invoices.id, invoiceId))
    .returning();
  return updated;
};

export const recordPaymentService = async (
  userId: string,
  invoiceId: string,
  input: TRecordPayment
): Promise<{
  invoice: TSelectInvoice;
  transaction: TSelectMoneyTransaction;
  fullyPaid: boolean;
}> => {
  const invoice = await assertInvoiceOwnership(userId, invoiceId);

  if (invoice.status === "draft") {
    throw new MoneyServiceError(
      "Cannot record payment on a draft invoice. Send it first.",
      "INVALID_STATUS_TRANSITION",
      409
    );
  }
  if (invoice.status === "cancelled") {
    throw new MoneyServiceError(
      "Cannot record payment on a cancelled invoice.",
      "INVALID_STATUS_TRANSITION",
      409
    );
  }

  const amountNum = parseFloat(invoice.amount);
  const paidNum = parseFloat(invoice.amountPaid);
  const remainingNum = Math.max(0, amountNum - paidNum);

  if (remainingNum <= 0) {
    throw new MoneyServiceError(
      "Invoice is already fully paid.",
      "INVOICE_ALREADY_PAID",
      409
    );
  }

  const paymentAmountStr = input.amount ?? remainingNum.toFixed(2);
  const paymentAmountNum = parseFloat(paymentAmountStr);

  if (paymentAmountNum > remainingNum + 0.005) {
    throw new MoneyServiceError(
      `Payment (${paymentAmountStr}) exceeds the remaining balance (${remainingNum.toFixed(2)}).`,
      "OVERPAYMENT",
      400
    );
  }

  const paidAtDate = input.paidAt ? new Date(input.paidAt) : new Date();
  const paidAtStr = paidAtDate.toISOString().slice(0, 10);
  const newPaidNum = paidNum + paymentAmountNum;
  const fullyPaid = newPaidNum >= amountNum - 0.005;

  const result = await db.transaction(async (tx) => {
    const [txn] = await tx
      .insert(moneyTransactions)
      .values({
        userId,
        invoiceId,
        type: "income",
        incomeSource: "freelance",
        categoryLabel: invoice.title,
        description:
          input.description ??
          `Payment for ${invoice.invoiceNumber}`,
        amount: paymentAmountStr,
        currency: invoice.currency,
        gateway: input.gateway ?? invoice.gateway ?? null,
        externalRef: input.reference ?? null,
        transactionDate: paidAtStr,
      })
      .returning();

    const [updatedInvoice] = await tx
      .update(invoices)
      .set({
        amountPaid: newPaidNum.toFixed(2),
        status: fullyPaid ? "paid" : "sent",
        paidAt: fullyPaid ? paidAtDate : null,
        paymentReference: input.reference ?? invoice.paymentReference,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, invoiceId))
      .returning();

    return { transaction: txn, invoice: updatedInvoice };
  });

  return {
    invoice: result.invoice,
    transaction: result.transaction,
    fullyPaid,
  };
};

// ============================================================================
// SUBSCRIPTIONS (BILLS)
// ============================================================================

export type SubscriptionView = TSelectSubscription & {
  daysUntilRenewal: number;
  effectiveNextRenewalDate: string;
};

export const createSubscriptionService = async (
  userId: string,
  input: TCreateSubscription
): Promise<TSelectSubscription> => {
  const [created] = await db
    .insert(subscriptions)
    .values({
      userId,
      name: input.name,
      provider: input.provider ?? null,
      amount: input.amount,
      currency: input.currency ?? "KES",
      billingCycle: input.billingCycle ?? "monthly",
      nextRenewalDate: input.nextRenewalDate,
      alertDaysBefore: input.alertDaysBefore ?? 3,
      autoRenew: input.autoRenew ?? true,
      isActive: input.isActive ?? true,
      notes: input.notes ?? null,
    })
    .returning();
  return created;
};

export const listSubscriptionsService = async (
  userId: string,
  query: TListSubscriptionsQuery
): Promise<SubscriptionView[]> => {
  const conditions = [eq(subscriptions.userId, userId)];
  if (query.activeOnly === "true") {
    conditions.push(eq(subscriptions.isActive, true));
  }

  const rows = await db.query.subscriptions.findMany({
    where: and(...conditions),
    orderBy: [asc(subscriptions.nextRenewalDate)],
  });

  const today = todayDateString();
  const upcoming = query.upcomingDays;

  return rows
    .map((row) => {
      // Compute the effective next renewal date: advance by cycles until
      // it's in the future (handles missed renewals gracefully).
      let effective = row.nextRenewalDate;
      let safety = 0;
      while (effective < today && safety < 100) {
        const next = advanceByBillingCycle(effective, row.billingCycle);
        if (next === effective) break; // one_time — can't advance
        effective = next;
        safety++;
      }

      return {
        ...row,
        effectiveNextRenewalDate: effective,
        daysUntilRenewal: daysBetween(today, effective),
      };
    })
    .filter((row) => {
      if (upcoming === undefined) return true;
      return row.daysUntilRenewal <= upcoming;
    });
};

export const getSubscriptionByIdService = async (
  userId: string,
  subscriptionId: string
): Promise<SubscriptionView> => {
  const sub = await assertSubscriptionOwnership(userId, subscriptionId);
  const today = todayDateString();

  let effective = sub.nextRenewalDate;
  let safety = 0;
  while (effective < today && safety < 100) {
    const next = advanceByBillingCycle(effective, sub.billingCycle);
    if (next === effective) break;
    effective = next;
    safety++;
  }

  return {
    ...sub,
    effectiveNextRenewalDate: effective,
    daysUntilRenewal: daysBetween(today, effective),
  };
};

export const updateSubscriptionService = async (
  userId: string,
  subscriptionId: string,
  patch: TUpdateSubscription
): Promise<TSelectSubscription> => {
  await assertSubscriptionOwnership(userId, subscriptionId);

  const [updated] = await db
    .update(subscriptions)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(subscriptions.id, subscriptionId))
    .returning();
  return updated;
};

export const deleteSubscriptionService = async (
  userId: string,
  subscriptionId: string
): Promise<void> => {
  await assertSubscriptionOwnership(userId, subscriptionId);
  await db
    .delete(subscriptions)
    .where(eq(subscriptions.id, subscriptionId));
};

export const paySubscriptionService = async (
  userId: string,
  subscriptionId: string,
  input: TPaySubscription
): Promise<{
  subscription: TSelectSubscription;
  transaction: TSelectMoneyTransaction;
}> => {
  const sub = await assertSubscriptionOwnership(userId, subscriptionId);

  if (!sub.isActive) {
    throw new MoneyServiceError(
      "This bill is inactive. Reactivate it before paying.",
      "INVALID_INPUT",
      409
    );
  }

  const paidAtDate = input.paidAt ? new Date(input.paidAt) : new Date();
  const paidAtStr = paidAtDate.toISOString().slice(0, 10);

  const newRenewal =
    sub.billingCycle === "one_time"
      ? sub.nextRenewalDate
      : advanceByBillingCycle(
          sub.nextRenewalDate < paidAtStr
            ? paidAtStr
            : sub.nextRenewalDate,
          sub.billingCycle
        );

  const result = await db.transaction(async (tx) => {
    const [txn] = await tx
      .insert(moneyTransactions)
      .values({
        userId,
        type: "expense",
        categoryLabel: sub.name,
        description:
          input.note ?? `Bill payment — ${sub.name}`,
        amount: sub.amount,
        currency: sub.currency,
        gateway: input.gateway ?? null,
        externalRef: input.reference ?? null,
        transactionDate: paidAtStr,
      })
      .returning();

    const [updatedSub] = await tx
      .update(subscriptions)
      .set({
        nextRenewalDate: newRenewal,
        lastAlertSentAt: null, // reset so next cycle can alert
        updatedAt: new Date(),
      })
      .where(eq(subscriptions.id, subscriptionId))
      .returning();

    return { transaction: txn, subscription: updatedSub };
  });

  return result;
};

// ============================================================================
// SAVINGS BUCKETS
// ============================================================================

export type SavingsBucketView = TSelectSavingsBucket & {
  progressPercent: number;
  remainingAmount: string;
};

const enrichBucket = (b: TSelectSavingsBucket): SavingsBucketView => {
  const target = parseFloat(b.targetAmount);
  const current = parseFloat(b.currentAmount);
  const pct = target > 0 ? Math.min(100, (current / target) * 100) : 0;
  const remaining = Math.max(0, target - current).toFixed(2);
  return {
    ...b,
    progressPercent: Math.round(pct * 100) / 100,
    remainingAmount: remaining,
  };
};

export const createSavingsBucketService = async (
  userId: string,
  input: TCreateSavingsBucket
): Promise<SavingsBucketView> => {
  const [created] = await db
    .insert(savingsBuckets)
    .values({
      userId,
      name: input.name,
      targetAmount: input.targetAmount,
      currentAmount: "0.00",
      currency: input.currency ?? "KES",
      targetDate: input.targetDate ?? null,
    })
    .returning();
  return enrichBucket(created);
};

export const listSavingsBucketsService = async (
  userId: string
): Promise<SavingsBucketView[]> => {
  const rows = await db.query.savingsBuckets.findMany({
    where: eq(savingsBuckets.userId, userId),
    orderBy: [asc(savingsBuckets.name)],
  });
  return rows.map(enrichBucket);
};

export const getSavingsBucketByIdService = async (
  userId: string,
  bucketId: string
): Promise<
  SavingsBucketView & { movements: TSelectMoneyTransaction[] }
> => {
  const bucket = await assertBucketOwnership(userId, bucketId);

  const movements = await db.query.moneyTransactions.findMany({
    where: and(
      eq(moneyTransactions.userId, userId),
      eq(moneyTransactions.savingsBucketId, bucketId),
      eq(moneyTransactions.type, "transfer")
    ),
    orderBy: [desc(moneyTransactions.transactionDate)],
    limit: 50,
  });

  return { ...enrichBucket(bucket), movements };
};

export const updateSavingsBucketService = async (
  userId: string,
  bucketId: string,
  patch: TUpdateSavingsBucket
): Promise<SavingsBucketView> => {
  await assertBucketOwnership(userId, bucketId);

  const [updated] = await db
    .update(savingsBuckets)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(savingsBuckets.id, bucketId))
    .returning();
  return enrichBucket(updated);
};

export const deleteSavingsBucketService = async (
  userId: string,
  bucketId: string
): Promise<void> => {
  await assertBucketOwnership(userId, bucketId);
  // money_transactions.savings_bucket_id has onDelete: "set null",
  // so movements are preserved (just lose the bucket link).
  await db.delete(savingsBuckets).where(eq(savingsBuckets.id, bucketId));
};

/**
 * Deposit into a bucket: increment currentAmount and create a
 * transfer transaction (for audit history).
 */
export const depositToBucketService = async (
  userId: string,
  bucketId: string,
  input: TSavingsMovement
): Promise<{
  bucket: SavingsBucketView;
  transaction: TSelectMoneyTransaction;
}> => {
  const bucket = await assertBucketOwnership(userId, bucketId);
  const occurredAt = input.occurredAt ?? todayDateString();

  const result = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(savingsBuckets)
      .set({
        currentAmount: sql`${savingsBuckets.currentAmount} + ${input.amount}::numeric`,
        updatedAt: new Date(),
      })
      .where(eq(savingsBuckets.id, bucketId))
      .returning();

    const [txn] = await tx
      .insert(moneyTransactions)
      .values({
        userId,
        savingsBucketId: bucketId,
        type: "transfer",
        categoryLabel: "Savings deposit",
        description:
          input.description ?? `Deposit to ${bucket.name}`,
        amount: input.amount,
        currency: bucket.currency,
        transactionDate: occurredAt,
      })
      .returning();

    return { bucket: updated, transaction: txn };
  });

  return {
    bucket: enrichBucket(result.bucket),
    transaction: result.transaction,
  };
};

/**
 * Withdraw from a bucket: reject if currentAmount would go below zero.
 */
export const withdrawFromBucketService = async (
  userId: string,
  bucketId: string,
  input: TSavingsMovement
): Promise<{
  bucket: SavingsBucketView;
  transaction: TSelectMoneyTransaction;
}> => {
  const bucket = await assertBucketOwnership(userId, bucketId);
  const currentNum = parseFloat(bucket.currentAmount);
  const withdrawNum = parseFloat(input.amount);

  if (withdrawNum > currentNum + 0.005) {
    throw new MoneyServiceError(
      `Withdrawal (${input.amount}) exceeds balance (${bucket.currentAmount}).`,
      "BUCKET_INSUFFICIENT_FUNDS",
      400
    );
  }

  const occurredAt = input.occurredAt ?? todayDateString();

  const result = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(savingsBuckets)
      .set({
        currentAmount: sql`${savingsBuckets.currentAmount} - ${input.amount}::numeric`,
        updatedAt: new Date(),
      })
      .where(eq(savingsBuckets.id, bucketId))
      .returning();

    const [txn] = await tx
      .insert(moneyTransactions)
      .values({
        userId,
        savingsBucketId: bucketId,
        type: "transfer",
        categoryLabel: "Savings withdrawal",
        description:
          input.description ?? `Withdrawal from ${bucket.name}`,
        amount: input.amount,
        currency: bucket.currency,
        transactionDate: occurredAt,
      })
      .returning();

    return { bucket: updated, transaction: txn };
  });

  return {
    bucket: enrichBucket(result.bucket),
    transaction: result.transaction,
  };
};

// ============================================================================
// TRANSACTIONS
// ============================================================================

export const createTransactionService = async (
  userId: string,
  input: TCreateTransaction
): Promise<TSelectMoneyTransaction> => {
  // Ownership checks for references.
  if (input.invoiceId) {
    await assertInvoiceOwnership(userId, input.invoiceId);
  }
  if (input.savingsBucketId) {
    await assertBucketOwnership(userId, input.savingsBucketId);
  }

  // For "transfer", savingsBucketId must be set (validator enforces).
  // Direction is inferred from categoryLabel — but for direct API use,
  // we accept it as-is and let the caller be explicit. Transfers from
  // the deposit/withdraw endpoints always have a clear label.

  const [created] = await db
    .insert(moneyTransactions)
    .values({
      userId,
      type: input.type,
      incomeSource:
        input.type === "income" ? input.incomeSource ?? null : null,
      categoryLabel: input.categoryLabel,
      description: input.description ?? null,
      amount: input.amount,
      currency: input.currency ?? "KES",
      gateway: input.gateway ?? null,
      externalRef: input.externalRef ?? null,
      invoiceId: input.invoiceId ?? null,
      savingsBucketId: input.savingsBucketId ?? null,
      transactionDate: input.transactionDate ?? todayDateString(),
    })
    .returning();
  return created;
};

export const listTransactionsService = async (
  userId: string,
  query: TListTransactionsQuery
): Promise<TSelectMoneyTransaction[]> => {
  const conditions = [eq(moneyTransactions.userId, userId)];
  if (query.type) conditions.push(eq(moneyTransactions.type, query.type));
  if (query.from)
    conditions.push(gte(moneyTransactions.transactionDate, query.from));
  if (query.to)
    conditions.push(lte(moneyTransactions.transactionDate, query.to));
  if (query.invoiceId)
    conditions.push(eq(moneyTransactions.invoiceId, query.invoiceId));
  if (query.savingsBucketId)
    conditions.push(
      eq(moneyTransactions.savingsBucketId, query.savingsBucketId)
    );

  return db.query.moneyTransactions.findMany({
    where: and(...conditions),
    orderBy: [desc(moneyTransactions.transactionDate), desc(moneyTransactions.createdAt)],
    limit: query.limit ?? DEFAULT_TRANSACTIONS_LIMIT,
  });
};

export const getTransactionByIdService = async (
  userId: string,
  transactionId: string
): Promise<TSelectMoneyTransaction> => {
  const txn = await db.query.moneyTransactions.findFirst({
    where: and(
      eq(moneyTransactions.id, transactionId),
      eq(moneyTransactions.userId, userId)
    ),
  });
  if (!txn) {
    throw new MoneyServiceError(
      "Transaction not found.",
      "TRANSACTION_NOT_FOUND",
      404
    );
  }
  return txn;
};

export const deleteTransactionService = async (
  userId: string,
  transactionId: string
): Promise<void> => {
  const txn = await getTransactionByIdService(userId, transactionId);

  // Transfer transactions were created by the savings deposit/withdraw
  // endpoints — deleting one would break the bucket's currentAmount
  // integrity. Use the opposite movement instead.
  if (txn.type === "transfer" && txn.savingsBucketId) {
    throw new MoneyServiceError(
      "Transfer transactions cannot be deleted directly. Use the opposite bucket movement (deposit / withdraw) to correct the balance.",
      "TRANSACTION_NOT_DELETABLE",
      409
    );
  }

  // Invoice-linked income was auto-created by record-payment. Deleting
  // it would desync the invoice's amountPaid. Require cancel/refund via
  // invoice instead.
  if (txn.invoiceId) {
    throw new MoneyServiceError(
      "Invoice payments cannot be deleted directly. Edit or cancel the invoice instead.",
      "TRANSACTION_NOT_DELETABLE",
      409
    );
  }

  await db
    .delete(moneyTransactions)
    .where(eq(moneyTransactions.id, transactionId));
};

// ============================================================================
// DASHBOARD
// ============================================================================

export type MoneyDashboard = {
  period: { from: string; to: string };
  income: {
    total: string;
    bySource: Array<{
      source: "salary" | "freelance" | "product" | "other" | null;
      total: string;
      count: number;
    }>;
    count: number;
  };
  expenses: {
    total: string;
    count: number;
  };
  net: string;
  invoices: {
    outstanding: { count: number; total: string };
    overdue: { count: number; total: string };
    paidThisPeriod: { count: number; total: string };
    draft: { count: number; total: string };
  };
  savings: {
    totalCurrent: string;
    totalTarget: string;
    buckets: SavingsBucketView[];
  };
  upcomingBills: Array<{
    id: string;
    name: string;
    amount: string;
    currency: string;
    effectiveNextRenewalDate: string;
    daysUntilRenewal: number;
  }>;
  recentTransactions: TSelectMoneyTransaction[];
};

export const getMoneyDashboardService = async (
  userId: string,
  fromDate?: string,
  toDate?: string,
  upcomingDays?: number
): Promise<MoneyDashboard> => {
  const { from, to } = monthBounds(fromDate, toDate);
  const today = todayDateString();
  const upcomingWindow = upcomingDays ?? DEFAULT_UPCOMING_DAYS;

  const [
    incomeBySource,
    expenseAgg,
    invoiceAgg,
    paidInvoiceAgg,
    draftInvoiceAgg,
    bucketRows,
    subscriptionRows,
    recentTransactions,
  ] = await Promise.all([
    db
      .select({
        source: moneyTransactions.incomeSource,
        total: sql<string>`COALESCE(SUM(${moneyTransactions.amount}), 0)::text`,
        count: count(),
      })
      .from(moneyTransactions)
      .where(
        and(
          eq(moneyTransactions.userId, userId),
          eq(moneyTransactions.type, "income"),
          gte(moneyTransactions.transactionDate, from),
          lte(moneyTransactions.transactionDate, to)
        )
      )
      .groupBy(moneyTransactions.incomeSource),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${moneyTransactions.amount}), 0)::text`,
        count: count(),
      })
      .from(moneyTransactions)
      .where(
        and(
          eq(moneyTransactions.userId, userId),
          eq(moneyTransactions.type, "expense"),
          gte(moneyTransactions.transactionDate, from),
          lte(moneyTransactions.transactionDate, to)
        )
      ),

    db
      .select({
        status: invoices.status,
        total: sql<string>`COALESCE(SUM(${invoices.amount} - ${invoices.amountPaid}), 0)::text`,
        count: count(),
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.userId, userId),
          or(
            eq(invoices.status, "sent"),
            eq(invoices.status, "overdue")
          )
        )
      )
      .groupBy(invoices.status),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${invoices.amount}), 0)::text`,
        count: count(),
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.userId, userId),
          eq(invoices.status, "paid"),
          gte(invoices.paidAt, new Date(`${from}T00:00:00.000Z`)),
          lte(invoices.paidAt, new Date(`${to}T23:59:59.999Z`))
        )
      ),

    db
      .select({
        total: sql<string>`COALESCE(SUM(${invoices.amount}), 0)::text`,
        count: count(),
      })
      .from(invoices)
      .where(
        and(eq(invoices.userId, userId), eq(invoices.status, "draft"))
      ),

    db.query.savingsBuckets.findMany({
      where: eq(savingsBuckets.userId, userId),
      orderBy: [asc(savingsBuckets.name)],
    }),

    db.query.subscriptions.findMany({
      where: and(
        eq(subscriptions.userId, userId),
        eq(subscriptions.isActive, true)
      ),
      orderBy: [asc(subscriptions.nextRenewalDate)],
    }),

    db.query.moneyTransactions.findMany({
      where: eq(moneyTransactions.userId, userId),
      orderBy: [
        desc(moneyTransactions.transactionDate),
        desc(moneyTransactions.createdAt),
      ],
      limit: 5,
    }),
  ]);

  const incomeTotal = incomeBySource.reduce(
    (sum, s) => sum + parseFloat(s.total),
    0
  );
  const incomeCount = incomeBySource.reduce((sum, s) => sum + s.count, 0);
  const expensesTotal = parseFloat(expenseAgg[0]?.total ?? "0");
  const expensesCount = expenseAgg[0]?.count ?? 0;
  const net = (incomeTotal - expensesTotal).toFixed(2);

  const outstanding = invoiceAgg.reduce(
    (acc, s) => {
      acc.total += parseFloat(s.total);
      acc.count += s.count;
      return acc;
    },
    { total: 0, count: 0 }
  );

  // Overdue = sent invoices with dueDate < today.
  const [overdueAgg] = await db
    .select({
      total: sql<string>`COALESCE(SUM(${invoices.amount} - ${invoices.amountPaid}), 0)::text`,
      count: count(),
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        eq(invoices.status, "sent"),
        sql`${invoices.dueDate} < ${today}`
      )
    );

  const bucketViews = bucketRows.map(enrichBucket);
  const totalCurrent = bucketViews
    .reduce((sum, b) => sum + parseFloat(b.currentAmount), 0)
    .toFixed(2);
  const totalTarget = bucketViews
    .reduce((sum, b) => sum + parseFloat(b.targetAmount), 0)
    .toFixed(2);

  const upcomingBills = subscriptionRows
    .map((row) => {
      let effective = row.nextRenewalDate;
      let safety = 0;
      while (effective < today && safety < 100) {
        const next = advanceByBillingCycle(effective, row.billingCycle);
        if (next === effective) break;
        effective = next;
        safety++;
      }
      const days = daysBetween(today, effective);
      return {
        id: row.id,
        name: row.name,
        amount: row.amount,
        currency: row.currency,
        effectiveNextRenewalDate: effective,
        daysUntilRenewal: days,
      };
    })
    .filter((row) => row.daysUntilRenewal <= upcomingWindow)
    .sort((a, b) => a.daysUntilRenewal - b.daysUntilRenewal);

  return {
    period: { from, to },
    income: {
      total: incomeTotal.toFixed(2),
      bySource: incomeBySource.map((s) => ({
        source: s.source ?? null,
        total: s.total,
        count: s.count,
      })),
      count: incomeCount,
    },
    expenses: {
      total: expensesTotal.toFixed(2),
      count: expensesCount,
    },
    net,
    invoices: {
      outstanding: {
        count: outstanding.count,
        total: outstanding.total.toFixed(2),
      },
      overdue: {
        count: overdueAgg?.count ?? 0,
        total: overdueAgg?.total ?? "0.00",
      },
      paidThisPeriod: {
        count: paidInvoiceAgg[0]?.count ?? 0,
        total: paidInvoiceAgg[0]?.total ?? "0.00",
      },
      draft: {
        count: draftInvoiceAgg[0]?.count ?? 0,
        total: draftInvoiceAgg[0]?.total ?? "0.00",
      },
    },
    savings: {
      totalCurrent,
      totalTarget,
      buckets: bucketViews,
    },
    upcomingBills,
    recentTransactions,
  };
};