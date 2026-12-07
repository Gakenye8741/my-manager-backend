import { z } from "zod";

// ============================================================================
// SHARED FIELD RULES
// ============================================================================

/**
 * UUIDv4 string — used for every `:id` path param and FK reference.
 */
const uuidField = z
    .string({
        required_error: "ID is required",
        invalid_type_error: "ID must be a string",
    })
    .uuid("Invalid ID format");

/**
 * ISO 8601 date-only string (YYYY-MM-DD), as stored in Postgres `date` columns.
 */
const isoDateField = z
    .string({
        invalid_type_error: "Date must be a string",
    })
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be formatted as YYYY-MM-DD")
    .refine(
        (value) => {
            const parsed = new Date(`${value}T00:00:00Z`);
            return (
                !Number.isNaN(parsed.getTime()) &&
                parsed.toISOString().slice(0, 10) === value
            );
        },
        "Date must be a valid calendar date"
    );

/**
 * URL string (http/https only).
 */
const urlField = z
    .string({
        invalid_type_error: "URL must be a string",
    })
    .trim()
    .url("Must be a valid URL")
    .max(2048, "URL is too long")
    .refine(
        (value) => /^https?:\/\//i.test(value),
        "URL must start with http:// or https://"
    );

/**
 * A short label / single-line item inside an array.
 */
const shortLabelField = z
    .string({
        invalid_type_error: "Item must be a string",
    })
    .trim()
    .min(1, "Item cannot be empty")
    .max(500, "Item cannot exceed 500 characters");

/**
 * Slug — lowercase letters, digits and hyphens only.
 */
const slugField = z
    .string({
        invalid_type_error: "Slug must be a string",
    })
    .trim()
    .min(1, "Slug is required")
    .max(80, "Slug cannot exceed 80 characters")
    .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Slug may only contain lowercase letters, numbers and hyphens"
    );

// ============================================================================
// ENUMS (mirror Drizzle pgEnum values)
// ============================================================================

export const projectStatusEnum = z.enum(
    ["active", "frozen", "maintenance", "shipped", "archived"],
    {
        required_error: "Project status is required",
        invalid_type_error: "Invalid project status",
    }
);

export const boardColumnEnum = z.enum(
    ["backlog", "in_progress", "testing", "done"],
    {
        required_error: "Board column is required",
        invalid_type_error: "Invalid board column",
    }
);

export const ventureNoteKindEnum = z.enum(
    ["brand_asset", "registration_step", "milestone", "strategy", "other"],
    {
        required_error: "Note type is required",
        invalid_type_error: "Invalid note type",
    }
);

// ============================================================================
// PATH PARAMS
// ============================================================================

export const idParamValidator = z
    .object({
        id: uuidField,
    })
    .strict();

export const projectIdParamValidator = z
    .object({
        projectId: uuidField,
    })
    .strict();

// ============================================================================
// PROJECTS
// ============================================================================

export const projectCreateValidator = z
    .object({
        // Optional client-supplied ID — matches the "offline create" convention.
        id: uuidField.optional(),

        name: z
            .string({
                required_error: "Project name is required",
                invalid_type_error: "Project name must be a string",
            })
            .trim()
            .min(1, "Project name cannot be empty")
            .max(120, "Project name cannot exceed 120 characters"),

        // Slug is optional on create — server derives one from `name` when omitted.
        slug: slugField.optional(),

        description: z
            .string({
                invalid_type_error: "Description must be a string",
            })
            .trim()
            .max(2000, "Description cannot exceed 2000 characters")
            .optional()
            .nullable(),

        clientId: uuidField.optional().nullable(),

        status: projectStatusEnum.default("active"),

        frozenUntil: isoDateField.optional().nullable(),

        isVentureVault: z
            .boolean({
                invalid_type_error: "isVentureVault must be a boolean",
            })
            .optional()
            .default(false),

        repoUrl: urlField.optional().nullable(),

        liveUrl: urlField.optional().nullable(),

        techStack: z
            .array(shortLabelField)
            .max(30, "Tech stack cannot contain more than 30 entries")
            .optional()
            .default([]),

        nextThreeActions: z
            .array(shortLabelField)
            .max(3, "You can set at most three next actions")
            .optional()
            .default([]),
    })
    .strict();

