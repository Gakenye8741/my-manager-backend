import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";

import db from "../../drizzle/db";
import {
  TSelectClient,
  TSelectCommunicationLog,
  TSelectInvoice,
  TSelectProject,
  clients,
  communicationLogs,
  invoices,
  projects,
} from "../../drizzle/schema";

import type {
  TClientListQuery,
  TCompleteFollowUp,
  TCreateLog,
  TFollowUpsQuery,
  TListLogsQuery,
  TUpdateLog,
} from "../../validators/communication.validator";

// ============================================================================
// CONSTANTS
// ============================================================================

const DEFAULT_LOGS_LIMIT = 100;
const DEFAULT_CLIENTS_LIMIT = 100;
const DEFAULT_FOLLOWUPS_DAYS = 30;
const DEFAULT_FOLLOWUPS_LIMIT = 200;

// ============================================================================
// ERRORS
// ============================================================================

export type CommunicationErrorCode =
  | "LOG_NOT_FOUND"
  | "CLIENT_NOT_FOUND"
  | "PROJECT_NOT_FOUND"
  | "INVOICE_NOT_FOUND"
  | "INVALID_INPUT";

export class CommunicationServiceError extends Error {
  public readonly code: CommunicationErrorCode;
  public readonly status: number;

  constructor(message: string, code: CommunicationErrorCode, status = 400) {
    super(message);
    this.name = "CommunicationServiceError";
    this.code = code;
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

const addDaysToDate = (dateStr: string, days: number): string => {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const dayBoundsUtc = (dateStr: string): { start: Date; end: Date } => ({
  start: new Date(`${dateStr}T00:00:00.000Z`),
  end: new Date(`${dateStr}T23:59:59.999Z`),
});

/**
 * Section markers for the composed text stored in `agreedScopeOrDecision`.
 * Chosen because `## Header` is markdown-friendly, human-readable, and
 * unambiguous enough for the parser below.
 */
const COMPOSED_HEADERS = {
  deliverables: "## Deliverables",
  paymentTerms: "## Payment terms",
  previewLink: "## Preview link",
} as const;

type ComposedSection = keyof typeof COMPOSED_HEADERS;

/**
 * Builds a parseable text block from structured fields. Skips null/undefined
 * sections. Returns null when no structured fields were provided at all.
 */
const composeAgreedScope = (input: {
  deliverables?: string | null;
  paymentTerms?: string | null;
  previewLink?: string | null;
}): string | null => {
  const parts: string[] = [];

  if (input.deliverables && input.deliverables.trim().length > 0) {
    parts.push(`${COMPOSED_HEADERS.deliverables}\n${input.deliverables.trim()}`);
  }
  if (input.paymentTerms && input.paymentTerms.trim().length > 0) {
    parts.push(`${COMPOSED_HEADERS.paymentTerms}\n${input.paymentTerms.trim()}`);
  }
  if (input.previewLink && input.previewLink.trim().length > 0) {
    parts.push(`${COMPOSED_HEADERS.previewLink}\n${input.previewLink.trim()}`);
  }

  return parts.length > 0 ? parts.join("\n\n") : null;
};

/**
 * Best-effort parse of the composed text back into structured fields.
 * Returns null if the text doesn't contain any of our headers (i.e. it's
 * user-authored free text, not something we composed).
 */
const parseAgreedScope = (
  raw: string | null
): {
  deliverables: string | null;
  paymentTerms: string | null;
  previewLink: string | null;
  isComposed: boolean;
} | null => {
  if (!raw) return null;

  const lines = raw.split(/\r?\n/);
  const sections: Record<ComposedSection, string[]> = {
    deliverables: [],
    paymentTerms: [],
    previewLink: [],
  };

  let currentSection: ComposedSection | null = null;
  let sawAnyHeader = false;

  for (const line of lines) {
    let matchedHeader: ComposedSection | null = null;
    for (const [key, header] of Object.entries(COMPOSED_HEADERS) as Array<
      [ComposedSection, string]
    >) {
      if (line.trim() === header) {
        matchedHeader = key;
        break;
      }
    }

    if (matchedHeader) {
      currentSection = matchedHeader;
      sawAnyHeader = true;
      continue;
    }

    if (currentSection) {
      sections[currentSection].push(line);
    }
  }

  if (!sawAnyHeader) return null;

  const clean = (arr: string[]): string | null => {
    const trimmed = arr.join("\n").trim();
    return trimmed.length > 0 ? trimmed : null;
  };

  return {
    deliverables: clean(sections.deliverables),
    paymentTerms: clean(sections.paymentTerms),
    previewLink: clean(sections.previewLink),
    isComposed: true,
  };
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
    throw new CommunicationServiceError(
      "Client not found.",
      "CLIENT_NOT_FOUND",
      404
    );
  }
  return client;
};

const assertProjectOwnership = async (
  userId: string,
  projectId: string
): Promise<TSelectProject> => {
  const project = await db.query.projects.findFirst({
    where: and(eq(projects.id, projectId), eq(projects.userId, userId)),
  });
  if (!project) {
    throw new CommunicationServiceError(
      "Project not found.",
      "PROJECT_NOT_FOUND",
      404
    );
  }
  return project;
};

const assertInvoiceOwnership = async (
  userId: string,
  invoiceId: string
): Promise<TSelectInvoice> => {
  const invoice = await db.query.invoices.findFirst({
    where: and(eq(invoices.id, invoiceId), eq(invoices.userId, userId)),
  });
  if (!invoice) {
    throw new CommunicationServiceError(
      "Invoice not found.",
      "INVOICE_NOT_FOUND",
      404
    );
  }
  return invoice;
};

const assertLogOwnership = async (
  userId: string,
  logId: string
): Promise<TSelectCommunicationLog> => {
  const log = await db.query.communicationLogs.findFirst({
    where: and(
      eq(communicationLogs.id, logId),
      eq(communicationLogs.userId, userId)
    ),
  });
  if (!log) {
    throw new CommunicationServiceError(
      "Log entry not found.",
      "LOG_NOT_FOUND",
      404
    );
  }
  return log;
};

// ============================================================================
// LOG ENRICHMENT
// ============================================================================

export type LogWithRelations = TSelectCommunicationLog & {
  structured: {
    deliverables: string | null;
    paymentTerms: string | null;
    previewLink: string | null;
    isComposed: boolean;
  } | null;
  client: Pick<TSelectClient, "id" | "name" | "company" | "email"> | null;
  project: Pick<TSelectProject, "id" | "name" | "slug"> | null;
  invoice: Pick<
    TSelectInvoice,
    "id" | "invoiceNumber" | "title" | "status" | "amount" | "amountPaid"
  > | null;
  followUpState: "none" | "pending" | "overdue" | "completed";
  isOverdue: boolean;
};

const enrichLog = (
  row: TSelectCommunicationLog & {
    client: LogWithRelations["client"];
    project: LogWithRelations["project"];
    invoice: LogWithRelations["invoice"];
  }
): LogWithRelations => {
  const today = todayDateString();

  let followUpState: LogWithRelations["followUpState"] = "none";
  let isOverdue = false;

  if (row.followUpDate) {
    if (row.followUpCompleted) {
      followUpState = "completed";
    } else if (row.followUpDate < today) {
      followUpState = "overdue";
      isOverdue = true;
    } else {
      followUpState = "pending";
    }
  }

  const structured = parseAgreedScope(row.agreedScopeOrDecision);

  return {
    ...row,
    structured,
    client: row.client ?? null,
    project: row.project ?? null,
    invoice: row.invoice ?? null,
    followUpState,
    isOverdue,
  };
};

// ============================================================================
// LOG CRUD
// ============================================================================

export const createLogService = async (
  userId: string,
  input: TCreateLog
): Promise<LogWithRelations> => {
  await assertClientOwnership(userId, input.clientId);
  if (input.projectId) {
    await assertProjectOwnership(userId, input.projectId);
  }
  if (input.invoiceId) {
    await assertInvoiceOwnership(userId, input.invoiceId);
  }

  // Structured fields take precedence over raw agreedScopeOrDecision.
  const composedFromStructured = composeAgreedScope({
    deliverables: input.deliverables,
    paymentTerms: input.paymentTerms,
    previewLink: input.previewLink,
  });

  const finalAgreedScope =
    composedFromStructured ?? input.agreedScopeOrDecision ?? null;

  const [created] = await db
    .insert(communicationLogs)
    .values({
      userId,
      clientId: input.clientId,
      projectId: input.projectId ?? null,
      invoiceId: input.invoiceId ?? null,
      channel: input.channel,
      summary: input.summary,
      agreedScopeOrDecision: finalAgreedScope,
      followUpDate: input.followUpDate ?? null,
      followUpCompleted: input.followUpCompleted ?? false,
    })
    .returning();

  // Re-fetch with joins for the enriched response.
  return getLogByIdService(userId, created.id);
};

export const getLogByIdService = async (
  userId: string,
  logId: string
): Promise<LogWithRelations> => {
  await assertLogOwnership(userId, logId);

  const row = await db.query.communicationLogs.findFirst({
    where: eq(communicationLogs.id, logId),
    with: {
      client: {
        columns: { id: true, name: true, company: true, email: true },
      },
      project: {
        columns: { id: true, name: true, slug: true },
      },
      invoice: {
        columns: {
          id: true,
          invoiceNumber: true,
          title: true,
          status: true,
          amount: true,
          amountPaid: true,
        },
      },
    },
  });

  if (!row) {
    throw new CommunicationServiceError(
      "Log entry not found.",
      "LOG_NOT_FOUND",
      404
    );
  }

  return enrichLog(row as any);
};

export const listLogsService = async (
  userId: string,
  query: TListLogsQuery
): Promise<LogWithRelations[]> => {
  const conditions = [eq(communicationLogs.userId, userId)];

  if (query.clientId) {
    conditions.push(eq(communicationLogs.clientId, query.clientId));
  }
  if (query.projectId) {
    conditions.push(eq(communicationLogs.projectId, query.projectId));
  }
  if (query.invoiceId) {
    conditions.push(eq(communicationLogs.invoiceId, query.invoiceId));
  }
  if (query.channel) {
    conditions.push(eq(communicationLogs.channel, query.channel));
  }
  if (query.from) {
    conditions.push(
      gte(communicationLogs.createdAt, dayBoundsUtc(query.from).start)
    );
  }
  if (query.to) {
    conditions.push(
      lte(communicationLogs.createdAt, dayBoundsUtc(query.to).end)
    );
  }

  const today = todayDateString();

  if (query.followUpStatus === "pending") {
    conditions.push(isNotNull(communicationLogs.followUpDate));
    conditions.push(eq(communicationLogs.followUpCompleted, false));
    conditions.push(gte(communicationLogs.followUpDate, today));
  } else if (query.followUpStatus === "overdue") {
    conditions.push(isNotNull(communicationLogs.followUpDate));
    conditions.push(eq(communicationLogs.followUpCompleted, false));
    conditions.push(sql`${communicationLogs.followUpDate} < ${today}`);
  } else if (query.followUpStatus === "completed") {
    conditions.push(eq(communicationLogs.followUpCompleted, true));
  } else if (query.followUpStatus === "none") {
    conditions.push(isNull(communicationLogs.followUpDate));
  }

  const rows = await db.query.communicationLogs.findMany({
    where: and(...conditions),
    orderBy: [desc(communicationLogs.createdAt)],
    limit: query.limit ?? DEFAULT_LOGS_LIMIT,
    with: {
      client: {
        columns: { id: true, name: true, company: true, email: true },
      },
      project: {
        columns: { id: true, name: true, slug: true },
      },
      invoice: {
        columns: {
          id: true,
          invoiceNumber: true,
          title: true,
          status: true,
          amount: true,
          amountPaid: true,
        },
      },
    },
  });

  return rows.map((r) => enrichLog(r as any));
};

export const updateLogService = async (
  userId: string,
  logId: string,
  patch: TUpdateLog
): Promise<LogWithRelations> => {
  const existing = await assertLogOwnership(userId, logId);

  if (patch.projectId !== undefined && patch.projectId !== null) {
    await assertProjectOwnership(userId, patch.projectId);
  }
  if (patch.invoiceId !== undefined && patch.invoiceId !== null) {
    await assertInvoiceOwnership(userId, patch.invoiceId);
  }

  const updateData: Partial<typeof communicationLogs.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (patch.channel !== undefined) updateData.channel = patch.channel;
  if (patch.summary !== undefined) updateData.summary = patch.summary;
  if (patch.projectId !== undefined) updateData.projectId = patch.projectId;
  if (patch.invoiceId !== undefined) updateData.invoiceId = patch.invoiceId;
  if (patch.followUpDate !== undefined) {
    updateData.followUpDate = patch.followUpDate;
  }
  if (patch.followUpCompleted !== undefined) {
    updateData.followUpCompleted = patch.followUpCompleted;
  }

  // Recomposition: if ANY structured field is provided, recompose the
  // whole agreedScope block. Fields that aren't provided are read from
  // the existing parsed structure (if any) or treated as absent.
  const hasStructuredField =
    patch.deliverables !== undefined ||
    patch.paymentTerms !== undefined ||
    patch.previewLink !== undefined;

  if (hasStructuredField) {
    const existingParsed = parseAgreedScope(
      existing.agreedScopeOrDecision
    );

    const composed = composeAgreedScope({
      deliverables:
        patch.deliverables !== undefined
          ? patch.deliverables
          : existingParsed?.deliverables ?? null,
      paymentTerms:
        patch.paymentTerms !== undefined
          ? patch.paymentTerms
          : existingParsed?.paymentTerms ?? null,
      previewLink:
        patch.previewLink !== undefined
          ? patch.previewLink
          : existingParsed?.previewLink ?? null,
    });

    // If all structured fields are now null, and only structured fields
    // were being cleared, allow the composed text to become null.
    updateData.agreedScopeOrDecision = composed;
  } else if (patch.agreedScopeOrDecision !== undefined) {
    updateData.agreedScopeOrDecision = patch.agreedScopeOrDecision;
  }

  await db
    .update(communicationLogs)
    .set(updateData)
    .where(eq(communicationLogs.id, logId));

  return getLogByIdService(userId, logId);
};

/**
 * Communication logs are a simple record type with no deletedAt column,
 * so this is a hard delete. That matches the intent — a log entry is a
 * historical event, not something to soft-delete and resurrect.
 */
export const deleteLogService = async (
  userId: string,
  logId: string
): Promise<void> => {
  await assertLogOwnership(userId, logId);
  await db
    .delete(communicationLogs)
    .where(eq(communicationLogs.id, logId));
};

// ============================================================================
// FOLLOW-UP COMPLETION
// ============================================================================

export const completeFollowUpService = async (
  userId: string,
  logId: string,
  input: TCompleteFollowUp
): Promise<LogWithRelations> => {
  const existing = await assertLogOwnership(userId, logId);

  if (!existing.followUpDate) {
    throw new CommunicationServiceError(
      "This log has no follow-up date to complete.",
      "INVALID_INPUT",
      400
    );
  }

  if (existing.followUpCompleted) {
    // Already completed — return as-is (idempotent).
    return getLogByIdService(userId, logId);
  }

  let newSummary = existing.summary;
  if (input.note && input.note.trim().length > 0) {
    newSummary = `${existing.summary}\n\nFollow-up note: ${input.note.trim()}`;
  }

  await db
    .update(communicationLogs)
    .set({
      followUpCompleted: true,
      summary: newSummary,
      updatedAt: new Date(),
    })
    .where(eq(communicationLogs.id, logId));

  return getLogByIdService(userId, logId);
};

// ============================================================================
// CLIENT LIST (enriched with communication stats)
// ============================================================================

export type ClientListItem = TSelectClient & {
  logCount: number;
  lastContactDate: string | null;
  lastContactChannel: TSelectCommunicationLog["channel"] | null;
  lastContactSummary: string | null;
  pendingFollowUps: number;
  overdueFollowUps: number;
  openInvoices: number;
  totalOutstanding: string;
};

export const listClientsWithStatsService = async (
  userId: string,
  query: TClientListQuery
): Promise<ClientListItem[]> => {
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

  const today = todayDateString();
  const clientIds = rows.map((c) => c.id);
  const clientIdsSql = sql.raw(
    `ARRAY[${clientIds.map((id) => `'${id}'::uuid`).join(",")}]`
  );

  // Log stats per client — single query, all clients.
  // `communicationLogs.clientId` is nullable in the schema, so we filter
  // non-null explicitly and guard the Map insert below.
  const logStats = await db
    .select({
      clientId: communicationLogs.clientId,
      logCount: count(),
      lastContactDate: sql<string>`MAX(${communicationLogs.createdAt})::text`,
    })
    .from(communicationLogs)
    .where(
      and(
        eq(communicationLogs.userId, userId),
        isNotNull(communicationLogs.clientId),
        sql`${communicationLogs.clientId} = ANY(${clientIdsSql})`
      )
    )
    .groupBy(communicationLogs.clientId);

  // Latest log per client — needs a window function or a per-client query.
  // We do a lightweight second query with DISTINCT ON.
  const latestLogs = await db
    .select({
      clientId: communicationLogs.clientId,
      channel: communicationLogs.channel,
      summary: communicationLogs.summary,
    })
    .from(communicationLogs)
    .where(
      and(
        eq(communicationLogs.userId, userId),
        isNotNull(communicationLogs.clientId),
        sql`${communicationLogs.clientId} = ANY(${clientIdsSql})`
      )
    )
    .orderBy(
      communicationLogs.clientId,
      desc(communicationLogs.createdAt)
    );

  // Deduplicate in JS to get first-per-client (already sorted).
  // Guard on clientId being non-null — the where clause already excludes
  // nulls, but TypeScript needs the runtime check for the Map key type.
  const latestByClient = new Map<
    string,
    { channel: TSelectCommunicationLog["channel"]; summary: string }
  >();
  for (const l of latestLogs) {
    if (l.clientId && !latestByClient.has(l.clientId)) {
      latestByClient.set(l.clientId, {
        channel: l.channel,
        summary: l.summary,
      });
    }
  }

  // Pending + overdue follow-ups per client.
  const followUpStats = await db
    .select({
      clientId: communicationLogs.clientId,
      pending: sql<number>`COUNT(*) FILTER (
        WHERE ${communicationLogs.followUpDate} >= ${today}
          AND ${communicationLogs.followUpCompleted} = false
      )::int`,
      overdue: sql<number>`COUNT(*) FILTER (
        WHERE ${communicationLogs.followUpDate} < ${today}
          AND ${communicationLogs.followUpCompleted} = false
      )::int`,
    })
    .from(communicationLogs)
    .where(
      and(
        eq(communicationLogs.userId, userId),
        isNotNull(communicationLogs.clientId),
        sql`${communicationLogs.clientId} = ANY(${clientIdsSql})`,
        isNotNull(communicationLogs.followUpDate)
      )
    )
    .groupBy(communicationLogs.clientId);

  // Open invoices + outstanding per client.
  // invoices.clientId is NOT NULL in the schema, so no guard needed here.
  const invoiceStats = await db
    .select({
      clientId: invoices.clientId,
      openInvoices: sql<number>`COUNT(*) FILTER (
        WHERE ${invoices.status} IN ('sent', 'overdue')
      )::int`,
      totalOutstanding: sql<string>`COALESCE(SUM(
        CASE WHEN ${invoices.status} IN ('sent', 'overdue')
          THEN ${invoices.amount} - ${invoices.amountPaid}
          ELSE 0
        END
      ), 0)::text`,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.userId, userId),
        sql`${invoices.clientId} = ANY(${clientIdsSql})`
      )
    )
    .groupBy(invoices.clientId);

  // Build maps with null guards on the nullable columns.
  const logMap = new Map<string, typeof logStats[number]>();
  for (const s of logStats) {
    if (s.clientId) logMap.set(s.clientId, s);
  }

  const followMap = new Map<string, typeof followUpStats[number]>();
  for (const s of followUpStats) {
    if (s.clientId) followMap.set(s.clientId, s);
  }

  const invoiceMap = new Map<string, typeof invoiceStats[number]>();
  for (const s of invoiceStats) {
    invoiceMap.set(s.clientId, s);
  }

  const enriched = rows.map((c) => {
    const ls = logMap.get(c.id);
    const fs = followMap.get(c.id);
    const is = invoiceMap.get(c.id);
    const latest = latestByClient.get(c.id);

    return {
      ...c,
      logCount: ls?.logCount ?? 0,
      lastContactDate: ls?.lastContactDate
        ? ls.lastContactDate.slice(0, 10)
        : null,
      lastContactChannel: latest?.channel ?? null,
      lastContactSummary: latest?.summary ?? null,
      pendingFollowUps: fs?.pending ?? 0,
      overdueFollowUps: fs?.overdue ?? 0,
      openInvoices: is?.openInvoices ?? 0,
      totalOutstanding: is?.totalOutstanding ?? "0.00",
    };
  });

  // Optionally drop clients with zero logs.
  if (query.includeNoLogs === "false") {
    return enriched.filter((c) => c.logCount > 0);
  }

  return enriched;
};

export type ClientDetail = ClientListItem & {
  logs: LogWithRelations[];
  pendingFollowUpsList: LogWithRelations[];
  overdueFollowUpsList: LogWithRelations[];
  openInvoicesList: Array<
    Pick<
      TSelectInvoice,
      "id" | "invoiceNumber" | "title" | "status" | "amount" | "amountPaid" | "dueDate"
    >
  >;
};

export const getClientDetailService = async (
  userId: string,
  clientId: string
): Promise<ClientDetail> => {
  const client = await assertClientOwnership(userId, clientId);

  const [allLogs, openInvoiceRows] = await Promise.all([
    listLogsService(userId, { clientId, limit: 200 }),
    db.query.invoices.findMany({
      where: and(
        eq(invoices.userId, userId),
        eq(invoices.clientId, clientId),
        or(
          eq(invoices.status, "sent"),
          eq(invoices.status, "overdue")
        )
      ),
      orderBy: [asc(invoices.dueDate)],
      columns: {
        id: true,
        invoiceNumber: true,
        title: true,
        status: true,
        amount: true,
        amountPaid: true,
        dueDate: true,
      },
    }),
  ]);

  const pendingFollowUpsList = allLogs.filter(
    (l) => l.followUpState === "pending"
  );
  const overdueFollowUpsList = allLogs.filter(
    (l) => l.followUpState === "overdue"
  );

  const lastLog = allLogs[0]; // listLogsService returns desc by createdAt

  const logCount = allLogs.length;
  const outstanding = openInvoiceRows.reduce((acc, inv) => {
    const amount = parseFloat(inv.amount);
    const paid = parseFloat(inv.amountPaid);
    return acc + Math.max(0, amount - paid);
  }, 0);

  return {
    ...client,
    logCount,
    lastContactDate: lastLog
      ? new Date(lastLog.createdAt).toISOString().slice(0, 10)
      : null,
    lastContactChannel: lastLog?.channel ?? null,
    lastContactSummary: lastLog?.summary ?? null,
    pendingFollowUps: pendingFollowUpsList.length,
    overdueFollowUps: overdueFollowUpsList.length,
    openInvoices: openInvoiceRows.length,
    totalOutstanding: outstanding.toFixed(2),
    logs: allLogs,
    pendingFollowUpsList,
    overdueFollowUpsList,
    openInvoicesList: openInvoiceRows,
  };
};

// ============================================================================
// FOLLOW-UPS FEED
// ============================================================================

export type FollowUpsFeed = {
  today: string;
  pending: LogWithRelations[];
  overdue: LogWithRelations[];
  completed: LogWithRelations[];
  counts: {
    pending: number;
    overdue: number;
    completed: number;
  };
};

export const getFollowUpsService = async (
  userId: string,
  query: TFollowUpsQuery
): Promise<FollowUpsFeed> => {
  const today = todayDateString();
  const windowDays = query.days ?? DEFAULT_FOLLOWUPS_DAYS;
  const windowEnd = addDaysToDate(today, windowDays);
  const includeCompleted = query.includeCompleted === "true";

  // Overdue: followUpDate < today AND NOT completed
  const overdueRows = await db.query.communicationLogs.findMany({
    where: and(
      eq(communicationLogs.userId, userId),
      isNotNull(communicationLogs.followUpDate),
      eq(communicationLogs.followUpCompleted, false),
      sql`${communicationLogs.followUpDate} < ${today}`
    ),
    orderBy: [asc(communicationLogs.followUpDate)],
    limit: query.limit ?? DEFAULT_FOLLOWUPS_LIMIT,
    with: {
      client: { columns: { id: true, name: true, company: true, email: true } },
      project: { columns: { id: true, name: true, slug: true } },
      invoice: {
        columns: {
          id: true,
          invoiceNumber: true,
          title: true,
          status: true,
          amount: true,
          amountPaid: true,
        },
      },
    },
  });

  // Pending: followUpDate BETWEEN today AND windowEnd, NOT completed
  const pendingRows = await db.query.communicationLogs.findMany({
    where: and(
      eq(communicationLogs.userId, userId),
      isNotNull(communicationLogs.followUpDate),
      eq(communicationLogs.followUpCompleted, false),
      gte(communicationLogs.followUpDate, today),
      lte(communicationLogs.followUpDate, windowEnd)
    ),
    orderBy: [asc(communicationLogs.followUpDate)],
    limit: query.limit ?? DEFAULT_FOLLOWUPS_LIMIT,
    with: {
      client: { columns: { id: true, name: true, company: true, email: true } },
      project: { columns: { id: true, name: true, slug: true } },
      invoice: {
        columns: {
          id: true,
          invoiceNumber: true,
          title: true,
          status: true,
          amount: true,
          amountPaid: true,
        },
      },
    },
  });

  // Completed (optional): all completed follow-ups, latest first
  let completedRows: typeof overdueRows = [];
  if (includeCompleted) {
    completedRows = await db.query.communicationLogs.findMany({
      where: and(
        eq(communicationLogs.userId, userId),
        eq(communicationLogs.followUpCompleted, true)
      ),
      orderBy: [desc(communicationLogs.updatedAt)],
      limit: 50,
      with: {
        client: {
          columns: { id: true, name: true, company: true, email: true },
        },
        project: { columns: { id: true, name: true, slug: true } },
        invoice: {
          columns: {
            id: true,
            invoiceNumber: true,
            title: true,
            status: true,
            amount: true,
            amountPaid: true,
          },
        },
      },
    });
  }

  const pending = pendingRows.map((r) => enrichLog(r as any));
  const overdue = overdueRows.map((r) => enrichLog(r as any));
  const completed = completedRows.map((r) => enrichLog(r as any));

  return {
    today,
    pending,
    overdue,
    completed,
    counts: {
      pending: pending.length,
      overdue: overdue.length,
      completed: completed.length,
    },
  };
};