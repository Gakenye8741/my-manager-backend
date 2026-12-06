import type { Request, RequestHandler, Response } from "express";

import {
  ReentryServiceError,
  createBookmarkService,
  deleteBookmarkService,
  getBookmarkByIdService,
  getRolloverPreviewService,
  listBookmarksService,
  resolveBookmarkService,
  rolloverSessionService,
  updateBookmarkService,
} from "./reentry.service";

import {
  createBookmarkSchema,
  listBookmarksQuerySchema,
  rolloverPreviewQuerySchema,
  rolloverSessionSchema,
  updateBookmarkSchema,
} from "../../validators/reentry.validator";

// ============================================================================
// HELPERS
// ============================================================================

const todayDateString = (): string => new Date().toISOString().slice(0, 10);

const getUserId = (req: Request): string => {
  const user = (req as any).user;
  if (!user?.id) {
    throw new ReentryServiceError(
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

  if (error instanceof ReentryServiceError) {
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
// BOOKMARKS
// ============================================================================

export const createBookmark: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = createBookmarkSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const bookmark = await createBookmarkService(userId, parsed.data);
    res.status(201).json({
      ...bookmark,
      message: "Last-stop bookmark saved. You can pick up here tomorrow.",
    });
  } catch (error) {
    respondWithError(
      res,
      "BOOKMARK CREATE ERROR",
      error,
      "Bookmark couldn't be saved. Try again."
    );
  }
};

export const listBookmarks: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = listBookmarksQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const items = await listBookmarksService(userId, parsed.data);
    res.status(200).json(items);
  } catch (error) {
    respondWithError(
      res,
      "BOOKMARK LIST ERROR",
      error,
      "Bookmarks couldn't load. Try again."
    );
  }
};

export const getBookmark: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const bookmark = await getBookmarkByIdService(userId, id);
    res.status(200).json(bookmark);
  } catch (error) {
    respondWithError(
      res,
      "BOOKMARK GET ERROR",
      error,
      "Bookmark couldn't load. Try again."
    );
  }
};

export const updateBookmark: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const parsed = updateBookmarkSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const bookmark = await updateBookmarkService(userId, id, parsed.data);
    res.status(200).json({
      ...bookmark,
      message: "Bookmark updated.",
    });
  } catch (error) {
    respondWithError(
      res,
      "BOOKMARK UPDATE ERROR",
      error,
      "Bookmark couldn't be updated. Try again."
    );
  }
};

export const deleteBookmark: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    await deleteBookmarkService(userId, id);
    res.status(204).send();
  } catch (error) {
    respondWithError(
      res,
      "BOOKMARK DELETE ERROR",
      error,
      "Bookmark couldn't be removed. Try again."
    );
  }
};

export const resolveBookmark: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);
    const id = requirePathParam(req, res);
    if (!id) return;

    const bookmark = await resolveBookmarkService(userId, id);
    res.status(200).json({
      ...bookmark,
      message: "Bookmark resolved. Welcome back.",
    });
  } catch (error) {
    respondWithError(
      res,
      "BOOKMARK RESOLVE ERROR",
      error,
      "Bookmark couldn't be resolved. Try again."
    );
  }
};

// ============================================================================
// SESSION ROLLOVER
// ============================================================================

export const getRolloverPreview: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = rolloverPreviewQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const date = parsed.data.date ?? todayDateString();
    const preview = await getRolloverPreviewService(userId, date);
    res.status(200).json(preview);
  } catch (error) {
    respondWithError(
      res,
      "ROLLOVER PREVIEW ERROR",
      error,
      "Rollover preview couldn't load. Try again."
    );
  }
};

export const rolloverSession: RequestHandler = async (req, res) => {
  try {
    const userId = getUserId(req);

    const parsed = rolloverSessionSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid input",
        details: parsed.error.issues,
      });
      return;
    }

    const result = await rolloverSessionService(userId, parsed.data);

    const message = (() => {
      const { succeeded, failed, requested } = result.summary;
      if (succeeded === requested) {
        return succeeded === 1
          ? "Task rolled over to tomorrow."
          : `All ${succeeded} tasks rolled over.`;
      }
      if (succeeded === 0) {
        return "No tasks could be rolled over. Check the list below.";
      }
      return `${succeeded} of ${requested} tasks rolled over. ${failed} couldn't be carried forward.`;
    })();

    res.status(200).json({
      ...result,
      message,
    });
  } catch (error) {
    respondWithError(
      res,
      "ROLLOVER ERROR",
      error,
      "Session rollover couldn't complete. Try again."
    );
  }
};