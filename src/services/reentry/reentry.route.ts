import { Router } from "express";

import { requireAuth } from "../../middleware/bearAuth";

import {
  createBookmark,
  deleteBookmark,
  getBookmark,
  getRolloverPreview,
  listBookmarks,
  resolveBookmark,
  rolloverSession,
  updateBookmark,
} from "./reentry.controller";

export const reentryRouter = Router();

// Every route requires a signed-in user.
reentryRouter.use(requireAuth);

// ==========================================
// LAST-STOP BOOKMARK
// ==========================================
reentryRouter.get("/bookmarks", listBookmarks);
reentryRouter.get("/bookmarks/:id", getBookmark);
reentryRouter.post("/bookmarks", createBookmark);
reentryRouter.patch("/bookmarks/:id", updateBookmark);
reentryRouter.delete("/bookmarks/:id", deleteBookmark);
reentryRouter.post("/bookmarks/:id/resolve", resolveBookmark);

// ==========================================
// SESSION ROLLOVER
// ==========================================
reentryRouter.get("/rollover/preview", getRolloverPreview);
reentryRouter.post("/rollover", rolloverSession);

export default reentryRouter;