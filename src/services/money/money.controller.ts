import type { Request, RequestHandler, Response } from "express";

import {
  MoneyServiceError,
  cancelInvoiceService,
  createClientService,
  createInvoiceService,
  createSavingsBucketService,
  createSubscriptionService,
  createTransactionService,
  deleteClientService,
  deleteInvoiceService,
  deleteSavingsBucketService,
  deleteSubscriptionService,
  deleteTransactionService,
  depositToBucketService,
  getClientByIdService,
  getInvoiceByIdService,
  getMoneyDashboardService,
  getSavingsBucketByIdService,
  getSubscriptionByIdService,
  getTransactionByIdService,
  listClientsService,
  listInvoicesService,
  listSavingsBucketsService,
  listSubscriptionsService,
  listTransactionsService,
  paySubscriptionService,
  previewNextInvoiceNumberService,
  recordPaymentService,
  sendInvoiceService,
  updateClientService,
  updateInvoiceService,
  updateSavingsBucketService,
  updateSubscriptionService,
  withdrawFromBucketService,
} from "./money.service";

import {
  createClientSchema,
  createInvoiceSchema,
  createSavingsBucketSchema,
  createSubscriptionSchema,
  createTransactionSchema,
  dashboardQuerySchema,
  listClientsQuerySchema,
  listInvoicesQuerySchema,
  listSubscriptionsQuerySchema,
  listTransactionsQuerySchema,
  nextInvoiceNumberQuerySchema,
  paySubscriptionSchema,
  recordPaymentSchema,
  savingsMovementSchema,
  updateClientSchema,
  updateInvoiceSchema,
  updateSavingsBucketSchema,
  updateSubscriptionSchema,
} from "../../validators/money.validator";

// ============================================================================
// HELPERS
// ============================================================================

const getUserId = (req: Request): string => {
  const user = (req as any).user;
  if (!user?.id) {
    throw new MoneyServiceError(
      "Sign in to GNH Command to use this feature.",
      "INVALID_INPUT",
      401
    );
  }
  return user.id as string;
};

const requirePathParam = (
  req: Request,
  res: Response,
  name = "id"
): string | null => {
  const raw = req.params[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string" || !value) {
    res.status(400).json({
      error: `That ${name} doesn't look right. Check the URL and try again.`,
      code: "INVALID_INPUT",
    });
    return null;
  }
  return value;
};

const respondWithError = (
  res: Response,
  tag: string,
  error: unknown,
  fallback: string
): void => {
  console.error(`[${tag}]`, error);
  if (error instanceof MoneyServiceError) {
    res.status(error.status).json({
      error: error.message,
      code: error.code,
    });
    return;
  }
  const message = error instanceof Error ? error.message : fallback;
  res.status(500).json({ error: message || fallback });
};

// ============================================================================
// CLIENTS
// ============================================================================

export const createClient: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = createClientSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const client = await createClientService(userId, parsed.data);
    res.status(201).json({ ...client, message: "Client added." });
  } catch (error) {
    respondWithError(
      res,
      "CLIENT CREATE ERROR",
      error,
      "Client couldn't be added. Try again."
    );
  }
};

export const listClients: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = listClientsQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const items = await listClientsService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "CLIENT LIST ERROR",
      error,
      "Clients couldn't load. Try again."
    );
  }
};

export const getClient: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const clientId = requirePathParam(req, res, "id");
    if (!clientId) return;
    const client = await getClientByIdService(userId, clientId);
    res.status(200).json(client);
  } catch (error) {
    respondWithError(
      res,
      "CLIENT GET ERROR",
      error,
      "Client couldn't load. Try again."
    );
  }
};

export const updateClient: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const clientId = requirePathParam(req, res, "id");
    if (!clientId) return;
    const parsed = updateClientSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const client = await updateClientService(userId, clientId, parsed.data);
    res.status(200).json({ ...client, message: "Client updated." });
  } catch (error) {
    respondWithError(
      res,
      "CLIENT UPDATE ERROR",
      error,
      "Client couldn't be updated. Try again."
    );
  }
};

export const deleteClient: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const clientId = requirePathParam(req, res, "id");
    if (!clientId) return;
    await deleteClientService(userId, clientId);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "CLIENT DELETE ERROR",
      error,
      "Client couldn't be removed. Try again."
    );
  }
};

// ============================================================================
// INVOICES
// ============================================================================

