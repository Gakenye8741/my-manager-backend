import type { RequestHandler, Request, Response } from "express";

import {
    BuildServiceError,
    createProjectService,
    listProjectsService,
    getProjectByIdService,
    updateProjectService,
    deleteProjectService,
    createBoardItemService,
    listBoardItemsService,
    updateBoardItemService,
    deleteBoardItemService,
    createVentureNoteService,
    listVentureNotesService,
    updateVentureNoteService,
    deleteVentureNoteService,
    createSnippetService,
    listSnippetsService,
    getSnippetByIdService,
    updateSnippetService,
    deleteSnippetService,
} from "./build.service";

import {
    projectCreateValidator,
    projectUpdateValidator,
    projectListQueryValidator,
    boardItemCreateValidator,
    boardItemUpdateValidator,
    ventureNoteCreateValidator,
    ventureNoteUpdateValidator,
    ventureNoteListQueryValidator,
    snippetCreateValidator,
    snippetUpdateValidator,
    snippetListQueryValidator,
    idParamValidator,
    projectIdParamValidator,
} from "../../validators/build.validator";

// ============================================================================
// SHARED HELPERS
// ============================================================================

const respondWithError = (
    res: Response,
    tag: string,
    error: unknown,
    fallback: string
): void => {
    console.error(`[${tag}]`, error);

    if (error instanceof BuildServiceError) {
        res.status(error.status).json({
            error: error.message,
            code: error.code,
        });
        return;
    }

    const message =
        error instanceof Error ? error.message : fallback;

    res.status(500).json({
        error: message || fallback,
        code: "INTERNAL_ERROR",
    });
};

const requireUserId = (req: Request): string => {
    const userId = (req as Request & { user?: { id?: string } }).user?.id;

    if (!userId) {
        throw new BuildServiceError(
            "You must be signed in to perform this action.",
            "INVALID_INPUT",
            401
        );
    }

    return userId;
};

// ============================================================================
// PROJECTS
// ============================================================================

export const createProject: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = projectCreateValidator.safeParse(req.body);

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });
            return;
        }

        const created = await createProjectService(userId, parsed.data);

        res.status(201).json({
            success: true,
            message: `Project "${created.name}" created successfully.`,
            data: created,
        });
    } catch (error) {
        respondWithError(
            res,
            "CREATE PROJECT ERROR",
            error,
            "Failed to create project"
        );
    }
};

export const listProjects: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = projectListQueryValidator.safeParse(req.query);

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid query",
                details: parsed.error.issues,
            });
            return;
        }

        const rows = await listProjectsService(userId, parsed.data);

        res.status(200).json({
            success: true,
            message:
                rows.length === 0
                    ? "No projects yet. Create one to get started."
                    : `Retrieved ${rows.length} project${rows.length === 1 ? "" : "s"}.`,
            count: rows.length,
            data: rows,
        });
    } catch (error) {
        respondWithError(
            res,
            "LIST PROJECTS ERROR",
            error,
            "Failed to list projects"
        );
    }
};

export const getProject: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = idParamValidator.safeParse(req.params);

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid project ID",
                details: parsed.error.issues,
            });
            return;
        }

        const project = await getProjectByIdService(
            userId,
            parsed.data.id
        );

        res.status(200).json({
            success: true,
            message: `Loaded project "${project.name}" with its board and vision notes.`,
            data: project,
        });
    } catch (error) {
        respondWithError(
            res,
            "GET PROJECT ERROR",
            error,
            "Failed to load project"
        );
    }
};

export const updateProject: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const paramsParsed = idParamValidator.safeParse(req.params);
        if (!paramsParsed.success) {
            res.status(400).json({
                error: "Invalid project ID",
                details: paramsParsed.error.issues,
            });
            return;
        }

        const bodyParsed = projectUpdateValidator.safeParse(req.body);
        if (!bodyParsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: bodyParsed.error.issues,
            });
            return;
        }

        const updated = await updateProjectService(
            userId,
            paramsParsed.data.id,
            bodyParsed.data
        );

        res.status(200).json({
            success: true,
            message: `Project "${updated.name}" updated successfully.`,
            data: updated,
        });
    } catch (error) {
        respondWithError(
            res,
            "UPDATE PROJECT ERROR",
            error,
            "Failed to update project"
        );
    }
};

