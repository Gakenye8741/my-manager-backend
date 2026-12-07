import { and, eq, ilike, sql, desc, or, isNull } from "drizzle-orm";

import db from "../../drizzle/db";
import {
    clients,
    codeSnippets,
    projectBoardItems,
    projects,
    ventureNotes,
    type TSelectProject,
    type TSelectProjectBoardItem,
    type TSelectVentureNote,
    type TSelectCodeSnippet,
} from "../../drizzle/schema";

import type {
    TProjectCreate,
    TProjectUpdate,
    TProjectListQuery,
    TBoardItemCreate,
    TBoardItemUpdate,
    TVentureNoteCreate,
    TVentureNoteUpdate,
    TVentureNoteListQuery,
    TSnippetCreate,
    TSnippetUpdate,
    TSnippetListQuery,
} from "../../validators/build.validator";

// ============================================================================
// CONSTANTS
// ============================================================================

const MAX_SLUG_LENGTH = 80;
const MAX_SLUG_ATTEMPTS = 50;

// ============================================================================
// ERRORS
// ============================================================================

export type BuildErrorCode =
    | "INVALID_INPUT"
    | "PROJECT_NOT_FOUND"
    | "PROJECT_SLUG_TAKEN"
    | "CLIENT_NOT_FOUND"
    | "BOARD_ITEM_NOT_FOUND"
    | "VENTURE_NOTE_NOT_FOUND"
    | "SNIPPET_NOT_FOUND"
    | "INTERNAL_ERROR";

export class BuildServiceError extends Error {
    public readonly code: BuildErrorCode;
    public readonly status: number;

    constructor(
        message: string,
        code: BuildErrorCode,
        status = 400
    ) {
        super(message);

        this.name = "BuildServiceError";
        this.code = code;
        this.status = status;

        Object.setPrototypeOf(this, new.target.prototype);
    }
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

/**
 * Extracts Postgres error info, unwrapping Drizzle's `cause`.
 */
const getPgError = (
    err: unknown
): { code?: string; constraint?: string } => {
    if (!err || typeof err !== "object") return {};

    const error = err as {
        code?: string;
        constraint?: string;
        cause?: { code?: string; constraint?: string };
    };

    return error.cause?.code ? error.cause : error;
};

/**
 * Derives a URL-safe slug from a free-form project name.
 */
const slugify = (name: string): string => {
    const base = name
        .toLowerCase()
        .trim()
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "") // strip accents
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, MAX_SLUG_LENGTH);

    return base || "project";
};

/**
 * Confirms the requested slug is unused for this user. When `autoSuffix` is
 * true (auto-generation path) we try `base-2`, `base-3` … before giving up.
 * When false (explicit slug path) we fail fast so the caller can surface a
 * clear conflict message.
 */
const resolveUniqueSlug = async (
    userId: string,
    desired: string,
    autoSuffix: boolean
): Promise<string> => {
    let candidate = desired;

    for (let attempt = 1; attempt <= MAX_SLUG_ATTEMPTS; attempt++) {
        const clash = await db.query.projects.findFirst({
            where: and(
                eq(projects.userId, userId),
                eq(projects.slug, candidate)
            ),
            columns: { id: true },
        });

        if (!clash) return candidate;

        if (!autoSuffix) {
            throw new BuildServiceError(
                `You already have a project with the slug "${desired}". Choose a different slug.`,
                "PROJECT_SLUG_TAKEN",
                409
            );
        }

        candidate = `${desired}-${attempt + 1}`;
    }

    throw new BuildServiceError(
        "Could not derive a unique slug from that project name. Please provide a slug manually.",
        "PROJECT_SLUG_TAKEN",
        409
    );
};

/**
 * Loads a project owned by the given user. Throws a 404 otherwise.
 * Used by every nested resource (board items, venture notes).
 */
const assertProjectOwnership = async (
    userId: string,
    projectId: string
): Promise<TSelectProject> => {
    const project = await db.query.projects.findFirst({
        where: and(
            eq(projects.id, projectId),
            eq(projects.userId, userId)
        ),
    });

    if (!project) {
        throw new BuildServiceError(
            "Project not found",
            "PROJECT_NOT_FOUND",
            404
        );
    }

    return project;
};

/**
 * Loads a board item scoped to the current user (via its parent project).
 */
const assertBoardItemOwnership = async (
    userId: string,
    itemId: string
): Promise<{
    item: TSelectProjectBoardItem;
    project: TSelectProject;
}> => {
    const item = await db.query.projectBoardItems.findFirst({
        where: eq(projectBoardItems.id, itemId),
        with: { project: true },
    });

    if (!item || item.project.userId !== userId) {
        throw new BuildServiceError(
            "Board item not found",
            "BOARD_ITEM_NOT_FOUND",
            404
        );
    }

    const { project, ...rest } = item;

    return { item: rest as TSelectProjectBoardItem, project };
};