export const createInvoice: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = createInvoiceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const invoice = await createInvoiceService(userId, parsed.data);
    res.status(201).json({
      ...invoice,
      message: `Invoice ${invoice.invoiceNumber} created as draft.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "INVOICE CREATE ERROR",
      error,
      "Invoice couldn't be created. Try again."
    );
  }
};

export const listInvoices: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = listInvoicesQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const items = await listInvoicesService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "INVOICE LIST ERROR",
      error,
      "Invoices couldn't load. Try again."
    );
  }
};

export const getInvoice: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const invoiceId = requirePathParam(req, res, "id");
    if (!invoiceId) return;
    const invoice = await getInvoiceByIdService(userId, invoiceId);
    res.status(200).json(invoice);
  } catch (error) {
    respondWithError(
      res,
      "INVOICE GET ERROR",
      error,
      "Invoice couldn't load. Try again."
    );
  }
};

export const updateInvoice: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const invoiceId = requirePathParam(req, res, "id");
    if (!invoiceId) return;
    const parsed = updateInvoiceSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const invoice = await updateInvoiceService(userId, invoiceId, parsed.data);
    res.status(200).json({ ...invoice, message: "Invoice updated." });
  } catch (error) {
    respondWithError(
      res,
      "INVOICE UPDATE ERROR",
      error,
      "Invoice couldn't be updated. Try again."
    );
  }
};

export const deleteInvoice: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const invoiceId = requirePathParam(req, res, "id");
    if (!invoiceId) return;
    await deleteInvoiceService(userId, invoiceId);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "INVOICE DELETE ERROR",
      error,
      "Invoice couldn't be deleted. Try again."
    );
  }
};

export const sendInvoice: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const invoiceId = requirePathParam(req, res, "id");
    if (!invoiceId) return;
    const invoice = await sendInvoiceService(userId, invoiceId);
    res.status(200).json({
      ...invoice,
      message: `Invoice ${invoice.invoiceNumber} marked as sent.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "INVOICE SEND ERROR",
      error,
      "Invoice couldn't be sent. Try again."
    );
  }
};

export const cancelInvoice: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const invoiceId = requirePathParam(req, res, "id");
    if (!invoiceId) return;
    const invoice = await cancelInvoiceService(userId, invoiceId);
    res.status(200).json({
      ...invoice,
      message: `Invoice ${invoice.invoiceNumber} cancelled.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "INVOICE CANCEL ERROR",
      error,
      "Invoice couldn't be cancelled. Try again."
    );
  }
};

export const recordPayment: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const invoiceId = requirePathParam(req, res, "id");
    if (!invoiceId) return;
    const parsed = recordPaymentSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const result = await recordPaymentService(userId, invoiceId, parsed.data);
    res.status(201).json({
      invoice: result.invoice,
      transaction: result.transaction,
      fullyPaid: result.fullyPaid,
      message: result.fullyPaid
        ? `Invoice ${result.invoice.invoiceNumber} fully paid.`
        : `Payment recorded. ${result.invoice.amountPaid} of ${result.invoice.amount} paid.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "INVOICE PAYMENT ERROR",
      error,
      "Payment couldn't be recorded. Try again."
    );
  }
};

export const previewNextInvoiceNumber: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = nextInvoiceNumberQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const preview = await previewNextInvoiceNumberService(
      userId,
      parsed.data.issuedDate
    );
    res.status(200).json(preview);
  } catch (error) {
    respondWithError(
      res,
      "INVOICE NUMBER PREVIEW ERROR",
      error,
      "Invoice number preview failed. Try again."
    );
  }
};

// ============================================================================
// SUBSCRIPTIONS (BILLS)
// ============================================================================

export const createSubscription: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = createSubscriptionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const sub = await createSubscriptionService(userId, parsed.data);
    res.status(201).json({ ...sub, message: "Bill added." });
  } catch (error) {
    respondWithError(
      res,
      "BILL CREATE ERROR",
      error,
      "Bill couldn't be added. Try again."
    );
  }
};

export const listSubscriptions: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = listSubscriptionsQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const items = await listSubscriptionsService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "BILL LIST ERROR",
      error,
      "Bills couldn't load. Try again."
    );
  }
};

export const getSubscription: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    const sub = await getSubscriptionByIdService(userId, id);
    res.status(200).json(sub);
  } catch (error) {
    respondWithError(
      res,
      "BILL GET ERROR",
      error,
      "Bill couldn't load. Try again."
    );
  }
};

export const updateSubscription: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    const parsed = updateSubscriptionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const sub = await updateSubscriptionService(userId, id, parsed.data);
    res.status(200).json({ ...sub, message: "Bill updated." });
  } catch (error) {
    respondWithError(
      res,
      "BILL UPDATE ERROR",
      error,
      "Bill couldn't be updated. Try again."
    );
  }
};

