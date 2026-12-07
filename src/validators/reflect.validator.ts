import { z } from "zod";

// ============================================================================
// SHARED FIELD RULES
// ============================================================================

const isoDateField = z
  .string({
    required_error: "Date is required",
    invalid_type_error: "Date must be a string",
  })
  .regex(
    /^\d{4}-\d{2}-\d{2}$/,
    "Date must be in YYYY-MM-DD format"
  );

const monthYearField = z
  .string({
    required_error: "Month is required",
    invalid_type_error: "Month must be a string",
  })
  .regex(
    /^\d{4}-\d{2}$/,
    "Month must be in YYYY-MM format (e.g. 2026-01)"
  );

const moneyField = z
  .string({
    required_error: "Amount is required",
    invalid_type_error: "Amount must be a string",
  })
  .regex(
    /^\d+(\.\d{1,2})?$/,
    "Amount must be a decimal, e.g. 45000 or 45000.50"
  );

const uuidField = z
  .string()
  .uuid("Must be a valid UUID");

const ruleCategoryField = z.enum(
  [
    "freelance_pricing",
    "client_red_flag",
    "engineering_standard",
    "life_goal",
  ],
  {
    required_error: "Category is required",
    invalid_type_error: "Category is invalid",
  }
);

const goalHorizonField = z.enum(["one_year", "five_year"], {
  required_error: "Horizon is required",
  invalid_type_error: "Horizon must be 'one_year' or 'five_year'",
});

// ============================================================================
// 07 — WEEKLY REVIEWS
// ============================================================================

export const generateWeeklyReviewValidator = z
  .object({
    weekStart: isoDateField.optional(),
  })
  .strict();