/**
 * Loads a venture note owned by the user.
 */
const assertVentureNoteOwnership = async (
    userId: string,
    noteId: string
): Promise<TSelectVentureNote> => {
    const note = await db.query.ventureNotes.findFirst({
        where: and(
            eq(ventureNotes.id, noteId),
            eq(ventureNotes.userId, userId)
        ),
    });

    if (!note) {
        throw new BuildServiceError(
            "Vision note not found",
            "VENTURE_NOTE_NOT_FOUND",
            404
        );
    }

    return note;
};

/**
 * Loads a snippet owned by the user.
 */
const assertSnippetOwnership = async (
    userId: string,
    snippetId: string
): Promise<TSelectCodeSnippet> => {
    const snippet = await db.query.codeSnippets.findFirst({
        where: and(
            eq(codeSnippets.id, snippetId),
            eq(codeSnippets.userId, userId)
        ),
    });

    if (!snippet) {
        throw new BuildServiceError(
            "Snippet not found",
            "SNIPPET_NOT_FOUND",
            404
        );
    }

    return snippet;
};

/**
 * Confirms a `clientId` belongs to the user before assigning it to a project.
 * Prevents cross-tenant client attachment.
 */
const assertClientOwnership = async (
    userId: string,
    clientId: string
): Promise<void> => {
    const client = await db.query.clients.findFirst({
        where: and(
            eq(clients.id, clientId),
            eq(clients.userId, userId)
        ),
        columns: { id: true },
    });

    if (!client) {
        throw new BuildServiceError(
            "The selected client does not exist or belongs to another account.",
            "CLIENT_NOT_FOUND",
            404
        );
    }
};

/**
 * Reconciles `status` + `frozenUntil` so the DB CHECK constraint never trips.
 * - Truthy `frozenUntil` forces `status` to `frozen`.
 * - Any non-frozen status clears `frozenUntil`.
 */
const reconcileFrozenState = <
    T extends { status?: string; frozenUntil?: string | null }
>(
    input: T
): T => {
    const out: any = { ...input };

    if (out.frozenUntil) {
        out.status = "frozen";
    }

    if (out.status && out.status !== "frozen") {
        out.frozenUntil = null;
    }

    return out as T;
};

/**
 * Converts an ISO date string to a Date for Drizzle `date` columns, or null.
 */
const toDateOrNull = (value?: string | null): Date | null =>
    value ? new Date(`${value}T00:00:00Z`) : null;

// ============================================================================
// PROJECTS
// ============================================================================

/**
 * Creates a project with derived slug + reconciled frozen state.
 * Client-supplied IDs are accepted (offline-first convention).
 */
export const createProjectService = async (
    userId: string,
    input: TProjectCreate
): Promise<TSelectProject> => {
    if (input.clientId) {
        await assertClientOwnership(userId, input.clientId);
    }

    const wasExplicitSlug = input.slug !== undefined;
    const baseSlug = input.slug ?? slugify(input.name);

    const slug = await resolveUniqueSlug(
        userId,
        baseSlug,
        !wasExplicitSlug
    );

    const reconciled = reconcileFrozenState({
        status: input.status,
        frozenUntil: input.frozenUntil ?? null,
    });

    try {
        const [created] = await db
            .insert(projects)
            .values({
                ...(input.id ? { id: input.id } : {}),
                userId,
                clientId: input.clientId ?? null,
                name: input.name,
                slug,
                description: input.description ?? null,
                status: reconciled.status,
                frozenUntil: toDateOrNull(reconciled.frozenUntil) as any,
                isVentureVault: input.isVentureVault ?? false,
                repoUrl: input.repoUrl ?? null,
                liveUrl: input.liveUrl ?? null,
                techStack: input.techStack ?? [],
                nextThreeActions: input.nextThreeActions ?? [],
            })
            .returning();

        return created;
    } catch (err) {
        const pg = getPgError(err);

        if (pg.code === "23505" && (pg.constraint ?? "").includes("slug")) {
            throw new BuildServiceError(
                "That project slug is already in use.",
                "PROJECT_SLUG_TAKEN",
                409
            );
        }

        throw err;
    }
};

/**
 * Lists projects owned by the user. Optional status / vault / text filters.
 */
