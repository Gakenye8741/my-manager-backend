import { z } from "zod";

const uuidField = z.string().uuid("Must be a UUID");

const dateOnlyField = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");

const paymentGatewayField = z.enum([
  "mpesa_daraja",
  "paystack",
  "stripe",
  "cash",
  "bank",
]);

const incomeSourceField = z.enum(["salary", "freelance", "product", "other"]);
const invoiceStatusField = z.enum([
  "draft",
  "sent",
  "paid",
  "overdue",
  "cancelled",
]);
const transactionTypeField = z.enum(["income", "expense", "transfer"]);
const billingCycleField = z.enum([
  "monthly",
  "quarterly",
  "yearly",
  "one_time",
]);

/**
 * Accepts number or string, normalises to a positive numeric string with
 * exactly 2 decimal places. Rejects negative, zero, NaN, and >2 decimals.
 */
const positiveAmount = (label = "Amount") =>
  z
    .union([z.number(), z.string().trim()])
    .refine(
      (v) => {
        const n = typeof v === "number" ? v : Number(v);
        return (
          Number.isFinite(n) &&
          n > 0 &&
          Math.abs(Math.round(n * 100) - n * 100) < 1e-6
        );
      },
      `${label} must be a positive number with at most 2 decimals`
    )
    .transform((v) => {
      const n = typeof v === "number" ? v : Number(v);
      return n.toFixed(2);
    });

/** Same as positiveAmount but allows 0 (used for `amountPaid`). */
const nonNegativeAmount = (label = "Amount") =>
  z
    .union([z.number(), z.string().trim()])
    .refine(
      (v) => {
        const n = typeof v === "number" ? v : Number(v);
        return (
          Number.isFinite(n) &&
          n >= 0 &&
          Math.abs(Math.round(n * 100) - n * 100) < 1e-6
        );
      },
      `${label} must be zero or a positive number with at most 2 decimals`
    )
    .transform((v) => {
      const n = typeof v === "number" ? v : Number(v);
      return n.toFixed(2);
    });

const currencyField = z
  .string()
  .trim()
  .length(3)
  .regex(/^[a-zA-Z]{3}$/, "Currency must be 3 letters")
  .toUpperCase();

// ============================================================================
// CLIENTS
// ============================================================================

export const createClientSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    company: z.string().trim().max(200).optional(),
    email: z.string().trim().email().max(254).optional(),
    phone: z.string().trim().max(40).optional(),
    currency: currencyField.optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const updateClientSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    company: z.string().trim().max(200).optional().nullable(),
    email: z.string().trim().email().max(254).optional().nullable(),
    phone: z.string().trim().max(40).optional().nullable(),
    currency: currencyField.optional(),
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict()
  .refine(
    (d) => Object.keys(d).length > 0,
    "Provide at least one field to update"
  );

export const listClientsQuerySchema = z
  .object({
    search: z.string().trim().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

// ============================================================================
// INVOICES
// ============================================================================

export const createInvoiceSchema = z
  .object({
    clientId: uuidField,
    title: z.string().trim().min(1).max(200),
    amount: positiveAmount(),
    currency: currencyField.optional(),
    status: invoiceStatusField.optional(), // default draft
    gateway: paymentGatewayField.optional(),
    paymentLink: z.string().trim().max(500).optional(), // stored in paymentReference
    invoiceNumber: z.string().trim().max(64).optional(), // auto if omitted
    issuedDate: dateOnlyField.optional(), // default today
    dueDate: dateOnlyField,
  })
  .strict();

export const updateInvoiceSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    amount: positiveAmount().optional(),
    currency: currencyField.optional(),
    gateway: paymentGatewayField.optional().nullable(),
    paymentLink: z.string().trim().max(500).optional().nullable(),
    dueDate: dateOnlyField.optional(),
    issuedDate: dateOnlyField.optional(),
  })
  .strict()
  .refine(
    (d) => Object.keys(d).length > 0,
    "Provide at least one field to update"
  );

export const listInvoicesQuerySchema = z
  .object({
    status: invoiceStatusField.optional(),
    clientId: uuidField.optional(),
    from: dateOnlyField.optional(),
    to: dateOnlyField.optional(),
    overdueOnly: z.enum(["true", "false"]).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();

export const recordPaymentSchema = z
  .object({
    amount: positiveAmount().optional(), // defaults to remaining balance
    paidAt: z.string().datetime().optional(),
    gateway: paymentGatewayField.optional(),
    reference: z.string().trim().max(500).optional(),
    description: z.string().trim().max(1000).optional(),
  })
  .strict();

export const nextInvoiceNumberQuerySchema = z
  .object({
    issuedDate: dateOnlyField.optional(),
  })
  .strict();

// ============================================================================
// SUBSCRIPTIONS (BILLS)
// ============================================================================

export const createSubscriptionSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    provider: z.string().trim().max(200).optional(),
    amount: nonNegativeAmount(),
    currency: currencyField.optional(),
    billingCycle: billingCycleField.optional(), // default monthly
    nextRenewalDate: dateOnlyField,
    alertDaysBefore: z.number().int().min(0).max(60).optional(),
    autoRenew: z.boolean().optional(),
    isActive: z.boolean().optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const updateSubscriptionSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    provider: z.string().trim().max(200).optional().nullable(),
    amount: nonNegativeAmount().optional(),
    currency: currencyField.optional(),
    billingCycle: billingCycleField.optional(),
    nextRenewalDate: dateOnlyField.optional(),
    alertDaysBefore: z.number().int().min(0).max(60).optional(),
    autoRenew: z.boolean().optional(),
    isActive: z.boolean().optional(),
    notes: z.string().trim().max(2000).optional().nullable(),
  })
  .strict()
  .refine(
    (d) => Object.keys(d).length > 0,
    "Provide at least one field to update"
  );