export const projectUpdateValidator = z
    .object({
        name: z
            .string()
            .trim()
            .min(1, "Project name cannot be empty")
            .max(120, "Project name cannot exceed 120 characters")
            .optional(),

        slug: slugField.optional(),

        description: z
            .string()
            .trim()
            .max(2000, "Description cannot exceed 2000 characters")
            .optional()
            .nullable(),

        clientId: uuidField.optional().nullable(),

        status: projectStatusEnum.optional(),

        frozenUntil: isoDateField.optional().nullable(),

        isVentureVault: z.boolean().optional(),

        repoUrl: urlField.optional().nullable(),

        liveUrl: urlField.optional().nullable(),

        techStack: z
            .array(shortLabelField)
            .max(30, "Tech stack cannot contain more than 30 entries")
            .optional(),

        nextThreeActions: z
            .array(shortLabelField)
            .max(3, "You can set at most three next actions")
            .optional(),
    })
    .strict()
    .refine(
        (data) => Object.keys(data).length > 0,
        "Provide at least one field to update"
    );

export const projectListQueryValidator = z
    .object({
        status: projectStatusEnum.optional(),

        isVentureVault: z
            .enum(["true", "false"])
            .optional(),

        search: z
            .string()
            .trim()
            .max(200, "Search term is too long")
            .optional(),
    })
    .strict();

// ============================================================================
// BOARD ITEMS
// ============================================================================

export const boardItemCreateValidator = z
    .object({
        id: uuidField.optional(),

        title: z
            .string({
                required_error: "Item title is required",
                invalid_type_error: "Item title must be a string",
            })
            .trim()
            .min(1, "Item title cannot be empty")
            .max(200, "Item title cannot exceed 200 characters"),

        details: z
            .string({
                invalid_type_error: "Details must be a string",
            })
            .trim()
            .max(4000, "Details cannot exceed 4000 characters")
            .optional()
            .nullable(),

        column: boardColumnEnum.default("backlog"),

        sortOrder: z
            .number({
                invalid_type_error: "Sort order must be a number",
            })
            .int("Sort order must be a whole number")
            .min(0, "Sort order cannot be negative")
            .optional(),
    })
    .strict();

export const boardItemUpdateValidator = z
    .object({
        title: z
            .string()
            .trim()
            .min(1, "Item title cannot be empty")
            .max(200, "Item title cannot exceed 200 characters")
            .optional(),

        details: z
            .string()
            .trim()
            .max(4000, "Details cannot exceed 4000 characters")
            .optional()
            .nullable(),

        column: boardColumnEnum.optional(),

        sortOrder: z
            .number()
            .int("Sort order must be a whole number")
            .min(0, "Sort order cannot be negative")
            .optional(),
    })
    .strict()
    .refine(
        (data) => Object.keys(data).length > 0,
        "Provide at least one field to update"
    );

// ============================================================================
// VENTURE NOTES (Vision Vault)
// ============================================================================

export const ventureNoteCreateValidator = z
    .object({
        id: uuidField.optional(),

        projectId: uuidField.optional().nullable(),

        kind: ventureNoteKindEnum.default("strategy"),

        title: z
            .string({
                required_error: "Note title is required",
                invalid_type_error: "Note title must be a string",
            })
            .trim()
            .min(1, "Note title cannot be empty")
            .max(200, "Note title cannot exceed 200 characters"),

        body: z
            .string({
                invalid_type_error: "Note body must be a string",
            })
            .trim()
            .max(8000, "Note body cannot exceed 8000 characters")
            .optional()
            .nullable(),

        isDone: z.boolean().optional().default(false),

        dueDate: isoDateField.optional().nullable(),

        sortOrder: z
            .number()
            .int("Sort order must be a whole number")
            .min(0, "Sort order cannot be negative")
            .optional(),
    })
    .strict();

export const ventureNoteUpdateValidator = z
    .object({
        projectId: uuidField.optional().nullable(),

        kind: ventureNoteKindEnum.optional(),

        title: z
            .string()
            .trim()
            .min(1, "Note title cannot be empty")
            .max(200, "Note title cannot exceed 200 characters")
            .optional(),

        body: z
            .string()
            .trim()
            .max(8000, "Note body cannot exceed 8000 characters")
            .optional()
            .nullable(),

        isDone: z.boolean().optional(),

        dueDate: isoDateField.optional().nullable(),

        sortOrder: z
            .number()
            .int("Sort order must be a whole number")
            .min(0, "Sort order cannot be negative")
            .optional(),
    })
    .strict()
    .refine(
        (data) => Object.keys(data).length > 0,
        "Provide at least one field to update"
    );