export const listProjectsService = async (
    userId: string,
    query: TProjectListQuery
): Promise<
    (TSelectProject & {
        boardItems: TSelectProjectBoardItem[];
        ventureNotes: TSelectVentureNote[];
    })[]
> => {
    const conditions = [eq(projects.userId, userId)];

    if (query.status) {
        conditions.push(eq(projects.status, query.status));
    }

    if (query.isVentureVault === "true") {
        conditions.push(eq(projects.isVentureVault, true));
    } else if (query.isVentureVault === "false") {
        conditions.push(eq(projects.isVentureVault, false));
    }

    if (query.search) {
        const term = `%${query.search}%`;
        conditions.push(
            or(
                ilike(projects.name, term),
                ilike(projects.description, term)
            ) as any
        );
    }

    return db.query.projects.findMany({
        where: and(...conditions),
        with: {
            boardItems: {
                orderBy: (items, { asc }) => [
                    asc(items.column),
                    asc(items.sortOrder),
                ],
            },
            ventureNotes: {
                orderBy: (notes, { asc }) => [
                    asc(notes.sortOrder),
                    asc(notes.createdAt),
                ],
            },
        },
        orderBy: [desc(projects.updatedAt)],
    });
};

/**
 * Full project with nested board items and venture notes.
 */
export const getProjectByIdService = async (
    userId: string,
    projectId: string
): Promise<
    TSelectProject & {
        boardItems: TSelectProjectBoardItem[];
        ventureNotes: TSelectVentureNote[];
    }
> => {
    const project = await db.query.projects.findFirst({
        where: and(
            eq(projects.id, projectId),
            eq(projects.userId, userId)
        ),
        with: {
            boardItems: {
                orderBy: (items, { asc }) => [
                    asc(items.column),
                    asc(items.sortOrder),
                ],
            },
            ventureNotes: {
                orderBy: (notes, { asc }) => [
                    asc(notes.sortOrder),
                    asc(notes.createdAt),
                ],
            },
        },
    });

    if (!project) {
        throw new BuildServiceError(
            "Project not found",
            "PROJECT_NOT_FOUND",
            404
        );
    }

    return project;
};

/**
 * Partial update with slug uniqueness + frozen state reconciliation.
 */
export const updateProjectService = async (
    userId: string,
    projectId: string,
    patch: TProjectUpdate
): Promise<TSelectProject> => {
    const existing = await assertProjectOwnership(userId, projectId);

    if (patch.clientId) {
        await assertClientOwnership(userId, patch.clientId);
    }

    const updates: Record<string, unknown> = {};

    if (patch.name !== undefined) updates.name = patch.name;
    if (patch.description !== undefined) updates.description = patch.description;
    if (patch.clientId !== undefined) updates.clientId = patch.clientId;
    if (patch.isVentureVault !== undefined)
        updates.isVentureVault = patch.isVentureVault;
    if (patch.repoUrl !== undefined) updates.repoUrl = patch.repoUrl;
    if (patch.liveUrl !== undefined) updates.liveUrl = patch.liveUrl;
    if (patch.techStack !== undefined) updates.techStack = patch.techStack;
    if (patch.nextThreeActions !== undefined)
        updates.nextThreeActions = patch.nextThreeActions;

    if (patch.slug !== undefined && patch.slug !== existing.slug) {
        updates.slug = await resolveUniqueSlug(
            userId,
            patch.slug,
            false // explicit slug on update → hard conflict
        );
    }

    // Reconcile frozen state in one place so the DB CHECK never fires.
    const reconciled = reconcileFrozenState({
        status: patch.status ?? existing.status,
        frozenUntil:
            patch.frozenUntil !== undefined
                ? patch.frozenUntil
                : existing.frozenUntil
                    ? existing.frozenUntil.toString().slice(0, 10)
                    : null,
    });

    if (patch.status !== undefined) {
        updates.status = reconciled.status;
    }
    if (patch.frozenUntil !== undefined) {
        updates.frozenUntil = toDateOrNull(reconciled.frozenUntil);
    }

    try {
        const [updated] = await db
            .update(projects)
            .set(updates)
            .where(
                and(
                    eq(projects.id, projectId),
                    eq(projects.userId, userId)
                )
            )
            .returning();

        return updated;
    } catch (err) {
        const pg = getPgError(err);

        if (pg.code === "23505" && (pg.constraint ?? "").includes("slug")) {
            throw new BuildServiceError(
                "That project slug is already in use.",
                "PROJECT_SLUG_TAKEN",
                409
            );
        }

        throw err;
    }
};

/**
 * Hard-deletes a project. Board items and venture notes cascade via FK.
 */
