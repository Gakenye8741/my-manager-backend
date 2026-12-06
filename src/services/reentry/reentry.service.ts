import {
  and,
  asc,
  desc,
  eq,
  isNull,
} from "drizzle-orm";

import db from "../../drizzle/db";
import {
  TSelectContextBookmark,
  TSelectDailyTask,
  contextBookmarks,
  dailyTasks,
  projects,
} from "../../drizzle/schema";

import {
  rolloverDailyTaskService,
  RoutineServiceError,
} from "../routine/routine.service";

import type {
  TCreateBookmark,
  TListBookmarksQuery,
  TRolloverSession,
  TUpdateBookmark,
} from "../../validators/reentry.validator";

// ============================================================================
// CONSTANTS
// ============================================================================

const DEFAULT_BOOKMARK_LIMIT = 100;

// ============================================================================
// ERRORS
// ============================================================================

export type ReentryErrorCode =
  | "BOOKMARK_NOT_FOUND"
  | "PROJECT_NOT_FOUND"
  | "INVALID_INPUT";

export class ReentryServiceError extends Error {
  public readonly code: ReentryErrorCode;
  public readonly status: number;

  constructor(message: string, code: ReentryErrorCode, status = 400) {
    super(message);
    this.name = "ReentryServiceError";
    this.code = code;
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

const assertBookmarkOwnership = async (
  userId: string,
  id: string
): Promise<TSelectContextBookmark> => {
  const bookmark = await db.query.contextBookmarks.findFirst({
    where: and(
      eq(contextBookmarks.id, id),
      eq(contextBookmarks.userId, userId),
      isNull(contextBookmarks.deletedAt)
    ),
  });
  if (!bookmark) {
    throw new ReentryServiceError(
      "Bookmark not found.",
      "BOOKMARK_NOT_FOUND",
      404
    );
  }
  return bookmark;
};

const assertProjectOwnership = async (
  userId: string,
  projectId: string
): Promise<void> => {
  const project = await db.query.projects.findFirst({
    where: and(
      eq(projects.id, projectId),
      eq(projects.userId, userId)
    ),
    columns: { id: true },
  });
  if (!project) {
    throw new ReentryServiceError(
      "Project not found.",
      "PROJECT_NOT_FOUND",
      404
    );
  }
};

// ============================================================================
// BOOKMARKS
// ============================================================================

export const createBookmarkService = async (
  userId: string,
  input: TCreateBookmark
): Promise<TSelectContextBookmark> => {
  if (input.projectId) {
    await assertProjectOwnership(userId, input.projectId);
  }

  const [created] = await db
    .insert(contextBookmarks)
    .values({
      userId,
      contextLabel: input.contextLabel,
      projectId: input.projectId ?? null,
      lastFileOrArea: input.lastFileOrArea ?? null,
      lastStopSummary: input.lastStopSummary,
      nextResumeCommand: input.nextResumeCommand ?? null,
      blockerNote: input.blockerNote ?? null,
      metadata: input.metadata ?? null,
    })
    .returning();

  return created;
};

export const getBookmarkByIdService = async (
  userId: string,
  id: string
): Promise<TSelectContextBookmark> => assertBookmarkOwnership(userId, id);

export const listBookmarksService = async (
  userId: string,
  query: TListBookmarksQuery
): Promise<TSelectContextBookmark[]> => {
  const conditions = [
    eq(contextBookmarks.userId, userId),
    isNull(contextBookmarks.deletedAt),
  ];

  if (query.includeResolved !== "true") {
    conditions.push(eq(contextBookmarks.isResolved, false));
  }

  if (query.projectId) {
    conditions.push(eq(contextBookmarks.projectId, query.projectId));
  }

  return db.query.contextBookmarks.findMany({
    where: and(...conditions),
    orderBy: [
      // Unresolved first (false < true in Postgres), then most recent.
      asc(contextBookmarks.isResolved),
      desc(contextBookmarks.updatedAt),
    ],
    limit: query.limit ?? DEFAULT_BOOKMARK_LIMIT,
  });
};

export const updateBookmarkService = async (
  userId: string,
  id: string,
  patch: TUpdateBookmark
): Promise<TSelectContextBookmark> => {
  await assertBookmarkOwnership(userId, id);

  if (patch.projectId !== undefined && patch.projectId !== null) {
    await assertProjectOwnership(userId, patch.projectId);
  }

  const [updated] = await db
    .update(contextBookmarks)
    .set({
      ...patch,
      updatedAt: new Date(),
    })
    .where(eq(contextBookmarks.id, id))
    .returning();

  return updated;
};

export const deleteBookmarkService = async (
  userId: string,
  id: string
): Promise<void> => {
  await assertBookmarkOwnership(userId, id);
  await db
    .update(contextBookmarks)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(contextBookmarks.id, id));
};

/**
 * Convenience shortcut — the "I'm back, I've resumed" action.
 * Marks the bookmark as resolved so it drops out of the default list.
 */
export const resolveBookmarkService = async (
  userId: string,
  id: string
): Promise<TSelectContextBookmark> => {
  await assertBookmarkOwnership(userId, id);

  const [updated] = await db
    .update(contextBookmarks)
    .set({ isResolved: true, updatedAt: new Date() })
    .where(eq(contextBookmarks.id, id))
    .returning();

  return updated;
};

// ============================================================================
// SESSION ROLLOVER
// ============================================================================

export type RolloverPreview = {
  date: string;
  unfinished: TSelectDailyTask[];
  alreadyRolled: TSelectDailyTask[];
  summary: {
    totalTasks: number;
    unfinishedCount: number;
    alreadyRolledCount: number;
  };
};

/**
 * Lists what's available to roll over for a given date.
 * "Unfinished" = status is todo / in_progress / blocked (not done, not rolled).
 */
export const getRolloverPreviewService = async (
  userId: string,
  date: string
): Promise<RolloverPreview> => {
  const allTasks = await db.query.dailyTasks.findMany({
    where: and(
      eq(dailyTasks.userId, userId),
      eq(dailyTasks.scheduledDate, date),
      isNull(dailyTasks.deletedAt)
    ),
    orderBy: [asc(dailyTasks.createdAt)],
  });

  const unfinished = allTasks.filter(
    (t) => t.status !== "done" && t.status !== "rolled_over"
  );
  const alreadyRolled = allTasks.filter((t) => t.status === "rolled_over");

  return {
    date,
    unfinished,
    alreadyRolled,
    summary: {
      totalTasks: allTasks.length,
      unfinishedCount: unfinished.length,
      alreadyRolledCount: alreadyRolled.length,
    },
  };
};

export type RolloverSuccess = {
  taskId: string;
  original: TSelectDailyTask;
  created: TSelectDailyTask;
};

export type RolloverFailure = {
  taskId: string;
  code: string;
  message: string;
};

export type RolloverResult = {
  rolledOver: RolloverSuccess[];
  failed: RolloverFailure[];
  summary: {
    requested: number;
    succeeded: number;
    failed: number;
    targetDate?: string;
  };
};

/**
 * Bulk-rollover a list of tasks.
 *
 * Delegates to `rolloverDailyTaskService` (from the routine module) for
 * each entry — that service already handles:
 *   - rejecting done / already-rolled tasks
 *   - rejecting past target dates
 *   - the transactional original-mark + new-task-create
 *   - the `rolledOverFromId` link
 *
 * A failure on one task does NOT abort the batch — each entry is handled
 * independently, and per-task errors are reported so the frontend can
 * show them inline.
 */
export const rolloverSessionService = async (
  userId: string,
  input: TRolloverSession
): Promise<RolloverResult> => {
  const rolledOver: RolloverSuccess[] = [];
  const failed: RolloverFailure[] = [];

  for (const entry of input.tasks) {
    try {
      const result = await rolloverDailyTaskService(userId, entry.taskId, {
        reason: entry.reason,
        targetDate: input.targetDate,
        targetShiftMode: input.targetShiftMode,
      });

      rolledOver.push({
        taskId: entry.taskId,
        original: result.original,
        created: result.created,
      });
    } catch (err) {
      if (err instanceof RoutineServiceError) {
        failed.push({
          taskId: entry.taskId,
          code: err.code,
          message: err.message,
        });
      } else {
        console.error("[ROLLOVER ENTRY ERROR]", entry.taskId, err);
        failed.push({
          taskId: entry.taskId,
          code: "UNKNOWN_ERROR",
          message: "Rollover failed unexpectedly.",
        });
      }
    }
  }

  return {
    rolledOver,
    failed,
    summary: {
      requested: input.tasks.length,
      succeeded: rolledOver.length,
      failed: failed.length,
      targetDate: input.targetDate,
    },
  };
};