
import { Router } from "express";

import { requireAuth } from "../../middleware/bearAuth";

import {
    createProject,
    listProjects,
    getProject,
    updateProject,
    deleteProject,
    createBoardItem,
    listBoardItems,
    updateBoardItem,
    deleteBoardItem,
    createVentureNote,
    listVentureNotes,
    updateVentureNote,
    deleteVentureNote,
    createSnippet,
    listSnippets,
    getSnippet,
    updateSnippet,
    deleteSnippet,
} from "./build.controller";

// ============================================================================
// ROUTER
// ============================================================================

export const buildRouter = Router();

// Every route requires a signed-in user.
buildRouter.use(requireAuth);

// ==========================================
// PROJECT BOARDS
// ==========================================

// List every project owned by the signed-in user.
// Supports ?status=active|frozen|…, ?isVentureVault=true|false, ?search=text
buildRouter.get("/projects", listProjects);

// Create a new project.
// The slug is auto-derived from `name` when omitted.
buildRouter.post("/projects", createProject);

// Load a single project with its board items and vision notes embedded.
buildRouter.get("/projects/:id", getProject);

// Partially update a project.
// Frozen-state is reconciled (status/frozenUntil) so the CHECK constraint never fires.
buildRouter.patch("/projects/:id", updateProject);

// Delete a project.
// Board items and vision notes cascade automatically.
buildRouter.delete("/projects/:id", deleteProject);

// ==========================================
// BOARD ITEMS
// ==========================================

// List all board items for a given project, grouped by column.
buildRouter.get("/projects/:projectId/board", listBoardItems);

// Append a new feature / bug / task to the board.
// Auto-orders at the bottom of its column unless `sortOrder` is supplied.
buildRouter.post("/projects/:projectId/board", createBoardItem);

// Partially update a board item (title, details, column, sort order).
buildRouter.patch("/board/:id", updateBoardItem);

// Remove a board item permanently.
buildRouter.delete("/board/:id", deleteBoardItem);

// ==========================================
// STACK GROUP VISION VAULT
// ==========================================

// List every vision note for the user.
// Supports ?projectId=…, ?kind=…, ?isDone=true|false, ?search=text
buildRouter.get("/venture-notes", listVentureNotes);

// Save a vision note (brand asset, registration step, milestone, strategy…).
buildRouter.post("/venture-notes", createVentureNote);

// Partially update a vision note.
buildRouter.patch("/venture-notes/:id", updateVentureNote);

// Remove a vision note from the vault.
buildRouter.delete("/venture-notes/:id", deleteVentureNote);

// ==========================================
// SNIPPET & COMMAND LIBRARY
// ==========================================

// Search your snippet library.
// Supports ?search=…, ?tag=…, ?language=…, ?limit=1..100, ?offset=0..
buildRouter.get("/snippets", listSnippets);

// Save a new snippet.
buildRouter.post("/snippets", createSnippet);

// Load a single snippet by ID.
buildRouter.get("/snippets/:id", getSnippet);

// Partially update a snippet.
buildRouter.patch("/snippets/:id", updateSnippet);

// Remove a snippet permanently.
buildRouter.delete("/snippets/:id", deleteSnippet);

export default buildRouter;