export const deleteProjectService = async (
    userId: string,
    projectId: string
): Promise<void> => {
    await assertProjectOwnership(userId, projectId);

    await db
        .delete(projects)
        .where(
            and(
                eq(projects.id, projectId),
                eq(projects.userId, userId)
            )
        );
};

// ============================================================================
// BOARD ITEMS
// ============================================================================

/**
 * Appends a new board item to the given column. If `sortOrder` is omitted,
 * the item is placed after the current last item in that column.
 */
export const createBoardItemService = async (
    userId: string,
    projectId: string,
    input: TBoardItemCreate
): Promise<TSelectProjectBoardItem> => {
    await assertProjectOwnership(userId, projectId);

    let sortOrder = input.sortOrder;

    if (sortOrder === undefined) {
        const [row] = await db
            .select({
                maxOrder: sql<number>`COALESCE(MAX(${projectBoardItems.sortOrder}), -1)`,
            })
            .from(projectBoardItems)
            .where(
                and(
                    eq(projectBoardItems.projectId, projectId),
                    eq(projectBoardItems.column, input.column)
                )
            );

        sortOrder = (row?.maxOrder ?? -1) + 1;
    }

    const [created] = await db
        .insert(projectBoardItems)
        .values({
            ...(input.id ? { id: input.id } : {}),
            projectId,
            title: input.title,
            details: input.details ?? null,
            column: input.column,
            sortOrder,
        })
        .returning();

    return created;
};

/**
 * Lists board items for a project, grouped by column, ordered by sortOrder.
 */
export const listBoardItemsService = async (
    userId: string,
    projectId: string
): Promise<TSelectProjectBoardItem[]> => {
    await assertProjectOwnership(userId, projectId);

    return db.query.projectBoardItems.findMany({
        where: eq(projectBoardItems.projectId, projectId),
        orderBy: (items, { asc }) => [
            asc(items.column),
            asc(items.sortOrder),
        ],
    });
};

/**
 * Partial update for a board item.
 */
export const updateBoardItemService = async (
    userId: string,
    itemId: string,
    patch: TBoardItemUpdate
): Promise<TSelectProjectBoardItem> => {
    const { item } = await assertBoardItemOwnership(userId, itemId);

    const [updated] = await db
        .update(projectBoardItems)
        .set({
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.details !== undefined ? { details: patch.details } : {}),
            ...(patch.column !== undefined ? { column: patch.column } : {}),
            ...(patch.sortOrder !== undefined
                ? { sortOrder: patch.sortOrder }
                : {}),
        })
        .where(eq(projectBoardItems.id, item.id))
        .returning();

    return updated;
};

/**
 * Hard-deletes a board item.
 */
export const deleteBoardItemService = async (
    userId: string,
    itemId: string
): Promise<void> => {
    const { item } = await assertBoardItemOwnership(userId, itemId);

    await db
        .delete(projectBoardItems)
        .where(eq(projectBoardItems.id, item.id));
};

// ============================================================================
// VENTURE NOTES (VISION VAULT)
// ============================================================================

/**
 * Creates a vision note. If a `projectId` is supplied, its ownership is checked.
 */
export const createVentureNoteService = async (
    userId: string,
    input: TVentureNoteCreate
): Promise<TSelectVentureNote> => {
    if (input.projectId) {
        await assertProjectOwnership(userId, input.projectId);
    }

    const [created] = await db
        .insert(ventureNotes)
        .values({
            ...(input.id ? { id: input.id } : {}),
            userId,
            projectId: input.projectId ?? null,
            kind: input.kind,
            title: input.title,
            body: input.body ?? null,
            isDone: input.isDone ?? false,
            dueDate: toDateOrNull(input.dueDate) as any,
            sortOrder: input.sortOrder ?? 0,
        })
        .returning();

    return created;
};

/**
 * Lists all vision notes for the user, optionally filtered by project, kind,
 * completion state, or free text.
 */
export const listVentureNotesService = async (
    userId: string,
    query: TVentureNoteListQuery
): Promise<TSelectVentureNote[]> => {
    const conditions = [eq(ventureNotes.userId, userId)];

    if (query.projectId) {
        conditions.push(eq(ventureNotes.projectId, query.projectId));
    }

    if (query.kind) {
        conditions.push(eq(ventureNotes.kind, query.kind));
    }

    if (query.isDone === "true") {
        conditions.push(eq(ventureNotes.isDone, true));
    } else if (query.isDone === "false") {
        conditions.push(eq(ventureNotes.isDone, false));
    }

    if (query.search) {
        const term = `%${query.search}%`;
        conditions.push(
            or(
                ilike(ventureNotes.title, term),
                ilike(ventureNotes.body, term)
            ) as any
        );
    }

    return db.query.ventureNotes.findMany({
        where: and(...conditions),
        orderBy: (notes, { asc }) => [
            asc(notes.sortOrder),
            asc(notes.createdAt),
        ],
    });
};