export const listSubscriptionsQuerySchema = z
  .object({
    activeOnly: z.enum(["true", "false"]).optional(),
    upcomingDays: z.coerce.number().int().min(1).max(90).optional(),
  })
  .strict();

export const paySubscriptionSchema = z
  .object({
    paidAt: z.string().datetime().optional(),
    gateway: paymentGatewayField.optional(),
    reference: z.string().trim().max(500).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

// ============================================================================
// SAVINGS BUCKETS
// ============================================================================

export const createSavingsBucketSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    targetAmount: positiveAmount("Target amount"),
    currency: currencyField.optional(),
    targetDate: dateOnlyField.optional().nullable(),
  })
  .strict();

export const updateSavingsBucketSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    targetAmount: positiveAmount("Target amount").optional(),
    currency: currencyField.optional(),
    targetDate: dateOnlyField.optional().nullable(),
  })
  .strict()
  .refine(
    (d) => Object.keys(d).length > 0,
    "Provide at least one field to update"
  );

export const savingsMovementSchema = z
  .object({
    amount: positiveAmount(),
    occurredAt: dateOnlyField.optional(),
    description: z.string().trim().max(1000).optional(),
  })
  .strict();

// ============================================================================
// TRANSACTIONS
// ============================================================================

export const createTransactionSchema = z
  .object({
    type: transactionTypeField,
    amount: positiveAmount(),
    currency: currencyField.optional(),
    incomeSource: incomeSourceField.optional(),
    categoryLabel: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).optional(),
    gateway: paymentGatewayField.optional(),
    externalRef: z.string().trim().max(200).optional(),
    invoiceId: uuidField.optional(),
    savingsBucketId: uuidField.optional(),
    transactionDate: dateOnlyField.optional(), // default today
  })
  .strict()
  .refine(
    (d) => d.type !== "income" || !d.incomeSource || d.type === "income",
    "incomeSource is only valid on income transactions"
  )
  .refine(
    (d) =>
      d.type !== "transfer" ||
      (d.savingsBucketId !== undefined &&
        d.savingsBucketId !== null &&
        d.invoiceId === undefined),
    "Transfer transactions must reference a savings bucket and not an invoice"
  );

export const listTransactionsQuerySchema = z
  .object({
    type: transactionTypeField.optional(),
    from: dateOnlyField.optional(),
    to: dateOnlyField.optional(),
    invoiceId: uuidField.optional(),
    savingsBucketId: uuidField.optional(),
    limit: z.coerce.number().int().min(1).max(500).optional(),
  })
  .strict();

// ============================================================================
// DASHBOARD
// ============================================================================

export const dashboardQuerySchema = z
  .object({
    from: dateOnlyField.optional(),
    to: dateOnlyField.optional(),
    upcomingDays: z.coerce.number().int().min(1).max(90).optional(),
  })
  .strict();

// ============================================================================
// TYPES
// ============================================================================

export type TCreateClient = z.infer<typeof createClientSchema>;
export type TUpdateClient = z.infer<typeof updateClientSchema>;
export type TListClientsQuery = z.infer<typeof listClientsQuerySchema>;

export type TCreateInvoice = z.infer<typeof createInvoiceSchema>;
export type TUpdateInvoice = z.infer<typeof updateInvoiceSchema>;
export type TListInvoicesQuery = z.infer<typeof listInvoicesQuerySchema>;
export type TRecordPayment = z.infer<typeof recordPaymentSchema>;

export type TCreateSubscription = z.infer<typeof createSubscriptionSchema>;
export type TUpdateSubscription = z.infer<typeof updateSubscriptionSchema>;
export type TListSubscriptionsQuery = z.infer<
  typeof listSubscriptionsQuerySchema
>;
export type TPaySubscription = z.infer<typeof paySubscriptionSchema>;

export type TCreateSavingsBucket = z.infer<typeof createSavingsBucketSchema>;
export type TUpdateSavingsBucket = z.infer<typeof updateSavingsBucketSchema>;
export type TSavingsMovement = z.infer<typeof savingsMovementSchema>;

export type TCreateTransaction = z.infer<typeof createTransactionSchema>;
export type TListTransactionsQuery = z.infer<
  typeof listTransactionsQuerySchema
>;

export type TDashboardQuery = z.infer<typeof dashboardQuerySchema>;