export const deleteSubscription: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    await deleteSubscriptionService(userId, id);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "BILL DELETE ERROR",
      error,
      "Bill couldn't be removed. Try again."
    );
  }
};

export const paySubscription: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    const parsed = paySubscriptionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const result = await paySubscriptionService(userId, id, parsed.data);
    res.status(201).json({
      subscription: result.subscription,
      transaction: result.transaction,
      message: `Bill paid. Next due ${result.subscription.nextRenewalDate}.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "BILL PAY ERROR",
      error,
      "Bill payment couldn't be recorded. Try again."
    );
  }
};

// ============================================================================
// SAVINGS BUCKETS
// ============================================================================

export const createSavingsBucket: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = createSavingsBucketSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const bucket = await createSavingsBucketService(userId, parsed.data);
    res.status(201).json({ ...bucket, message: "Savings goal created." });
  } catch (error) {
    respondWithError(
      res,
      "BUCKET CREATE ERROR",
      error,
      "Savings goal couldn't be created. Try again."
    );
  }
};

export const listSavingsBuckets: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const items = await listSavingsBucketsService(userId);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "BUCKET LIST ERROR",
      error,
      "Savings goals couldn't load. Try again."
    );
  }
};

export const getSavingsBucket: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    const bucket = await getSavingsBucketByIdService(userId, id);
    res.status(200).json(bucket);
  } catch (error) {
    respondWithError(
      res,
      "BUCKET GET ERROR",
      error,
      "Savings goal couldn't load. Try again."
    );
  }
};

export const updateSavingsBucket: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    const parsed = updateSavingsBucketSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const bucket = await updateSavingsBucketService(userId, id, parsed.data);
    res.status(200).json({ ...bucket, message: "Savings goal updated." });
  } catch (error) {
    respondWithError(
      res,
      "BUCKET UPDATE ERROR",
      error,
      "Savings goal couldn't be updated. Try again."
    );
  }
};

export const deleteSavingsBucket: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    await deleteSavingsBucketService(userId, id);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "BUCKET DELETE ERROR",
      error,
      "Savings goal couldn't be removed. Try again."
    );
  }
};

export const depositToBucket: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    const parsed = savingsMovementSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const result = await depositToBucketService(userId, id, parsed.data);
    res.status(201).json({
      bucket: result.bucket,
      transaction: result.transaction,
      message: `Deposited. Balance now ${result.bucket.currentAmount}.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "DEPOSIT ERROR",
      error,
      "Deposit couldn't be recorded. Try again."
    );
  }
};

export const withdrawFromBucket: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    const parsed = savingsMovementSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const result = await withdrawFromBucketService(userId, id, parsed.data);
    res.status(201).json({
      bucket: result.bucket,
      transaction: result.transaction,
      message: `Withdrawn. Balance now ${result.bucket.currentAmount}.`,
    });
  } catch (error) {
    respondWithError(
      res,
      "WITHDRAW ERROR",
      error,
      "Withdrawal couldn't be recorded. Try again."
    );
  }
};

// ============================================================================
// TRANSACTIONS
// ============================================================================

export const createTransaction: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = createTransactionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const txn = await createTransactionService(userId, parsed.data);
    res.status(201).json({ ...txn, message: "Transaction recorded." });
  } catch (error) {
    respondWithError(
      res,
      "TRANSACTION CREATE ERROR",
      error,
      "Transaction couldn't be recorded. Try again."
    );
  }
};

export const listTransactions: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = listTransactionsQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const items = await listTransactionsService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "TRANSACTION LIST ERROR",
      error,
      "Transactions couldn't load. Try again."
    );
  }
};

export const getTransaction: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    const txn = await getTransactionByIdService(userId, id);
    res.status(200).json(txn);
  } catch (error) {
    respondWithError(
      res,
      "TRANSACTION GET ERROR",
      error,
      "Transaction couldn't load. Try again."
    );
  }
};

export const deleteTransaction: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res, "id");
    if (!id) return;
    await deleteTransactionService(userId, id);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "TRANSACTION DELETE ERROR",
      error,
      "Transaction couldn't be deleted. Try again."
    );
  }
};

// ============================================================================
// DASHBOARD
// ============================================================================

export const getMoneyDashboard: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const parsed = dashboardQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }
    const dashboard = await getMoneyDashboardService(
      userId,
      parsed.data.from,
      parsed.data.to,
      parsed.data.upcomingDays
    );
    res.status(200).json(dashboard);
  } catch (error) {
    respondWithError(
      res,
      "DASHBOARD ERROR",
      error,
      "Dashboard couldn't load. Try again."
    );
  }
};