/**
 * Partial update for a vision note.
 */
export const updateVentureNoteService = async (
    userId: string,
    noteId: string,
    patch: TVentureNoteUpdate
): Promise<TSelectVentureNote> => {
    const existing = await assertVentureNoteOwnership(userId, noteId);

    if (patch.projectId) {
        await assertProjectOwnership(userId, patch.projectId);
    }

    const [updated] = await db
        .update(ventureNotes)
        .set({
            ...(patch.projectId !== undefined
                ? { projectId: patch.projectId }
                : {}),
            ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.body !== undefined ? { body: patch.body } : {}),
            ...(patch.isDone !== undefined ? { isDone: patch.isDone } : {}),
            ...(patch.dueDate !== undefined
                ? { dueDate: toDateOrNull(patch.dueDate) as any }
                : {}),
            ...(patch.sortOrder !== undefined
                ? { sortOrder: patch.sortOrder }
                : {}),
        })
        .where(eq(ventureNotes.id, existing.id))
        .returning();

    return updated;
};

/**
 * Hard-deletes a vision note.
 */
export const deleteVentureNoteService = async (
    userId: string,
    noteId: string
): Promise<void> => {
    const existing = await assertVentureNoteOwnership(userId, noteId);

    await db.delete(ventureNotes).where(eq(ventureNotes.id, existing.id));
};

// ============================================================================
// SNIPPETS
// ============================================================================

/**
 * Creates a snippet. `tags` defaults to `[]`.
 */
export const createSnippetService = async (
    userId: string,
    input: TSnippetCreate
): Promise<TSelectCodeSnippet> => {
    const [created] = await db
        .insert(codeSnippets)
        .values({
            ...(input.id ? { id: input.id } : {}),
            userId,
            title: input.title,
            languageOrShell: input.languageOrShell,
            commandOrCode: input.commandOrCode,
            explanation: input.explanation ?? null,
            tags: input.tags ?? [],
        })
        .returning();

    return created;
};

/**
 * Lists snippets with search, tag filter, language filter and pagination.
 * Uses `ilike` for text search — safe with the existing GIN trigger index.
 */
export const listSnippetsService = async (
    userId: string,
    query: TSnippetListQuery
): Promise<TSelectCodeSnippet[]> => {
    const conditions = [eq(codeSnippets.userId, userId)];

    if (query.search) {
        const term = `%${query.search}%`;
        conditions.push(
            or(
                ilike(codeSnippets.title, term),
                ilike(codeSnippets.commandOrCode, term),
                ilike(codeSnippets.explanation, term)
            ) as any
        );
    }

    if (query.tag) {
        conditions.push(
            sql`${codeSnippets.tags} @> ARRAY[${query.tag}]::text[]` as any
        );
    }

    if (query.language) {
        conditions.push(
            eq(codeSnippets.languageOrShell, query.language)
        );
    }

    return db.query.codeSnippets.findMany({
        where: and(...conditions),
        orderBy: [desc(codeSnippets.updatedAt)],
        limit: query.limit,
        offset: query.offset,
    });
};

/**
 * Full snippet by ID (scoped to the user).
 */
export const getSnippetByIdService = async (
    userId: string,
    snippetId: string
): Promise<TSelectCodeSnippet> => {
    return assertSnippetOwnership(userId, snippetId);
};

/**
 * Partial update for a snippet.
 */
export const updateSnippetService = async (
    userId: string,
    snippetId: string,
    patch: TSnippetUpdate
): Promise<TSelectCodeSnippet> => {
    const existing = await assertSnippetOwnership(userId, snippetId);

    const [updated] = await db
        .update(codeSnippets)
        .set({
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.languageOrShell !== undefined
                ? { languageOrShell: patch.languageOrShell }
                : {}),
            ...(patch.commandOrCode !== undefined
                ? { commandOrCode: patch.commandOrCode }
                : {}),
            ...(patch.explanation !== undefined
                ? { explanation: patch.explanation }
                : {}),
            ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
        })
        .where(eq(codeSnippets.id, existing.id))
        .returning();

    return updated;
};

/**
 * Hard-deletes a snippet.
 */
export const deleteSnippetService = async (
    userId: string,
    snippetId: string
): Promise<void> => {
    const existing = await assertSnippetOwnership(userId, snippetId);

    await db.delete(codeSnippets).where(eq(codeSnippets.id, existing.id));
};