export const deleteProject: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = idParamValidator.safeParse(req.params);
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid project ID",
                details: parsed.error.issues,
            });
            return;
        }

        await deleteProjectService(userId, parsed.data.id);

        res.status(200).json({
            success: true,
            message:
                "Project and all of its board items and vision notes were removed.",
        });
    } catch (error) {
        respondWithError(
            res,
            "DELETE PROJECT ERROR",
            error,
            "Failed to delete project"
        );
    }
};

// ============================================================================
// BOARD ITEMS
// ============================================================================

export const createBoardItem: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const paramsParsed = projectIdParamValidator.safeParse(
            req.params
        );
        if (!paramsParsed.success) {
            res.status(400).json({
                error: "Invalid project ID",
                details: paramsParsed.error.issues,
            });
            return;
        }

        const bodyParsed = boardItemCreateValidator.safeParse(req.body);
        if (!bodyParsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: bodyParsed.error.issues,
            });
            return;
        }

        const created = await createBoardItemService(
            userId,
            paramsParsed.data.projectId,
            bodyParsed.data
        );

        res.status(201).json({
            success: true,
            message: `Added "${created.title}" to the ${created.column.replace("_", " ")} column.`,
            data: created,
        });
    } catch (error) {
        respondWithError(
            res,
            "CREATE BOARD ITEM ERROR",
            error,
            "Failed to add board item"
        );
    }
};

export const listBoardItems: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = projectIdParamValidator.safeParse(req.params);
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid project ID",
                details: parsed.error.issues,
            });
            return;
        }

        const rows = await listBoardItemsService(
            userId,
            parsed.data.projectId
        );

        res.status(200).json({
            success: true,
            message:
                rows.length === 0
                    ? "This board is empty. Add a feature, bug, or task to begin."
                    : `Retrieved ${rows.length} board item${rows.length === 1 ? "" : "s"}.`,
            count: rows.length,
            data: rows,
        });
    } catch (error) {
        respondWithError(
            res,
            "LIST BOARD ITEMS ERROR",
            error,
            "Failed to list board items"
        );
    }
};

export const updateBoardItem: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const paramsParsed = idParamValidator.safeParse(req.params);
        if (!paramsParsed.success) {
            res.status(400).json({
                error: "Invalid board item ID",
                details: paramsParsed.error.issues,
            });
            return;
        }

        const bodyParsed = boardItemUpdateValidator.safeParse(req.body);
        if (!bodyParsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: bodyParsed.error.issues,
            });
            return;
        }

        const updated = await updateBoardItemService(
            userId,
            paramsParsed.data.id,
            bodyParsed.data
        );

        res.status(200).json({
            success: true,
            message: `Board item "${updated.title}" updated successfully.`,
            data: updated,
        });
    } catch (error) {
        respondWithError(
            res,
            "UPDATE BOARD ITEM ERROR",
            error,
            "Failed to update board item"
        );
    }
};

export const deleteBoardItem: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = idParamValidator.safeParse(req.params);
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid board item ID",
                details: parsed.error.issues,
            });
            return;
        }

        await deleteBoardItemService(userId, parsed.data.id);

        res.status(200).json({
            success: true,
            message: "Board item removed successfully.",
        });
    } catch (error) {
        respondWithError(
            res,
            "DELETE BOARD ITEM ERROR",
            error,
            "Failed to delete board item"
        );
    }
};

// ============================================================================
// VENTURE NOTES
// ============================================================================

export const createVentureNote: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = ventureNoteCreateValidator.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });
            return;
        }

        const created = await createVentureNoteService(
            userId,
            parsed.data
        );

        res.status(201).json({
            success: true,
            message: `Vision note "${created.title}" saved to your vault.`,
            data: created,
        });
    } catch (error) {
        respondWithError(
            res,
            "CREATE VENTURE NOTE ERROR",
            error,
            "Failed to save vision note"
        );
    }
};

export const listVentureNotes: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = ventureNoteListQueryValidator.safeParse(
            req.query
        );
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid query",
                details: parsed.error.issues,
            });
            return;
        }

        const rows = await listVentureNotesService(
            userId,
            parsed.data
        );

        res.status(200).json({
            success: true,
            message:
                rows.length === 0
                    ? "Your vision vault is empty. Capture the first idea."
                    : `Retrieved ${rows.length} vision note${rows.length === 1 ? "" : "s"}.`,
            count: rows.length,
            data: rows,
        });
    } catch (error) {
        respondWithError(
            res,
            "LIST VENTURE NOTES ERROR",
            error,
            "Failed to list vision notes"
        );
    }
};