export const ventureNoteListQueryValidator = z
    .object({
        projectId: uuidField.optional(),

        kind: ventureNoteKindEnum.optional(),

        isDone: z.enum(["true", "false"]).optional(),

        search: z
            .string()
            .trim()
            .max(200, "Search term is too long")
            .optional(),
    })
    .strict();

// ============================================================================
// SNIPPETS
// ============================================================================

export const snippetCreateValidator = z
    .object({
        id: uuidField.optional(),

        title: z
            .string({
                required_error: "Snippet title is required",
                invalid_type_error: "Snippet title must be a string",
            })
            .trim()
            .min(1, "Snippet title cannot be empty")
            .max(120, "Snippet title cannot exceed 120 characters"),

        languageOrShell: z
            .string({
                required_error: "Language or shell is required",
                invalid_type_error: "Language or shell must be a string",
            })
            .trim()
            .min(1, "Language or shell cannot be empty")
            .max(40, "Language or shell cannot exceed 40 characters"),

        commandOrCode: z
            .string({
                required_error: "Code or command is required",
                invalid_type_error: "Code or command must be a string",
            })
            .min(1, "Code or command cannot be empty")
            .max(20000, "Code or command cannot exceed 20000 characters"),

        explanation: z
            .string({
                invalid_type_error: "Explanation must be a string",
            })
            .trim()
            .max(4000, "Explanation cannot exceed 4000 characters")
            .optional()
            .nullable(),

        tags: z
            .array(
                z
                    .string()
                    .trim()
                    .min(1, "Tag cannot be empty")
                    .max(40, "Tag cannot exceed 40 characters")
            )
            .max(20, "A snippet can hold at most 20 tags")
            .optional()
            .default([]),
    })
    .strict();

export const snippetUpdateValidator = z
    .object({
        title: z
            .string()
            .trim()
            .min(1, "Snippet title cannot be empty")
            .max(120, "Snippet title cannot exceed 120 characters")
            .optional(),

        languageOrShell: z
            .string()
            .trim()
            .min(1, "Language or shell cannot be empty")
            .max(40, "Language or shell cannot exceed 40 characters")
            .optional(),

        commandOrCode: z
            .string()
            .min(1, "Code or command cannot be empty")
            .max(20000, "Code or command cannot exceed 20000 characters")
            .optional(),

        explanation: z
            .string()
            .trim()
            .max(4000, "Explanation cannot exceed 4000 characters")
            .optional()
            .nullable(),

        tags: z
            .array(
                z
                    .string()
                    .trim()
                    .min(1, "Tag cannot be empty")
                    .max(40, "Tag cannot exceed 40 characters")
            )
            .max(20, "A snippet can hold at most 20 tags")
            .optional(),
    })
    .strict()
    .refine(
        (data) => Object.keys(data).length > 0,
        "Provide at least one field to update"
    );

export const snippetListQueryValidator = z
    .object({
        search: z
            .string()
            .trim()
            .max(200, "Search term is too long")
            .optional(),

        tag: z
            .string()
            .trim()
            .max(40, "Tag is too long")
            .optional(),

        language: z
            .string()
            .trim()
            .max(40, "Language is too long")
            .optional(),

        limit: z
            .coerce
            .number()
            .int("Limit must be a whole number")
            .min(1, "Limit must be at least 1")
            .max(100, "Limit cannot exceed 100")
            .default(50),

        offset: z
            .coerce
            .number()
            .int("Offset must be a whole number")
            .min(0, "Offset cannot be negative")
            .default(0),
    })
    .strict();

// ============================================================================
// EXPORTED TYPES
// ============================================================================

export type TProjectCreate = z.infer<typeof projectCreateValidator>;
export type TProjectUpdate = z.infer<typeof projectUpdateValidator>;
export type TProjectListQuery = z.infer<typeof projectListQueryValidator>;

export type TBoardItemCreate = z.infer<typeof boardItemCreateValidator>;
export type TBoardItemUpdate = z.infer<typeof boardItemUpdateValidator>;

export type TVentureNoteCreate = z.infer<typeof ventureNoteCreateValidator>;
export type TVentureNoteUpdate = z.infer<typeof ventureNoteUpdateValidator>;
export type TVentureNoteListQuery = z.infer<typeof ventureNoteListQueryValidator>;

export type TSnippetCreate = z.infer<typeof snippetCreateValidator>;
export type TSnippetUpdate = z.infer<typeof snippetUpdateValidator>;
export type TSnippetListQuery = z.infer<typeof snippetListQueryValidator>;