import { Router } from "express";

import { requireAuth } from "../../middleware/bearAuth";

import {
  cancelInvoice,
  createClient,
  createInvoice,
  createSavingsBucket,
  createSubscription,
  createTransaction,
  deleteClient,
  deleteInvoice,
  deleteSavingsBucket,
  deleteSubscription,
  deleteTransaction,
  depositToBucket,
  getClient,
  getInvoice,
  getMoneyDashboard,
  getSavingsBucket,
  getSubscription,
  getTransaction,
  listClients,
  listInvoices,
  listSavingsBuckets,
  listSubscriptions,
  listTransactions,
  paySubscription,
  previewNextInvoiceNumber,
  recordPayment,
  sendInvoice,
  updateClient,
  updateInvoice,
  updateSavingsBucket,
  updateSubscription,
  withdrawFromBucket,
} from "./money.controller";

export const moneyRouter = Router();

// Every route requires a signed-in user.
moneyRouter.use(requireAuth);

// ==========================================
// INCOME DASHBOARD
// ==========================================
moneyRouter.get("/dashboard", getMoneyDashboard);

// ==========================================
// CLIENTS
// ==========================================
moneyRouter.get("/clients", listClients);
moneyRouter.get("/clients/:id", getClient);
moneyRouter.post("/clients", createClient);
moneyRouter.patch("/clients/:id", updateClient);
moneyRouter.delete("/clients/:id", deleteClient);

// ==========================================
// INVOICES
// ==========================================
moneyRouter.get("/invoices", listInvoices);
moneyRouter.get("/invoices/next-number", previewNextInvoiceNumber);
moneyRouter.get("/invoices/:id", getInvoice);
moneyRouter.post("/invoices", createInvoice);
moneyRouter.patch("/invoices/:id", updateInvoice);
moneyRouter.delete("/invoices/:id", deleteInvoice);
moneyRouter.post("/invoices/:id/send", sendInvoice);
moneyRouter.post("/invoices/:id/record-payment", recordPayment);
moneyRouter.post("/invoices/:id/cancel", cancelInvoice);

// ==========================================
// BILLS / SUBSCRIPTIONS
// ==========================================
moneyRouter.get("/subscriptions", listSubscriptions);
moneyRouter.get("/subscriptions/:id", getSubscription);
moneyRouter.post("/subscriptions", createSubscription);
moneyRouter.patch("/subscriptions/:id", updateSubscription);
moneyRouter.delete("/subscriptions/:id", deleteSubscription);
moneyRouter.post("/subscriptions/:id/pay", paySubscription);

// ==========================================
// SAVINGS BUCKETS
// ==========================================
moneyRouter.get("/savings-buckets", listSavingsBuckets);
moneyRouter.get("/savings-buckets/:id", getSavingsBucket);
moneyRouter.post("/savings-buckets", createSavingsBucket);
moneyRouter.patch("/savings-buckets/:id", updateSavingsBucket);
moneyRouter.delete("/savings-buckets/:id", deleteSavingsBucket);
moneyRouter.post("/savings-buckets/:id/deposit", depositToBucket);
moneyRouter.post("/savings-buckets/:id/withdraw", withdrawFromBucket);

// ==========================================
// TRANSACTIONS
// ==========================================
moneyRouter.get("/transactions", listTransactions);
moneyRouter.get("/transactions/:id", getTransaction);
moneyRouter.post("/transactions", createTransaction);
moneyRouter.delete("/transactions/:id", deleteTransaction);

export default moneyRouter;