export const updateVentureNote: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const paramsParsed = idParamValidator.safeParse(req.params);
        if (!paramsParsed.success) {
            res.status(400).json({
                error: "Invalid vision note ID",
                details: paramsParsed.error.issues,
            });
            return;
        }

        const bodyParsed = ventureNoteUpdateValidator.safeParse(
            req.body
        );
        if (!bodyParsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: bodyParsed.error.issues,
            });
            return;
        }

        const updated = await updateVentureNoteService(
            userId,
            paramsParsed.data.id,
            bodyParsed.data
        );

        res.status(200).json({
            success: true,
            message: `Vision note "${updated.title}" updated successfully.`,
            data: updated,
        });
    } catch (error) {
        respondWithError(
            res,
            "UPDATE VENTURE NOTE ERROR",
            error,
            "Failed to update vision note"
        );
    }
};

export const deleteVentureNote: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = idParamValidator.safeParse(req.params);
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid vision note ID",
                details: parsed.error.issues,
            });
            return;
        }

        await deleteVentureNoteService(userId, parsed.data.id);

        res.status(200).json({
            success: true,
            message: "Vision note removed from your vault.",
        });
    } catch (error) {
        respondWithError(
            res,
            "DELETE VENTURE NOTE ERROR",
            error,
            "Failed to delete vision note"
        );
    }
};

// ============================================================================
// SNIPPETS
// ============================================================================

export const createSnippet: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = snippetCreateValidator.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });
            return;
        }

        const created = await createSnippetService(userId, parsed.data);

        res.status(201).json({
            success: true,
            message: `Snippet "${created.title}" saved successfully.`,
            data: created,
        });
    } catch (error) {
        respondWithError(
            res,
            "CREATE SNIPPET ERROR",
            error,
            "Failed to save snippet"
        );
    }
};

export const listSnippets: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = snippetListQueryValidator.safeParse(req.query);
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid query",
                details: parsed.error.issues,
            });
            return;
        }

        const rows = await listSnippetsService(userId, parsed.data);

        res.status(200).json({
            success: true,
            message:
                rows.length === 0
                    ? "No snippets matched your search. Try a different keyword."
                    : `Retrieved ${rows.length} snippet${rows.length === 1 ? "" : "s"}.`,
            count: rows.length,
            data: rows,
        });
    } catch (error) {
        respondWithError(
            res,
            "LIST SNIPPETS ERROR",
            error,
            "Failed to list snippets"
        );
    }
};

export const getSnippet: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = idParamValidator.safeParse(req.params);
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid snippet ID",
                details: parsed.error.issues,
            });
            return;
        }

        const snippet = await getSnippetByIdService(
            userId,
            parsed.data.id
        );

        res.status(200).json({
            success: true,
            message: `Loaded snippet "${snippet.title}".`,
            data: snippet,
        });
    } catch (error) {
        respondWithError(
            res,
            "GET SNIPPET ERROR",
            error,
            "Failed to load snippet"
        );
    }
};

export const updateSnippet: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const paramsParsed = idParamValidator.safeParse(req.params);
        if (!paramsParsed.success) {
            res.status(400).json({
                error: "Invalid snippet ID",
                details: paramsParsed.error.issues,
            });
            return;
        }

        const bodyParsed = snippetUpdateValidator.safeParse(req.body);
        if (!bodyParsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: bodyParsed.error.issues,
            });
            return;
        }

        const updated = await updateSnippetService(
            userId,
            paramsParsed.data.id,
            bodyParsed.data
        );

        res.status(200).json({
            success: true,
            message: `Snippet "${updated.title}" updated successfully.`,
            data: updated,
        });
    } catch (error) {
        respondWithError(
            res,
            "UPDATE SNIPPET ERROR",
            error,
            "Failed to update snippet"
        );
    }
};

export const deleteSnippet: RequestHandler = async (req, res) => {
    try {
        const userId = requireUserId(req);

        const parsed = idParamValidator.safeParse(req.params);
        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid snippet ID",
                details: parsed.error.issues,
            });
            return;
        }

        await deleteSnippetService(userId, parsed.data.id);

        res.status(200).json({
            success: true,
            message: "Snippet removed from your library.",
        });
    } catch (error) {
        respondWithError(
            res,
            "DELETE SNIPPET ERROR",
            error,
            "Failed to delete snippet"
        );
    }
};