export const updateWeeklyReviewValidator = z
  .object({
    reflectionNote: z
      .string({
        invalid_type_error: "Reflection note must be a string",
      })
      .max(4000, "Reflection note cannot exceed 4,000 characters")
      .nullable()
      .optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const weeklyReviewIdValidator = z
  .object({ id: uuidField })
  .strict();

// ============================================================================
// 08 — MILESTONES
// ============================================================================

export const createMilestoneValidator = z
  .object({
    title: z
      .string({
        required_error: "Title is required",
        invalid_type_error: "Title must be a string",
      })
      .trim()
      .min(1, "Title is required")
      .max(200, "Title cannot exceed 200 characters"),

    description: z
      .string()
      .trim()
      .max(2000, "Description cannot exceed 2,000 characters")
      .optional(),

    achievedDate: isoDateField,

    photoUrl: z
      .string()
      .url("Photo must be a valid URL")
      .optional(),

    domain: z
      .string()
      .trim()
      .max(40, "Domain cannot exceed 40 characters")
      .optional(),
  })
  .strict();

export const updateMilestoneValidator = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Title is required")
      .max(200, "Title cannot exceed 200 characters")
      .optional(),

    description: z
      .string()
      .trim()
      .max(2000, "Description cannot exceed 2,000 characters")
      .nullable()
      .optional(),

    achievedDate: isoDateField.optional(),

    photoUrl: z
      .string()
      .url("Photo must be a valid URL")
      .nullable()
      .optional(),

    domain: z
      .string()
      .trim()
      .max(40)
      .nullable()
      .optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const milestoneIdValidator = z.object({ id: uuidField }).strict();

// ============================================================================
// 18 — MONTHLY CLOSEOUTS
// ============================================================================

export const generateCloseoutValidator = z
  .object({
    monthYear: monthYearField.optional(),
  })
  .strict();

const billTargetSchema = z
  .object({
    label: z
      .string({
        required_error: "Bill label is required",
      })
      .trim()
      .min(1, "Bill label is required")
      .max(80, "Bill label cannot exceed 80 characters"),

    amount: moneyField,
  })
  .strict();

export const updateCloseoutValidator = z
  .object({
    lessonsLearned: z
      .string()
      .max(4000, "Lessons learned cannot exceed 4,000 characters")
      .nullable()
      .optional(),

    nextPeriodFocus: z
      .string()
      .max(2000, "Next-period focus cannot exceed 2,000 characters")
      .nullable()
      .optional(),

    primaryTheme: z
      .string()
      .max(120, "Theme cannot exceed 120 characters")
      .nullable()
      .optional(),

    billTargets: z
      .array(billTargetSchema)
      .max(50, "You can save at most 50 bill targets per closeout")
      .nullable()
      .optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const closeoutIdValidator = z.object({ id: uuidField }).strict();

// ============================================================================
// 14 — PLAYBOOK RULES
// ============================================================================

export const createRuleValidator = z
  .object({
    category: ruleCategoryField,

    title: z
      .string({
        required_error: "Title is required",
      })
      .trim()
      .min(1, "Title is required")
      .max(160, "Title cannot exceed 160 characters"),

    ruleBody: z
      .string({
        required_error: "Rule body is required",
      })
      .trim()
      .min(1, "Rule body is required")
      .max(2000, "Rule body cannot exceed 2,000 characters"),

    isPinned: z.boolean().optional(),

    sortOrder: z
      .number()
      .int("Sort order must be a whole number")
      .min(0, "Sort order cannot be negative")
      .optional(),
  })
  .strict();

export const updateRuleValidator = z
  .object({
    category: ruleCategoryField.optional(),

    title: z
      .string()
      .trim()
      .min(1, "Title is required")
      .max(160, "Title cannot exceed 160 characters")
      .optional(),

    ruleBody: z
      .string()
      .trim()
      .min(1, "Rule body is required")
      .max(2000, "Rule body cannot exceed 2,000 characters")
      .optional(),

    isPinned: z.boolean().optional(),

    sortOrder: z.number().int().min(0).optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const reorderRulesValidator = z
  .object({
    orderedIds: z
      .array(uuidField)
      .min(1, "Provide at least one rule ID")
      .max(200, "Cannot reorder more than 200 rules in one request"),
  })
  .strict();

export const listRulesQueryValidator = z
  .object({
    category: ruleCategoryField.optional(),
  })
  .strict();

export const ruleIdValidator = z.object({ id: uuidField }).strict();

// ============================================================================
// 14 — PLAYBOOK GOALS
// ============================================================================

export const createGoalValidator = z
  .object({
    horizon: goalHorizonField,

    title: z
      .string({
        required_error: "Title is required",
      })
      .trim()
      .min(1, "Title is required")
      .max(300, "Title cannot exceed 300 characters"),

    sortOrder: z.number().int().min(0).optional(),
  })
  .strict();

export const updateGoalValidator = z
  .object({
    horizon: goalHorizonField.optional(),

    title: z
      .string()
      .trim()
      .min(1, "Title is required")
      .max(300, "Title cannot exceed 300 characters")
      .optional(),

    isDone: z.boolean().optional(),

    sortOrder: z.number().int().min(0).optional(),
  })
  .strict()
  .refine(
    (data) => Object.keys(data).length > 0,
    "Provide at least one field to update"
  );

export const listGoalsQueryValidator = z
  .object({
    horizon: goalHorizonField.optional(),
  })
  .strict();

export const goalIdValidator = z.object({ id: uuidField }).strict();

// ============================================================================
// EXPORTED TYPES
// ============================================================================

export type TGenerateWeeklyReview = z.infer<typeof generateWeeklyReviewValidator>;
export type TUpdateWeeklyReview = z.infer<typeof updateWeeklyReviewValidator>;
export type TCreateMilestone = z.infer<typeof createMilestoneValidator>;
export type TUpdateMilestone = z.infer<typeof updateMilestoneValidator>;
export type TGenerateCloseout = z.infer<typeof generateCloseoutValidator>;
export type TUpdateCloseout = z.infer<typeof updateCloseoutValidator>;
export type TCreateRule = z.infer<typeof createRuleValidator>;
export type TUpdateRule = z.infer<typeof updateRuleValidator>;
export type TReorderRules = z.infer<typeof reorderRulesValidator>;
export type TListRulesQuery = z.infer<typeof listRulesQueryValidator>;
export type TCreateGoal = z.infer<typeof createGoalValidator>;
export type TUpdateGoal = z.infer<typeof updateGoalValidator>;
export type TListGoalsQuery = z.infer<typeof listGoalsQueryValidator>;