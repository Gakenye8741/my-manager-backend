// import {
//     and,
//     desc,
//     eq,
//     gte,
//     ilike,
//     isNull,
//     lte,
//     or,
//     sql,
// } from "drizzle-orm";
// aa
// import db from "../../drizzle/db";

// import {
//     dailyTasks,
//     energyCheckIns,
//     focusSessions,
//     brainDumps,
//     fieldNotes,
//     healthLogs,
//     contextBookmarks,
//     TSelectDailyTask,
//     TInsertDailyTask,
//     TSelectEnergyCheckIn,
//     TInsertEnergyCheckIn,
//     TSelectFocusSession,
//     TInsertFocusSession,
//     TSelectBrainDump,
//     TInsertBrainDump,
//     TSelectFieldNote,
//     TInsertFieldNote,
//     TSelectHealthLog,
//     TInsertHealthLog,
//     TSelectContextBookmark,
//     TInsertContextBookmark,
// } from "../../drizzle/schema";

// // ============================================================================
// // CONSTANTS
// // ============================================================================

// export const DEFAULT_TASK_ESTIMATED_MINUTES = 45;
// export const DEFAULT_FOCUS_MINUTES = 45;
// export const DEFAULT_BREAK_MINUTES = 10;

// export const MAX_RULE_OF_THREE_TASKS = 3;

// // ============================================================================
// // ERRORS
// // ============================================================================

// export type DailyUseCoreErrorCode =
//     | "RECORD_NOT_FOUND"
//     | "INVALID_INPUT"
//     | "DUPLICATE_RECORD"
//     | "OWNERSHIP_ERROR"
//     | "DATABASE_ERROR"
//     | "RULE_OF_THREE_LIMIT"
//     | "INVALID_DATE"
//     | "INVALID_STATE";

// export class DailyUseCoreServiceError extends Error {
//     public readonly code: DailyUseCoreErrorCode;
//     public readonly status: number;

//     constructor(
//         message: string,
//         code: DailyUseCoreErrorCode,
//         status = 400
//     ) {
//         super(message);

//         this.name = "DailyUseCoreServiceError";
//         this.code = code;
//         this.status = status;

//         Object.setPrototypeOf(this, new.target.prototype);
//     }
// }

// // ============================================================================
// // INTERNAL HELPERS
// // ============================================================================

// const getPgError = (
//     err: unknown
// ): { code?: string; constraint?: string } => {
//     if (!err || typeof err !== "object") return {};

//     const error = err as {
//         code?: string;
//         constraint?: string;
//         cause?: {
//             code?: string;
//             constraint?: string;
//         };
//     };

//     if (error.cause?.code) return error.cause;

//     return error;
// };

// const handleDatabaseError = (err: unknown): never => {
//     if (err instanceof DailyUseCoreServiceError) {
//         throw err;
//     }

//     const pg = getPgError(err);

//     if (pg.code === "23505") {
//         throw new DailyUseCoreServiceError(
//             "A record with these details already exists",
//             "DUPLICATE_RECORD",
//             409
//         );
//     }

//     if (pg.code === "23503") {
//         throw new DailyUseCoreServiceError(
//             "A referenced record does not exist",
//             "INVALID_INPUT",
//             400
//         );
//     }

//     if (pg.code === "23514") {
//         throw new DailyUseCoreServiceError(
//             "The supplied values violate a database constraint",
//             "INVALID_INPUT",
//             400
//         );
//     }

//     throw err;
// };

// const assertUserId = (userId: string): void => {
//     if (typeof userId !== "string" || !userId.trim()) {
//         throw new DailyUseCoreServiceError(
//             "A valid user ID is required",
//             "INVALID_INPUT",
//             400
//         );
//     }
// };

// const assertRecordId = (id: string): void => {
//     if (typeof id !== "string" || !id.trim()) {
//         throw new DailyUseCoreServiceError(
//             "A valid record ID is required",
//             "INVALID_INPUT",
//             400
//         );
//     }
// };

// const assertDate = (date: string): void => {
//     if (
//         typeof date !== "string" ||
//         !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
//         Number.isNaN(Date.parse(`${date}T00:00:00.000Z`))
//     ) {
//         throw new DailyUseCoreServiceError(
//             "A valid date in YYYY-MM-DD format is required",
//             "INVALID_DATE",
//             400
//         );
//     }
// };

// const assertDateRange = (
//     startDate: string,
//     endDate: string
// ): void => {
//     assertDate(startDate);
//     assertDate(endDate);

//     if (startDate > endDate) {
//         throw new DailyUseCoreServiceError(
//             "Start date cannot be after end date",
//             "INVALID_DATE",
//             400
//         );
//     }
// };

// const assertPositiveNumber = (
//     value: number,
//     label: string,
//     allowZero = false
// ): void => {
//     if (
//         !Number.isFinite(value) ||
//         (allowZero ? value < 0 : value <= 0)
//     ) {
//         throw new DailyUseCoreServiceError(
//             `${label} must be a valid ${allowZero ? "non-negative" : "positive"} number`,
//             "INVALID_INPUT",
//             400
//         );
//     }
// };

// const assertText = (
//     value: string,
//     label: string
// ): void => {
//     if (typeof value !== "string" || !value.trim()) {
//         throw new DailyUseCoreServiceError(
//             `${label} is required`,
//             "INVALID_INPUT",
//             400
//         );
//     }
// };

// const now = (): Date => new Date();

// // ============================================================================
// // INPUT TYPES
// // ============================================================================

// export type CreateDailyTaskInput =
//     Omit<TInsertDailyTask, "userId" | "createdAt" | "updatedAt" | "deletedAt">;

// export type UpdateDailyTaskInput =
//     Partial<Omit<CreateDailyTaskInput, "id">>;

// export type CreateEnergyCheckInInput =
//     Omit<TInsertEnergyCheckIn, "userId" | "createdAt" | "updatedAt" | "deletedAt">;

// export type UpdateEnergyCheckInInput =
//     Partial<Omit<CreateEnergyCheckInInput, "id" | "checkInDate">>;

// export type CreateFocusSessionInput =
//     Omit<TInsertFocusSession, "userId" | "updatedAt" | "deletedAt">;

// export type UpdateFocusSessionInput =
//     Partial<Omit<CreateFocusSessionInput, "id" | "userId">>;

// export type CreateBrainDumpInput =
//     Omit<TInsertBrainDump, "userId" | "createdAt" | "updatedAt" | "deletedAt">;

// export type UpdateBrainDumpInput =
//     Partial<Omit<CreateBrainDumpInput, "id">>;

// export type CreateFieldNoteInput =
//     Omit<TInsertFieldNote, "userId" | "createdAt" | "updatedAt" | "deletedAt">;

// export type UpdateFieldNoteInput =
//     Partial<Omit<CreateFieldNoteInput, "id">>;

// export type CreateHealthLogInput =
//     Omit<TInsertHealthLog, "userId" | "createdAt" | "updatedAt" | "deletedAt">;

// export type UpdateHealthLogInput =
//     Partial<Omit<CreateHealthLogInput, "id" | "logDate">>;

// export type CreateContextBookmarkInput =
//     Omit<TInsertContextBookmark, "userId" | "createdAt" | "updatedAt" | "deletedAt">;

// export type UpdateContextBookmarkInput =
//     Partial<Omit<CreateContextBookmarkInput, "id">>;

// // ============================================================================
// // 1. DAILY TASKS — CAT 1, 10
// // ============================================================================

// /**
//  * 1. Creates a daily task.
//  */
// export const createDailyTaskService = async (
//     userId: string,
//     data: CreateDailyTaskInput
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertText(data.title, "Task title");
//     assertDate(data.scheduledDate);

//     if (data.estimatedMinutes !== undefined && data.estimatedMinutes !== null) {
//         assertPositiveNumber(data.estimatedMinutes, "Estimated minutes");
//     }

//     try {
//         const [created] = await db
//             .insert(dailyTasks)
//             .values({
//                 ...data,
//                 userId,
//             })
//             .returning();

//         if (!created) {
//             throw new DailyUseCoreServiceError(
//                 "Failed to create daily task",
//                 "DATABASE_ERROR",
//                 500
//             );
//         }

//         return created;
//     } catch (err) {
//         handleDatabaseError(err);
//     }
// };

// /**
//  * 2. Retrieves one active task owned by a user.
//  */
// export const getDailyTaskByIdService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectDailyTask | undefined> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     return db.query.dailyTasks.findFirst({
//         where: and(
//             eq(dailyTasks.id, id),
//             eq(dailyTasks.userId, userId),
//             isNull(dailyTasks.deletedAt)
//         ),
//     });
// };

// /**
//  * 3. Retrieves all tasks for a specific date.
//  */
// export const getDailyTasksByDateService = async (
//     userId: string,
//     date: string
// ): Promise<TSelectDailyTask[]> => {
//     assertUserId(userId);
//     assertDate(date);

//     return db.query.dailyTasks.findMany({
//         where: and(
//             eq(dailyTasks.userId, userId),
//             eq(dailyTasks.scheduledDate, date),
//             isNull(dailyTasks.deletedAt)
//         ),
//         orderBy: [
//             desc(dailyTasks.isRuleOfThree),
//             dailyTasks.ruleOfThreeOrder,
//             desc(dailyTasks.priority),
//         ],
//     });
// };

// /**
//  * 4. Retrieves tasks within a date range.
//  */
// export const getDailyTasksByDateRangeService = async (
//     userId: string,
//     startDate: string,
//     endDate: string
// ): Promise<TSelectDailyTask[]> => {
//     assertUserId(userId);
//     assertDateRange(startDate, endDate);

//     return db.query.dailyTasks.findMany({
//         where: and(
//             eq(dailyTasks.userId, userId),
//             gte(dailyTasks.scheduledDate, startDate),
//             lte(dailyTasks.scheduledDate, endDate),
//             isNull(dailyTasks.deletedAt)
//         ),
//         orderBy: [
//             dailyTasks.scheduledDate,
//             dailyTasks.ruleOfThreeOrder,
//             desc(dailyTasks.createdAt),
//         ],
//     });
// };

// /**
//  * 5. Retrieves all active tasks.
//  */
// export const getAllDailyTasksService = async (
//     userId: string
// ): Promise<TSelectDailyTask[]> => {
//     assertUserId(userId);

//     return db.query.dailyTasks.findMany({
//         where: and(
//             eq(dailyTasks.userId, userId),
//             isNull(dailyTasks.deletedAt)
//         ),
//         orderBy: [
//             desc(dailyTasks.scheduledDate),
//             desc(dailyTasks.createdAt),
//         ],
//     });
// };

// /**
//  * 6. Updates a daily task.
//  */
// export const updateDailyTaskService = async (
//     userId: string,
//     id: string,
//     data: UpdateDailyTaskInput
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     if (data.title !== undefined) {
//         assertText(data.title, "Task title");
//     }

//     if (data.scheduledDate !== undefined) {
//         assertDate(data.scheduledDate);
//     }

//     if (data.estimatedMinutes !== undefined && data.estimatedMinutes !== null) {
//         assertPositiveNumber(data.estimatedMinutes, "Estimated minutes");
//     }

//     const [updated] = await db
//         .update(dailyTasks)
//         .set({
//             ...data,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(dailyTasks.id, id),
//                 eq(dailyTasks.userId, userId),
//                 isNull(dailyTasks.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Daily task not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 7. Soft-deletes a daily task.
//  */
// export const deleteDailyTaskService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const timestamp = now();

//     const [deleted] = await db
//         .update(dailyTasks)
//         .set({
//             deletedAt: timestamp,
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(dailyTasks.id, id),
//                 eq(dailyTasks.userId, userId),
//                 isNull(dailyTasks.deletedAt)
//             )
//         )
//         .returning();

//     if (!deleted) {
//         throw new DailyUseCoreServiceError(
//             "Daily task not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return deleted;
// };

// /**
//  * 8. Restores a soft-deleted task.
//  */
// export const restoreDailyTaskService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     try {
//         const [restored] = await db
//             .update(dailyTasks)
//             .set({
//                 deletedAt: null,
//                 updatedAt: now(),
//             })
//             .where(
//                 and(
//                     eq(dailyTasks.id, id),
//                     eq(dailyTasks.userId, userId)
//                 )
//             )
//             .returning();

//         if (!restored) {
//             throw new DailyUseCoreServiceError(
//                 "Daily task not found",
//                 "RECORD_NOT_FOUND",
//                 404
//             );
//         }

//         return restored;
//     } catch (err) {
//         handleDatabaseError(err);
//     }
// };

// /**
//  * 9. Marks a task as completed.
//  */
// export const completeDailyTaskService = async (
//     userId: string,
//     id: string,
//     actualMinutes?: number
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     if (actualMinutes !== undefined) {
//         assertPositiveNumber(actualMinutes, "Actual minutes", true);
//     }

//     const timestamp = now();

//     const [updated] = await db
//         .update(dailyTasks)
//         .set({
//             status: "done",
//             completedAt: timestamp,
//             ...(actualMinutes !== undefined ? { actualMinutes } : {}),
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(dailyTasks.id, id),
//                 eq(dailyTasks.userId, userId),
//                 isNull(dailyTasks.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Daily task not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 10. Reopens a completed task.
//  */
// export const reopenDailyTaskService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [updated] = await db
//         .update(dailyTasks)
//         .set({
//             status: "todo",
//             completedAt: null,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(dailyTasks.id, id),
//                 eq(dailyTasks.userId, userId),
//                 isNull(dailyTasks.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Daily task not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 11. Updates a task status.
//  */
// export const updateDailyTaskStatusService = async (
//     userId: string,
//     id: string,
//     status: TSelectDailyTask["status"]
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const completed = status === "done";
//     const timestamp = now();

//     const [updated] = await db
//         .update(dailyTasks)
//         .set({
//             status,
//             completedAt: completed ? timestamp : null,
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(dailyTasks.id, id),
//                 eq(dailyTasks.userId, userId),
//                 isNull(dailyTasks.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Daily task not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 12. Assigns a Rule-of-Three slot.
//  */
// export const assignRuleOfThreeTaskService = async (
//     userId: string,
//     id: string,
//     order: number
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     if (!Number.isInteger(order) || order < 1 || order > 3) {
//         throw new DailyUseCoreServiceError(
//             "Rule-of-Three order must be between 1 and 3",
//             "INVALID_INPUT",
//             400
//         );
//     }

//     const task = await getDailyTaskByIdService(userId, id);

//     if (!task) {
//         throw new DailyUseCoreServiceError(
//             "Daily task not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     const [updated] = await db
//         .update(dailyTasks)
//         .set({
//             isRuleOfThree: true,
//             ruleOfThreeOrder: order,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(dailyTasks.id, id),
//                 eq(dailyTasks.userId, userId),
//                 isNull(dailyTasks.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Unable to assign Rule-of-Three task",
//             "DATABASE_ERROR",
//             500
//         );
//     }

//     return updated;
// };

// /**
//  * 13. Removes a task from the Rule of Three.
//  */
// export const removeRuleOfThreeTaskService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [updated] = await db
//         .update(dailyTasks)
//         .set({
//             isRuleOfThree: false,
//             ruleOfThreeOrder: null,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(dailyTasks.id, id),
//                 eq(dailyTasks.userId, userId),
//                 isNull(dailyTasks.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Daily task not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 14. Retrieves Rule-of-Three tasks for a date.
//  */
// export const getRuleOfThreeTasksService = async (
//     userId: string,
//     date: string
// ): Promise<TSelectDailyTask[]> => {
//     assertUserId(userId);
//     assertDate(date);

//     return db.query.dailyTasks.findMany({
//         where: and(
//             eq(dailyTasks.userId, userId),
//             eq(dailyTasks.scheduledDate, date),
//             eq(dailyTasks.isRuleOfThree, true),
//             isNull(dailyTasks.deletedAt)
//         ),
//         orderBy: dailyTasks.ruleOfThreeOrder,
//     });
// };

// /**
//  * 15. Retrieves tasks associated with a project.
//  */
// export const getDailyTasksByProjectService = async (
//     userId: string,
//     projectId: string
// ): Promise<TSelectDailyTask[]> => {
//     assertUserId(userId);
//     assertRecordId(projectId);

//     return db.query.dailyTasks.findMany({
//         where: and(
//             eq(dailyTasks.userId, userId),
//             eq(dailyTasks.projectId, projectId),
//             isNull(dailyTasks.deletedAt)
//         ),
//         orderBy: [
//             desc(dailyTasks.scheduledDate),
//             desc(dailyTasks.createdAt),
//         ],
//     });
// };

// /**
//  * 16. Searches task titles and notes.
//  */
// export const searchDailyTasksService = async (
//     userId: string,
//     search: string
// ): Promise<TSelectDailyTask[]> => {
//     assertUserId(userId);
//     assertText(search, "Search term");

//     return db.query.dailyTasks.findMany({
//         where: and(
//             eq(dailyTasks.userId, userId),
//             isNull(dailyTasks.deletedAt),
//             or(
//                 ilike(dailyTasks.title, `%${search.trim()}%`),
//                 ilike(dailyTasks.notes, `%${search.trim()}%`)
//             )
//         ),
//         orderBy: desc(dailyTasks.updatedAt),
//     });
// };

// /**
//  * 17. Retrieves overdue unfinished tasks.
//  */
// export const getOverdueDailyTasksService = async (
//     userId: string,
//     today: string
// ): Promise<TSelectDailyTask[]> => {
//     assertUserId(userId);
//     assertDate(today);

//     return db.query.dailyTasks.findMany({
//         where: and(
//             eq(dailyTasks.userId, userId),
//             lte(dailyTasks.scheduledDate, today),
//             sql`${dailyTasks.status} <> 'done'`,
//             isNull(dailyTasks.deletedAt)
//         ),
//         orderBy: dailyTasks.scheduledDate,
//     });
// };

// /**
//  * 18. Rolls a task over to another date.
//  */
// export const rolloverDailyTaskService = async (
//     userId: string,
//     id: string,
//     newDate: string,
//     reason?: string
// ): Promise<TSelectDailyTask> => {
//     assertUserId(userId);
//     assertRecordId(id);
//     assertDate(newDate);

//     const original = await getDailyTaskByIdService(userId, id);

//     if (!original) {
//         throw new DailyUseCoreServiceError(
//             "Original task not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return createDailyTaskService(userId, {
//         title: original.title,
//         notes: original.notes,
//         projectId: original.projectId,
//         rolledOverFromId: original.id,
//         shiftMode: original.shiftMode,
//         priority: original.priority,
//         status: "todo",
//         isHeavyTask: original.isHeavyTask,
//         isRuleOfThree: false,
//         ruleOfThreeOrder: null,
//         scheduledDate: newDate,
//         estimatedMinutes: original.estimatedMinutes,
//         actualMinutes: 0,
//         rolloverReason: reason ?? null,
//     });
// };

// /**
//  * 19. Retrieves all unfinished tasks for a date.
//  */
// export const getUnfinishedDailyTasksService = async (
//     userId: string,
//     date: string
// ): Promise<TSelectDailyTask[]> => {
//     assertUserId(userId);
//     assertDate(date);

//     return db.query.dailyTasks.findMany({
//         where: and(
//             eq(dailyTasks.userId, userId),
//             eq(dailyTasks.scheduledDate, date),
//             sql`${dailyTasks.status} <> 'done'`,
//             isNull(dailyTasks.deletedAt)
//         ),
//         orderBy: desc(dailyTasks.priority),
//     });
// };

// /**
//  * 20. Retrieves recently updated tasks for synchronization.
//  */
// export const getDailyTasksForSyncService = async (
//     userId: string,
//     since: Date
// ): Promise<TSelectDailyTask[]> => {
//     assertUserId(userId);

//     return db.query.dailyTasks.findMany({
//         where: and(
//             eq(dailyTasks.userId, userId),
//             gte(dailyTasks.updatedAt, since)
//         ),
//         orderBy: dailyTasks.updatedAt,
//     });
// };

// /**
//  * 21. Counts active tasks for a date.
//  */
// export const countDailyTasksService = async (
//     userId: string,
//     date: string
// ): Promise<number> => {
//     assertUserId(userId);
//     assertDate(date);

//     const [result] = await db
//         .select({
//             count: sql<number>`count(*)::int`,
//         })
//         .from(dailyTasks)
//         .where(
//             and(
//                 eq(dailyTasks.userId, userId),
//                 eq(dailyTasks.scheduledDate, date),
//                 isNull(dailyTasks.deletedAt)
//             )
//         );

//     return result?.count ?? 0;
// };

// /**
//  * 22. Retrieves task completion statistics for a date range.
//  */
// export const getDailyTaskStatisticsService = async (
//     userId: string,
//     startDate: string,
//     endDate: string
// ): Promise<{
//     total: number;
//     completed: number;
//     pending: number;
//     totalEstimatedMinutes: number;
//     totalActualMinutes: number;
// }> => {
//     assertUserId(userId);
//     assertDateRange(startDate, endDate);

//     const [result] = await db
//         .select({
//             total: sql<number>`count(*)::int`,
//             completed: sql<number>`
//                 count(*) filter (where ${dailyTasks.status} = 'done')::int
//             `,
//             pending: sql<number>`
//                 count(*) filter (where ${dailyTasks.status} <> 'done')::int
//             `,
//             totalEstimatedMinutes: sql<number>`
//                 coalesce(sum(${dailyTasks.estimatedMinutes}), 0)::int
//             `,
//             totalActualMinutes: sql<number>`
//                 coalesce(sum(${dailyTasks.actualMinutes}), 0)::int
//             `,
//         })
//         .from(dailyTasks)
//         .where(
//             and(
//                 eq(dailyTasks.userId, userId),
//                 gte(dailyTasks.scheduledDate, startDate),
//                 lte(dailyTasks.scheduledDate, endDate),
//                 isNull(dailyTasks.deletedAt)
//             )
//         );

//     return {
//         total: result?.total ?? 0,
//         completed: result?.completed ?? 0,
//         pending: result?.pending ?? 0,
//         totalEstimatedMinutes: result?.totalEstimatedMinutes ?? 0,
//         totalActualMinutes: result?.totalActualMinutes ?? 0,
//     };
// };

// // ============================================================================
// // 2. ENERGY CHECK-INS — CAT 6
// // ============================================================================

// /**
//  * 23. Creates an energy check-in.
//  */
// export const createEnergyCheckInService = async (
//     userId: string,
//     data: CreateEnergyCheckInInput
// ): Promise<TSelectEnergyCheckIn> => {
//     assertUserId(userId);
//     assertDate(data.checkInDate);

//     try {
//         const [created] = await db
//             .insert(energyCheckIns)
//             .values({
//                 ...data,
//                 userId,
//             })
//             .returning();

//         if (!created) {
//             throw new DailyUseCoreServiceError(
//                 "Failed to create energy check-in",
//                 "DATABASE_ERROR",
//                 500
//             );
//         }

//         return created;
//     } catch (err) {
//         handleDatabaseError(err);
//     }
// };

// /**
//  * 24. Retrieves an energy check-in by ID.
//  */
// export const getEnergyCheckInByIdService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectEnergyCheckIn | undefined> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     return db.query.energyCheckIns.findFirst({
//         where: and(
//             eq(energyCheckIns.id, id),
//             eq(energyCheckIns.userId, userId),
//             isNull(energyCheckIns.deletedAt)
//         ),
//     });
// };

// /**
//  * 25. Retrieves an energy check-in for a date.
//  */
// export const getEnergyCheckInByDateService = async (
//     userId: string,
//     date: string
// ): Promise<TSelectEnergyCheckIn | undefined> => {
//     assertUserId(userId);
//     assertDate(date);

//     return db.query.energyCheckIns.findFirst({
//         where: and(
//             eq(energyCheckIns.userId, userId),
//             eq(energyCheckIns.checkInDate, date),
//             isNull(energyCheckIns.deletedAt)
//         ),
//     });
// };

// /**
//  * 26. Retrieves energy check-ins within a date range.
//  */
// export const getEnergyCheckInsByDateRangeService = async (
//     userId: string,
//     startDate: string,
//     endDate: string
// ): Promise<TSelectEnergyCheckIn[]> => {
//     assertUserId(userId);
//     assertDateRange(startDate, endDate);

//     return db.query.energyCheckIns.findMany({
//         where: and(
//             eq(energyCheckIns.userId, userId),
//             gte(energyCheckIns.checkInDate, startDate),
//             lte(energyCheckIns.checkInDate, endDate),
//             isNull(energyCheckIns.deletedAt)
//         ),
//         orderBy: desc(energyCheckIns.checkInDate),
//     });
// };

// /**
//  * 27. Updates an energy check-in.
//  */
// export const updateEnergyCheckInService = async (
//     userId: string,
//     id: string,
//     data: UpdateEnergyCheckInInput
// ): Promise<TSelectEnergyCheckIn> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [updated] = await db
//         .update(energyCheckIns)
//         .set({
//             ...data,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(energyCheckIns.id, id),
//                 eq(energyCheckIns.userId, userId),
//                 isNull(energyCheckIns.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Energy check-in not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 28. Soft-deletes an energy check-in.
//  */
// export const deleteEnergyCheckInService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectEnergyCheckIn> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const timestamp = now();

//     const [deleted] = await db
//         .update(energyCheckIns)
//         .set({
//             deletedAt: timestamp,
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(energyCheckIns.id, id),
//                 eq(energyCheckIns.userId, userId),
//                 isNull(energyCheckIns.deletedAt)
//             )
//         )
//         .returning();

//     if (!deleted) {
//         throw new DailyUseCoreServiceError(
//             "Energy check-in not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return deleted;
// };

// /**
//  * 29. Restores an energy check-in.
//  */
// export const restoreEnergyCheckInService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectEnergyCheckIn> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     try {
//         const [restored] = await db
//             .update(energyCheckIns)
//             .set({
//                 deletedAt: null,
//                 updatedAt: now(),
//             })
//             .where(
//                 and(
//                     eq(energyCheckIns.id, id),
//                     eq(energyCheckIns.userId, userId)
//                 )
//             )
//             .returning();

//         if (!restored) {
//             throw new DailyUseCoreServiceError(
//                 "Energy check-in not found",
//                 "RECORD_NOT_FOUND",
//                 404
//             );
//         }

//         return restored;
//     } catch (err) {
//         handleDatabaseError(err);
//     }
// };

// /**
//  * 30. Retrieves the latest energy check-in.
//  */
// export const getLatestEnergyCheckInService = async (
//     userId: string
// ): Promise<TSelectEnergyCheckIn | undefined> => {
//     assertUserId(userId);

//     return db.query.energyCheckIns.findFirst({
//         where: and(
//             eq(energyCheckIns.userId, userId),
//             isNull(energyCheckIns.deletedAt)
//         ),
//         orderBy: desc(energyCheckIns.checkInDate),
//     });
// };

// /**
//  * 31. Retrieves energy check-ins for synchronization.
//  */
// export const getEnergyCheckInsForSyncService = async (
//     userId: string,
//     since: Date
// ): Promise<TSelectEnergyCheckIn[]> => {
//     assertUserId(userId);

//     return db.query.energyCheckIns.findMany({
//         where: and(
//             eq(energyCheckIns.userId, userId),
//             gte(energyCheckIns.updatedAt, since)
//         ),
//         orderBy: energyCheckIns.updatedAt,
//     });
// };

// /**
//  * 32. Counts energy check-ins in a date range.
//  */
// export const countEnergyCheckInsService = async (
//     userId: string,
//     startDate: string,
//     endDate: string
// ): Promise<number> => {
//     assertUserId(userId);
//     assertDateRange(startDate, endDate);

//     const [result] = await db
//         .select({
//             count: sql<number>`count(*)::int`,
//         })
//         .from(energyCheckIns)
//         .where(
//             and(
//                 eq(energyCheckIns.userId, userId),
//                 gte(energyCheckIns.checkInDate, startDate),
//                 lte(energyCheckIns.checkInDate, endDate),
//                 isNull(energyCheckIns.deletedAt)
//             )
//         );

//     return result?.count ?? 0;
// };

// /**
//  * 33. Retrieves energy check-in history.
//  */
// export const getEnergyCheckInHistoryService = async (
//     userId: string,
//     limit = 30
// ): Promise<TSelectEnergyCheckIn[]> => {
//     assertUserId(userId);
//     assertPositiveNumber(limit, "Limit");

//     return db.query.energyCheckIns.findMany({
//         where: and(
//             eq(energyCheckIns.userId, userId),
//             isNull(energyCheckIns.deletedAt)
//         ),
//         orderBy: desc(energyCheckIns.checkInDate),
//         limit,
//     });
// };

// // ============================================================================
// // 3. FOCUS SESSIONS — CAT 1, 9
// // ============================================================================

// /**
//  * 34. Creates a focus session.
//  */
// export const createFocusSessionService = async (
//     userId: string,
//     data: CreateFocusSessionInput
// ): Promise<TSelectFocusSession> => {
//     assertUserId(userId);
//     assertPositiveNumber(data.focusMinutes, "Focus minutes");
//     assertPositiveNumber(data.breakMinutes, "Break minutes", true);

//     const [created] = await db
//         .insert(focusSessions)
//         .values({
//             ...data,
//             userId,
//         })
//         .returning();

//     if (!created) {
//         throw new DailyUseCoreServiceError(
//             "Failed to create focus session",
//             "DATABASE_ERROR",
//             500
//         );
//     }

//     return created;
// };

// /**
//  * 35. Retrieves a focus session by ID.
//  */
// export const getFocusSessionByIdService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectFocusSession | undefined> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     return db.query.focusSessions.findFirst({
//         where: and(
//             eq(focusSessions.id, id),
//             eq(focusSessions.userId, userId),
//             isNull(focusSessions.deletedAt)
//         ),
//     });
// };

// /**
//  * 36. Retrieves focus sessions within a date range.
//  */
// export const getFocusSessionsByDateRangeService = async (
//     userId: string,
//     startDate: Date,
//     endDate: Date
// ): Promise<TSelectFocusSession[]> => {
//     assertUserId(userId);

//     if (startDate > endDate) {
//         throw new DailyUseCoreServiceError(
//             "Start date cannot be after end date",
//             "INVALID_DATE",
//             400
//         );
//     }

//     return db.query.focusSessions.findMany({
//         where: and(
//             eq(focusSessions.userId, userId),
//             gte(focusSessions.startedAt, startDate),
//             lte(focusSessions.startedAt, endDate),
//             isNull(focusSessions.deletedAt)
//         ),
//         orderBy: desc(focusSessions.startedAt),
//     });
// };

// /**
//  * 37. Retrieves focus sessions for a task.
//  */
// export const getFocusSessionsByTaskService = async (
//     userId: string,
//     taskId: string
// ): Promise<TSelectFocusSession[]> => {
//     assertUserId(userId);
//     assertRecordId(taskId);

//     return db.query.focusSessions.findMany({
//         where: and(
//             eq(focusSessions.userId, userId),
//             eq(focusSessions.taskId, taskId),
//             isNull(focusSessions.deletedAt)
//         ),
//         orderBy: desc(focusSessions.startedAt),
//     });
// };

// /**
//  * 38. Updates a focus session.
//  */
// export const updateFocusSessionService = async (
//     userId: string,
//     id: string,
//     data: UpdateFocusSessionInput
// ): Promise<TSelectFocusSession> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     if (data.focusMinutes !== undefined) {
//         assertPositiveNumber(data.focusMinutes, "Focus minutes");
//     }

//     if (data.breakMinutes !== undefined) {
//         assertPositiveNumber(data.breakMinutes, "Break minutes", true);
//     }

//     const [updated] = await db
//         .update(focusSessions)
//         .set({
//             ...data,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(focusSessions.id, id),
//                 eq(focusSessions.userId, userId),
//                 isNull(focusSessions.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Focus session not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 39. Ends a focus session.
//  */
// export const endFocusSessionService = async (
//     userId: string,
//     id: string,
//     summaryNote?: string
// ): Promise<TSelectFocusSession> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const timestamp = now();

//     const [updated] = await db
//         .update(focusSessions)
//         .set({
//             endedAt: timestamp,
//             ...(summaryNote !== undefined ? { summaryNote } : {}),
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(focusSessions.id, id),
//                 eq(focusSessions.userId, userId),
//                 isNull(focusSessions.endedAt),
//                 isNull(focusSessions.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Active focus session not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 40. Marks a focus session as a completed cycle.
//  */
// export const completeFocusCycleService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectFocusSession> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [updated] = await db
//         .update(focusSessions)
//         .set({
//             completedFullCycle: true,
//             endedAt: now(),
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(focusSessions.id, id),
//                 eq(focusSessions.userId, userId),
//                 isNull(focusSessions.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Focus session not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 41. Soft-deletes a focus session.
//  */
// export const deleteFocusSessionService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectFocusSession> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const timestamp = now();

//     const [deleted] = await db
//         .update(focusSessions)
//         .set({
//             deletedAt: timestamp,
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(focusSessions.id, id),
//                 eq(focusSessions.userId, userId),
//                 isNull(focusSessions.deletedAt)
//             )
//         )
//         .returning();

//     if (!deleted) {
//         throw new DailyUseCoreServiceError(
//             "Focus session not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return deleted;
// };

// /**
//  * 42. Restores a focus session.
//  */
// export const restoreFocusSessionService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectFocusSession> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [restored] = await db
//         .update(focusSessions)
//         .set({
//             deletedAt: null,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(focusSessions.id, id),
//                 eq(focusSessions.userId, userId)
//             )
//         )
//         .returning();

//     if (!restored) {
//         throw new DailyUseCoreServiceError(
//             "Focus session not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return restored;
// };

// /**
//  * 43. Retrieves the active focus session.
//  */
// export const getActiveFocusSessionService = async (
//     userId: string
// ): Promise<TSelectFocusSession | undefined> => {
//     assertUserId(userId);

//     return db.query.focusSessions.findFirst({
//         where: and(
//             eq(focusSessions.userId, userId),
//             isNull(focusSessions.endedAt),
//             isNull(focusSessions.deletedAt)
//         ),
//         orderBy: desc(focusSessions.startedAt),
//     });
// };

// /**
//  * 44. Retrieves recent focus sessions.
//  */
// export const getRecentFocusSessionsService = async (
//     userId: string,
//     limit = 20
// ): Promise<TSelectFocusSession[]> => {
//     assertUserId(userId);
//     assertPositiveNumber(limit, "Limit");

//     return db.query.focusSessions.findMany({
//         where: and(
//             eq(focusSessions.userId, userId),
//             isNull(focusSessions.deletedAt)
//         ),
//         orderBy: desc(focusSessions.startedAt),
//         limit,
//     });
// };

// /**
//  * 45. Retrieves focus sessions for synchronization.
//  */
// export const getFocusSessionsForSyncService = async (
//     userId: string,
//     since: Date
// ): Promise<TSelectFocusSession[]> => {
//     assertUserId(userId);

//     return db.query.focusSessions.findMany({
//         where: and(
//             eq(focusSessions.userId, userId),
//             gte(focusSessions.updatedAt, since)
//         ),
//         orderBy: focusSessions.updatedAt,
//     });
// };

// /**
//  * 46. Retrieves focus statistics.
//  */
// export const getFocusSessionStatisticsService = async (
//     userId: string,
//     startDate: Date,
//     endDate: Date
// ): Promise<{
//     totalSessions: number;
//     completedCycles: number;
//     totalFocusMinutes: number;
//     totalBreakMinutes: number;
// }> => {
//     assertUserId(userId);

//     const [result] = await db
//         .select({
//             totalSessions: sql<number>`count(*)::int`,
//             completedCycles: sql<number>`
//                 count(*) filter (
//                     where ${focusSessions.completedFullCycle} = true
//                 )::int
//             `,
//             totalFocusMinutes: sql<number>`
//                 coalesce(sum(${focusSessions.focusMinutes}), 0)::int
//             `,
//             totalBreakMinutes: sql<number>`
//                 coalesce(sum(${focusSessions.breakMinutes}), 0)::int
//             `,
//         })
//         .from(focusSessions)
//         .where(
//             and(
//                 eq(focusSessions.userId, userId),
//                 gte(focusSessions.startedAt, startDate),
//                 lte(focusSessions.startedAt, endDate),
//                 isNull(focusSessions.deletedAt)
//             )
//         );

//     return {
//         totalSessions: result?.totalSessions ?? 0,
//         completedCycles: result?.completedCycles ?? 0,
//         totalFocusMinutes: result?.totalFocusMinutes ?? 0,
//         totalBreakMinutes: result?.totalBreakMinutes ?? 0,
//     };
// };

// // ============================================================================
// // 4. BRAIN DUMPS — CAT 6
// // ============================================================================

// /**
//  * 47. Creates a brain dump.
//  */
// export const createBrainDumpService = async (
//     userId: string,
//     data: CreateBrainDumpInput
// ): Promise<TSelectBrainDump> => {
//     assertUserId(userId);
//     assertText(data.content, "Brain dump content");

//     const [created] = await db
//         .insert(brainDumps)
//         .values({
//             ...data,
//             userId,
//         })
//         .returning();

//     if (!created) {
//         throw new DailyUseCoreServiceError(
//             "Failed to create brain dump",
//             "DATABASE_ERROR",
//             500
//         );
//     }

//     return created;
// };

// /**
//  * 48. Retrieves a brain dump by ID.
//  */
// export const getBrainDumpByIdService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectBrainDump | undefined> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     return db.query.brainDumps.findFirst({
//         where: and(
//             eq(brainDumps.id, id),
//             eq(brainDumps.userId, userId),
//             isNull(brainDumps.deletedAt)
//         ),
//     });
// };

// /**
//  * 49. Retrieves all active brain dumps.
//  */
// export const getBrainDumpsService = async (
//     userId: string
// ): Promise<TSelectBrainDump[]> => {
//     assertUserId(userId);

//     return db.query.brainDumps.findMany({
//         where: and(
//             eq(brainDumps.userId, userId),
//             isNull(brainDumps.deletedAt)
//         ),
//         orderBy: desc(brainDumps.createdAt),
//     });
// };

// /**
//  * 50. Retrieves unprocessed brain dumps.
//  */
// export const getUnprocessedBrainDumpsService = async (
//     userId: string
// ): Promise<TSelectBrainDump[]> => {
//     assertUserId(userId);

//     return db.query.brainDumps.findMany({
//         where: and(
//             eq(brainDumps.userId, userId),
//             eq(brainDumps.isProcessed, false),
//             isNull(brainDumps.deletedAt)
//         ),
//         orderBy: desc(brainDumps.createdAt),
//     });
// };

// /**
//  * 51. Updates a brain dump.
//  */
// export const updateBrainDumpService = async (
//     userId: string,
//     id: string,
//     data: UpdateBrainDumpInput
// ): Promise<TSelectBrainDump> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     if (data.content !== undefined) {
//         assertText(data.content, "Brain dump content");
//     }

//     const [updated] = await db
//         .update(brainDumps)
//         .set({
//             ...data,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(brainDumps.id, id),
//                 eq(brainDumps.userId, userId),
//                 isNull(brainDumps.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Brain dump not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 52. Marks a brain dump as processed.
//  */
// export const markBrainDumpProcessedService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectBrainDump> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [updated] = await db
//         .update(brainDumps)
//         .set({
//             isProcessed: true,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(brainDumps.id, id),
//                 eq(brainDumps.userId, userId),
//                 isNull(brainDumps.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Brain dump not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 53. Marks a brain dump as unprocessed.
//  */
// export const markBrainDumpUnprocessedService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectBrainDump> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [updated] = await db
//         .update(brainDumps)
//         .set({
//             isProcessed: false,
//             convertedToType: null,
//             convertedToId: null,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(brainDumps.id, id),
//                 eq(brainDumps.userId, userId),
//                 isNull(brainDumps.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Brain dump not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 54. Records the type and ID of a converted brain dump.
//  */
// export const convertBrainDumpReferenceService = async (
//     userId: string,
//     id: string,
//     convertedToType: TSelectBrainDump["convertedToType"],
//     convertedToId: string
// ): Promise<TSelectBrainDump> => {
//     assertUserId(userId);
//     assertRecordId(id);
//     assertRecordId(convertedToId);

//     const [updated] = await db
//         .update(brainDumps)
//         .set({
//             isProcessed: true,
//             convertedToType,
//             convertedToId,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(brainDumps.id, id),
//                 eq(brainDumps.userId, userId),
//                 isNull(brainDumps.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Brain dump not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 55. Searches brain dump content.
//  */
// export const searchBrainDumpsService = async (
//     userId: string,
//     search: string
// ): Promise<TSelectBrainDump[]> => {
//     assertUserId(userId);
//     assertText(search, "Search term");

//     return db.query.brainDumps.findMany({
//         where: and(
//             eq(brainDumps.userId, userId),
//             ilike(brainDumps.content, `%${search.trim()}%`),
//             isNull(brainDumps.deletedAt)
//         ),
//         orderBy: desc(brainDumps.createdAt),
//     });
// };

// /**
//  * 56. Retrieves brain dumps containing a tag.
//  */
// export const getBrainDumpsByTagService = async (
//     userId: string,
//     tag: string
// ): Promise<TSelectBrainDump[]> => {
//     assertUserId(userId);
//     assertText(tag, "Tag");

//     return db.query.brainDumps.findMany({
//         where: and(
//             eq(brainDumps.userId, userId),
//             sql`${brainDumps.tags} @> ARRAY[${tag}]::text[]`,
//             isNull(brainDumps.deletedAt)
//         ),
//         orderBy: desc(brainDumps.createdAt),
//     });
// };

// /**
//  * 57. Soft-deletes a brain dump.
//  */
// export const deleteBrainDumpService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectBrainDump> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const timestamp = now();

//     const [deleted] = await db
//         .update(brainDumps)
//         .set({
//             deletedAt: timestamp,
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(brainDumps.id, id),
//                 eq(brainDumps.userId, userId),
//                 isNull(brainDumps.deletedAt)
//             )
//         )
//         .returning();

//     if (!deleted) {
//         throw new DailyUseCoreServiceError(
//             "Brain dump not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return deleted;
// };

// /**
//  * 58. Restores a brain dump.
//  */
// export const restoreBrainDumpService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectBrainDump> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [restored] = await db
//         .update(brainDumps)
//         .set({
//             deletedAt: null,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(brainDumps.id, id),
//                 eq(brainDumps.userId, userId)
//             )
//         )
//         .returning();

//     if (!restored) {
//         throw new DailyUseCoreServiceError(
//             "Brain dump not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return restored;
// };

// /**
//  * 59. Retrieves brain dumps for synchronization.
//  */
// export const getBrainDumpsForSyncService = async (
//     userId: string,
//     since: Date
// ): Promise<TSelectBrainDump[]> => {
//     assertUserId(userId);

//     return db.query.brainDumps.findMany({
//         where: and(
//             eq(brainDumps.userId, userId),
//             gte(brainDumps.updatedAt, since)
//         ),
//         orderBy: brainDumps.updatedAt,
//     });
// };

// // ============================================================================
// // 5. FIELD NOTES — CAT 13
// // ============================================================================

// /**
//  * 60. Creates a field note.
//  */
// export const createFieldNoteService = async (
//     userId: string,
//     data: CreateFieldNoteInput
// ): Promise<TSelectFieldNote> => {
//     assertUserId(userId);
//     assertText(data.body, "Field note body");
//     assertDate(data.noteDate);

//     const [created] = await db
//         .insert(fieldNotes)
//         .values({
//             ...data,
//             userId,
//         })
//         .returning();

//     if (!created) {
//         throw new DailyUseCoreServiceError(
//             "Failed to create field note",
//             "DATABASE_ERROR",
//             500
//         );
//     }

//     return created;
// };

// /**
//  * 61. Retrieves a field note by ID.
//  */
// export const getFieldNoteByIdService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectFieldNote | undefined> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     return db.query.fieldNotes.findFirst({
//         where: and(
//             eq(fieldNotes.id, id),
//             eq(fieldNotes.userId, userId),
//             isNull(fieldNotes.deletedAt)
//         ),
//     });
// };

// /**
//  * 62. Retrieves field notes for a specific date.
//  */
// export const getFieldNotesByDateService = async (
//     userId: string,
//     date: string
// ): Promise<TSelectFieldNote[]> => {
//     assertUserId(userId);
//     assertDate(date);

//     return db.query.fieldNotes.findMany({
//         where: and(
//             eq(fieldNotes.userId, userId),
//             eq(fieldNotes.noteDate, date),
//             isNull(fieldNotes.deletedAt)
//         ),
//         orderBy: desc(fieldNotes.createdAt),
//     });
// };

// /**
//  * 63. Retrieves field notes within a date range.
//  */
// export const getFieldNotesByDateRangeService = async (
//     userId: string,
//     startDate: string,
//     endDate: string
// ): Promise<TSelectFieldNote[]> => {
//     assertUserId(userId);
//     assertDateRange(startDate, endDate);

//     return db.query.fieldNotes.findMany({
//         where: and(
//             eq(fieldNotes.userId, userId),
//             gte(fieldNotes.noteDate, startDate),
//             lte(fieldNotes.noteDate, endDate),
//             isNull(fieldNotes.deletedAt)
//         ),
//         orderBy: desc(fieldNotes.noteDate),
//     });
// };

// /**
//  * 64. Retrieves field notes for a project.
//  */
// export const getFieldNotesByProjectService = async (
//     userId: string,
//     projectId: string
// ): Promise<TSelectFieldNote[]> => {
//     assertUserId(userId);
//     assertRecordId(projectId);

//     return db.query.fieldNotes.findMany({
//         where: and(
//             eq(fieldNotes.userId, userId),
//             eq(fieldNotes.projectId, projectId),
//             isNull(fieldNotes.deletedAt)
//         ),
//         orderBy: desc(fieldNotes.noteDate),
//     });
// };

// /**
//  * 65. Updates a field note.
//  */
// export const updateFieldNoteService = async (
//     userId: string,
//     id: string,
//     data: UpdateFieldNoteInput
// ): Promise<TSelectFieldNote> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     if (data.body !== undefined) {
//         assertText(data.body, "Field note body");
//     }

//     if (data.noteDate !== undefined) {
//         assertDate(data.noteDate);
//     }

//     const [updated] = await db
//         .update(fieldNotes)
//         .set({
//             ...data,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(fieldNotes.id, id),
//                 eq(fieldNotes.userId, userId),
//                 isNull(fieldNotes.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Field note not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 66. Soft-deletes a field note.
//  */
// export const deleteFieldNoteService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectFieldNote> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const timestamp = now();

//     const [deleted] = await db
//         .update(fieldNotes)
//         .set({
//             deletedAt: timestamp,
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(fieldNotes.id, id),
//                 eq(fieldNotes.userId, userId),
//                 isNull(fieldNotes.deletedAt)
//             )
//         )
//         .returning();

//     if (!deleted) {
//         throw new DailyUseCoreServiceError(
//             "Field note not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return deleted;
// };

// /**
//  * 67. Restores a field note.
//  */
// export const restoreFieldNoteService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectFieldNote> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [restored] = await db
//         .update(fieldNotes)
//         .set({
//             deletedAt: null,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(fieldNotes.id, id),
//                 eq(fieldNotes.userId, userId)
//             )
//         )
//         .returning();

//     if (!restored) {
//         throw new DailyUseCoreServiceError(
//             "Field note not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return restored;
// };

// /**
//  * 68. Searches field note titles and bodies.
//  */
// export const searchFieldNotesService = async (
//     userId: string,
//     search: string
// ): Promise<TSelectFieldNote[]> => {
//     assertUserId(userId);
//     assertText(search, "Search term");

//     return db.query.fieldNotes.findMany({
//         where: and(
//             eq(fieldNotes.userId, userId),
//             isNull(fieldNotes.deletedAt),
//             or(
//                 ilike(fieldNotes.title, `%${search.trim()}%`),
//                 ilike(fieldNotes.body, `%${search.trim()}%`)
//             )
//         ),
//         orderBy: desc(fieldNotes.noteDate),
//     });
// };

// /**
//  * 69. Retrieves field notes by tag.
//  */
// export const getFieldNotesByTagService = async (
//     userId: string,
//     tag: string
// ): Promise<TSelectFieldNote[]> => {
//     assertUserId(userId);
//     assertText(tag, "Tag");

//     return db.query.fieldNotes.findMany({
//         where: and(
//             eq(fieldNotes.userId, userId),
//             sql`${fieldNotes.tags} @> ARRAY[${tag}]::text[]`,
//             isNull(fieldNotes.deletedAt)
//         ),
//         orderBy: desc(fieldNotes.noteDate),
//     });
// };

// /**
//  * 70. Retrieves recent field notes.
//  */
// export const getRecentFieldNotesService = async (
//     userId: string,
//     limit = 20
// ): Promise<TSelectFieldNote[]> => {
//     assertUserId(userId);
//     assertPositiveNumber(limit, "Limit");

//     return db.query.fieldNotes.findMany({
//         where: and(
//             eq(fieldNotes.userId, userId),
//             isNull(fieldNotes.deletedAt)
//         ),
//         orderBy: desc(fieldNotes.noteDate),
//         limit,
//     });
// };

// /**
//  * 71. Retrieves field notes for synchronization.
//  */
// export const getFieldNotesForSyncService = async (
//     userId: string,
//     since: Date
// ): Promise<TSelectFieldNote[]> => {
//     assertUserId(userId);

//     return db.query.fieldNotes.findMany({
//         where: and(
//             eq(fieldNotes.userId, userId),
//             gte(fieldNotes.updatedAt, since)
//         ),
//         orderBy: fieldNotes.updatedAt,
//     });
// };

// // ============================================================================
// // 6. HEALTH LOGS — CAT 9
// // ============================================================================

// /**
//  * 72. Creates a health log.
//  */
// export const createHealthLogService = async (
//     userId: string,
//     data: CreateHealthLogInput
// ): Promise<TSelectHealthLog> => {
//     assertUserId(userId);
//     assertDate(data.logDate);

//     if (data.sleepHours !== undefined && data.sleepHours !== null) {
//         if (data.sleepHours < 0 || data.sleepHours > 24) {
//             throw new DailyUseCoreServiceError(
//                 "Sleep hours must be between 0 and 24",
//                 "INVALID_INPUT",
//                 400
//             );
//         }
//     }

//     assertPositiveNumber(data.waterGlasses ?? 0, "Water glasses", true);
//     assertPositiveNumber(data.mealsLogged ?? 0, "Meals logged", true);

//     try {
//         const [created] = await db
//             .insert(healthLogs)
//             .values({
//                 ...data,
//                 userId,
//             })
//             .returning();

//         if (!created) {
//             throw new DailyUseCoreServiceError(
//                 "Failed to create health log",
//                 "DATABASE_ERROR",
//                 500
//             );
//         }

//         return created;
//     } catch (err) {
//         handleDatabaseError(err);
//     }
// };

// /**
//  * 73. Retrieves a health log by ID.
//  */
// export const getHealthLogByIdService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectHealthLog | undefined> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     return db.query.healthLogs.findFirst({
//         where: and(
//             eq(healthLogs.id, id),
//             eq(healthLogs.userId, userId),
//             isNull(healthLogs.deletedAt)
//         ),
//     });
// };

// /**
//  * 74. Retrieves a health log for a date.
//  */
// export const getHealthLogByDateService = async (
//     userId: string,
//     date: string
// ): Promise<TSelectHealthLog | undefined> => {
//     assertUserId(userId);
//     assertDate(date);

//     return db.query.healthLogs.findFirst({
//         where: and(
//             eq(healthLogs.userId, userId),
//             eq(healthLogs.logDate, date),
//             isNull(healthLogs.deletedAt)
//         ),
//     });
// };

// /**
//  * 75. Retrieves health logs within a date range.
//  */
// export const getHealthLogsByDateRangeService = async (
//     userId: string,
//     startDate: string,
//     endDate: string
// ): Promise<TSelectHealthLog[]> => {
//     assertUserId(userId);
//     assertDateRange(startDate, endDate);

//     return db.query.healthLogs.findMany({
//         where: and(
//             eq(healthLogs.userId, userId),
//             gte(healthLogs.logDate, startDate),
//             lte(healthLogs.logDate, endDate),
//             isNull(healthLogs.deletedAt)
//         ),
//         orderBy: desc(healthLogs.logDate),
//     });
// };

// /**
//  * 76. Updates a health log.
//  */
// export const updateHealthLogService = async (
//     userId: string,
//     id: string,
//     data: UpdateHealthLogInput
// ): Promise<TSelectHealthLog> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     if (data.sleepHours !== undefined && data.sleepHours !== null) {
//         if (data.sleepHours < 0 || data.sleepHours > 24) {
//             throw new DailyUseCoreServiceError(
//                 "Sleep hours must be between 0 and 24",
//                 "INVALID_INPUT",
//                 400
//             );
//         }
//     }

//     if (data.waterGlasses !== undefined) {
//         assertPositiveNumber(data.waterGlasses, "Water glasses", true);
//     }

//     if (data.mealsLogged !== undefined) {
//         assertPositiveNumber(data.mealsLogged, "Meals logged", true);
//     }

//     const [updated] = await db
//         .update(healthLogs)
//         .set({
//             ...data,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(healthLogs.id, id),
//                 eq(healthLogs.userId, userId),
//                 isNull(healthLogs.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Health log not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 77. Soft-deletes a health log.
//  */
// export const deleteHealthLogService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectHealthLog> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const timestamp = now();

//     const [deleted] = await db
//         .update(healthLogs)
//         .set({
//             deletedAt: timestamp,
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(healthLogs.id, id),
//                 eq(healthLogs.userId, userId),
//                 isNull(healthLogs.deletedAt)
//             )
//         )
//         .returning();

//     if (!deleted) {
//         throw new DailyUseCoreServiceError(
//             "Health log not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return deleted;
// };

// /**
//  * 78. Restores a health log.
//  */
// export const restoreHealthLogService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectHealthLog> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     try {
//         const [restored] = await db
//             .update(healthLogs)
//             .set({
//                 deletedAt: null,
//                 updatedAt: now(),
//             })
//             .where(
//                 and(
//                     eq(healthLogs.id, id),
//                     eq(healthLogs.userId, userId)
//                 )
//             )
//             .returning();

//         if (!restored) {
//             throw new DailyUseCoreServiceError(
//                 "Health log not found",
//                 "RECORD_NOT_FOUND",
//                 404
//             );
//         }

//         return restored;
//     } catch (err) {
//         handleDatabaseError(err);
//     }
// };

// /**
//  * 79. Updates water intake for a date.
//  */
// export const updateDailyWaterIntakeService = async (
//     userId: string,
//     date: string,
//     waterGlasses: number
// ): Promise<TSelectHealthLog> => {
//     assertUserId(userId);
//     assertDate(date);
//     assertPositiveNumber(waterGlasses, "Water glasses", true);

//     const [updated] = await db
//         .update(healthLogs)
//         .set({
//             waterGlasses,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(healthLogs.userId, userId),
//                 eq(healthLogs.logDate, date),
//                 isNull(healthLogs.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Health log not found for this date",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 80. Updates meal count for a date.
//  */
// export const updateDailyMealsLoggedService = async (
//     userId: string,
//     date: string,
//     mealsLogged: number
// ): Promise<TSelectHealthLog> => {
//     assertUserId(userId);
//     assertDate(date);
//     assertPositiveNumber(mealsLogged, "Meals logged", true);

//     const [updated] = await db
//         .update(healthLogs)
//         .set({
//             mealsLogged,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(healthLogs.userId, userId),
//                 eq(healthLogs.logDate, date),
//                 isNull(healthLogs.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Health log not found for this date",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 81. Updates sleep hours for a date.
//  */
// export const updateDailySleepHoursService = async (
//     userId: string,
//     date: string,
//     sleepHours: number
// ): Promise<TSelectHealthLog> => {
//     assertUserId(userId);
//     assertDate(date);

//     if (!Number.isFinite(sleepHours) || sleepHours < 0 || sleepHours > 24) {
//         throw new DailyUseCoreServiceError(
//             "Sleep hours must be between 0 and 24",
//             "INVALID_INPUT",
//             400
//         );
//     }

//     const [updated] = await db
//         .update(healthLogs)
//         .set({
//             sleepHours,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(healthLogs.userId, userId),
//                 eq(healthLogs.logDate, date),
//                 isNull(healthLogs.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Health log not found for this date",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 82. Updates workout information for a date.
//  */
// export const updateDailyWorkoutService = async (
//     userId: string,
//     date: string,
//     workedOut: boolean,
//     workoutNote?: string | null
// ): Promise<TSelectHealthLog> => {
//     assertUserId(userId);
//     assertDate(date);

//     const [updated] = await db
//         .update(healthLogs)
//         .set({
//             workedOut,
//             workoutNote: workoutNote ?? null,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(healthLogs.userId, userId),
//                 eq(healthLogs.logDate, date),
//                 isNull(healthLogs.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Health log not found for this date",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 83. Updates the burnout warning state for a date.
//  */
// export const updateBurnoutWarningService = async (
//     userId: string,
//     date: string,
//     triggered: boolean
// ): Promise<TSelectHealthLog> => {
//     assertUserId(userId);
//     assertDate(date);

//     const [updated] = await db
//         .update(healthLogs)
//         .set({
//             burnoutWarningTriggered: triggered,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(healthLogs.userId, userId),
//                 eq(healthLogs.logDate, date),
//                 isNull(healthLogs.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Health log not found for this date",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 84. Retrieves health logs for synchronization.
//  */
// export const getHealthLogsForSyncService = async (
//     userId: string,
//     since: Date
// ): Promise<TSelectHealthLog[]> => {
//     assertUserId(userId);

//     return db.query.healthLogs.findMany({
//         where: and(
//             eq(healthLogs.userId, userId),
//             gte(healthLogs.updatedAt, since)
//         ),
//         orderBy: healthLogs.updatedAt,
//     });
// };

// // ============================================================================
// // 7. CONTEXT BOOKMARKS — CAT 15
// // ============================================================================

// /**
//  * 85. Creates a context bookmark.
//  */
// export const createContextBookmarkService = async (
//     userId: string,
//     data: CreateContextBookmarkInput
// ): Promise<TSelectContextBookmark> => {
//     assertUserId(userId);
//     assertText(data.contextLabel, "Context label");
//     assertText(data.lastStopSummary, "Last stop summary");

//     const [created] = await db
//         .insert(contextBookmarks)
//         .values({
//             ...data,
//             userId,
//         })
//         .returning();

//     if (!created) {
//         throw new DailyUseCoreServiceError(
//             "Failed to create context bookmark",
//             "DATABASE_ERROR",
//             500
//         );
//     }

//     return created;
// };

// /**
//  * 86. Retrieves a context bookmark by ID.
//  */
// export const getContextBookmarkByIdService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectContextBookmark | undefined> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     return db.query.contextBookmarks.findFirst({
//         where: and(
//             eq(contextBookmarks.id, id),
//             eq(contextBookmarks.userId, userId),
//             isNull(contextBookmarks.deletedAt)
//         ),
//     });
// };

// /**
//  * 87. Retrieves all active context bookmarks.
//  */
// export const getContextBookmarksService = async (
//     userId: string
// ): Promise<TSelectContextBookmark[]> => {
//     assertUserId(userId);

//     return db.query.contextBookmarks.findMany({
//         where: and(
//             eq(contextBookmarks.userId, userId),
//             isNull(contextBookmarks.deletedAt)
//         ),
//         orderBy: desc(contextBookmarks.updatedAt),
//     });
// };

// /**
//  * 88. Retrieves unresolved context bookmarks.
//  */
// export const getUnresolvedContextBookmarksService = async (
//     userId: string
// ): Promise<TSelectContextBookmark[]> => {
//     assertUserId(userId);

//     return db.query.contextBookmarks.findMany({
//         where: and(
//             eq(contextBookmarks.userId, userId),
//             eq(contextBookmarks.isResolved, false),
//             isNull(contextBookmarks.deletedAt)
//         ),
//         orderBy: desc(contextBookmarks.updatedAt),
//     });
// };

// /**
//  * 89. Retrieves resolved context bookmarks.
//  */
// export const getResolvedContextBookmarksService = async (
//     userId: string
// ): Promise<TSelectContextBookmark[]> => {
//     assertUserId(userId);

//     return db.query.contextBookmarks.findMany({
//         where: and(
//             eq(contextBookmarks.userId, userId),
//             eq(contextBookmarks.isResolved, true),
//             isNull(contextBookmarks.deletedAt)
//         ),
//         orderBy: desc(contextBookmarks.updatedAt),
//     });
// };

// /**
//  * 90. Updates a context bookmark.
//  */
// export const updateContextBookmarkService = async (
//     userId: string,
//     id: string,
//     data: UpdateContextBookmarkInput
// ): Promise<TSelectContextBookmark> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     if (data.contextLabel !== undefined) {
//         assertText(data.contextLabel, "Context label");
//     }

//     if (data.lastStopSummary !== undefined) {
//         assertText(data.lastStopSummary, "Last stop summary");
//     }

//     const [updated] = await db
//         .update(contextBookmarks)
//         .set({
//             ...data,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(contextBookmarks.id, id),
//                 eq(contextBookmarks.userId, userId),
//                 isNull(contextBookmarks.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Context bookmark not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 91. Marks a context bookmark as resolved.
//  */
// export const resolveContextBookmarkService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectContextBookmark> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [updated] = await db
//         .update(contextBookmarks)
//         .set({
//             isResolved: true,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(contextBookmarks.id, id),
//                 eq(contextBookmarks.userId, userId),
//                 isNull(contextBookmarks.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Context bookmark not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 92. Reopens a resolved context bookmark.
//  */
// export const reopenContextBookmarkService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectContextBookmark> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [updated] = await db
//         .update(contextBookmarks)
//         .set({
//             isResolved: false,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(contextBookmarks.id, id),
//                 eq(contextBookmarks.userId, userId),
//                 isNull(contextBookmarks.deletedAt)
//             )
//         )
//         .returning();

//     if (!updated) {
//         throw new DailyUseCoreServiceError(
//             "Context bookmark not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return updated;
// };

// /**
//  * 93. Retrieves context bookmarks for a project.
//  */
// export const getContextBookmarksByProjectService = async (
//     userId: string,
//     projectId: string
// ): Promise<TSelectContextBookmark[]> => {
//     assertUserId(userId);
//     assertRecordId(projectId);

//     return db.query.contextBookmarks.findMany({
//         where: and(
//             eq(contextBookmarks.userId, userId),
//             eq(contextBookmarks.projectId, projectId),
//             isNull(contextBookmarks.deletedAt)
//         ),
//         orderBy: desc(contextBookmarks.updatedAt),
//     });
// };

// /**
//  * 94. Searches context bookmarks.
//  */
// export const searchContextBookmarksService = async (
//     userId: string,
//     search: string
// ): Promise<TSelectContextBookmark[]> => {
//     assertUserId(userId);
//     assertText(search, "Search term");

//     return db.query.contextBookmarks.findMany({
//         where: and(
//             eq(contextBookmarks.userId, userId),
//             isNull(contextBookmarks.deletedAt),
//             or(
//                 ilike(contextBookmarks.contextLabel, `%${search.trim()}%`),
//                 ilike(contextBookmarks.lastFileOrArea, `%${search.trim()}%`),
//                 ilike(contextBookmarks.lastStopSummary, `%${search.trim()}%`),
//                 ilike(contextBookmarks.nextResumeCommand, `%${search.trim()}%`),
//                 ilike(contextBookmarks.blockerNote, `%${search.trim()}%`)
//             )
//         ),
//         orderBy: desc(contextBookmarks.updatedAt),
//     });
// };

// /**
//  * 95. Soft-deletes a context bookmark.
//  */
// export const deleteContextBookmarkService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectContextBookmark> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const timestamp = now();

//     const [deleted] = await db
//         .update(contextBookmarks)
//         .set({
//             deletedAt: timestamp,
//             updatedAt: timestamp,
//         })
//         .where(
//             and(
//                 eq(contextBookmarks.id, id),
//                 eq(contextBookmarks.userId, userId),
//                 isNull(contextBookmarks.deletedAt)
//             )
//         )
//         .returning();

//     if (!deleted) {
//         throw new DailyUseCoreServiceError(
//             "Context bookmark not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return deleted;
// };

// /**
//  * 96. Restores a context bookmark.
//  */
// export const restoreContextBookmarkService = async (
//     userId: string,
//     id: string
// ): Promise<TSelectContextBookmark> => {
//     assertUserId(userId);
//     assertRecordId(id);

//     const [restored] = await db
//         .update(contextBookmarks)
//         .set({
//             deletedAt: null,
//             updatedAt: now(),
//         })
//         .where(
//             and(
//                 eq(contextBookmarks.id, id),
//                 eq(contextBookmarks.userId, userId)
//             )
//         )
//         .returning();

//     if (!restored) {
//         throw new DailyUseCoreServiceError(
//             "Context bookmark not found",
//             "RECORD_NOT_FOUND",
//             404
//         );
//     }

//     return restored;
// };

// /**
//  * 97. Retrieves the latest unresolved context bookmark.
//  */
// export const getLatestContextBookmarkService = async (
//     userId: string
// ): Promise<TSelectContextBookmark | undefined> => {
//     assertUserId(userId);

//     return db.query.contextBookmarks.findFirst({
//         where: and(
//             eq(contextBookmarks.userId, userId),
//             eq(contextBookmarks.isResolved, false),
//             isNull(contextBookmarks.deletedAt)
//         ),
//         orderBy: desc(contextBookmarks.updatedAt),
//     });
// };

// /**
//  * 98. Retrieves context bookmarks for synchronization.
//  */
// export const getContextBookmarksForSyncService = async (
//     userId: string,
//     since: Date
// ): Promise<TSelectContextBookmark[]> => {
//     assertUserId(userId);

//     return db.query.contextBookmarks.findMany({
//         where: and(
//             eq(contextBookmarks.userId, userId),
//             gte(contextBookmarks.updatedAt, since)
//         ),
//         orderBy: contextBookmarks.updatedAt,
//     });
// };

// // ============================================================================
// // 8. DAILY-USE CORE DASHBOARD / SUMMARY
// // ============================================================================

// /**
//  * 99. Retrieves a daily overview across the core modules.
//  *
//  * Queries are intentionally separate. No joins are used.
//  */
// export const getDailyUseCoreOverviewService = async (
//     userId: string,
//     date: string
// ): Promise<{
//     tasks: TSelectDailyTask[];
//     energyCheckIn: TSelectEnergyCheckIn | undefined;
//     healthLog: TSelectHealthLog | undefined;
//     focusSessions: TSelectFocusSession[];
//     brainDumps: TSelectBrainDump[];
//     fieldNotes: TSelectFieldNote[];
//     contextBookmarks: TSelectContextBookmark[];
// }> => {
//     assertUserId(userId);
//     assertDate(date);

//     const [
//         tasks,
//         energyCheckIn,
//         healthLog,
//         focusSessionsForDay,
//         brainDumpsForDay,
//         fieldNotesForDay,
//         bookmarks,
//     ] = await Promise.all([
//         getDailyTasksByDateService(userId, date),

//         getEnergyCheckInByDateService(userId, date),

//         getHealthLogByDateService(userId, date),

//         db.query.focusSessions.findMany({
//             where: and(
//                 eq(focusSessions.userId, userId),
//                 gte(
//                     focusSessions.startedAt,
//                     new Date(`${date}T00:00:00.000Z`)
//                 ),
//                 lte(
//                     focusSessions.startedAt,
//                     new Date(`${date}T23:59:59.999Z`)
//                 ),
//                 isNull(focusSessions.deletedAt)
//             ),
//             orderBy: desc(focusSessions.startedAt),
//         }),

//         db.query.brainDumps.findMany({
//             where: and(
//                 eq(brainDumps.userId, userId),
//                 gte(
//                     brainDumps.createdAt,
//                     new Date(`${date}T00:00:00.000Z`)
//                 ),
//                 lte(
//                     brainDumps.createdAt,
//                     new Date(`${date}T23:59:59.999Z`)
//                 ),
//                 isNull(brainDumps.deletedAt)
//             ),
//             orderBy: desc(brainDumps.createdAt),
//         }),

//         getFieldNotesByDateService(userId, date),

//         getUnresolvedContextBookmarksService(userId),
//     ]);

//     return {
//         tasks,
//         energyCheckIn,
//         healthLog,
//         focusSessions: focusSessionsForDay,
//         brainDumps: brainDumpsForDay,
//         fieldNotes: fieldNotesForDay,
//         contextBookmarks: bookmarks,
//     };
// };

// /**
//  * 100. Retrieves a synchronization snapshot for all seven modules.
//  *
//  * Includes soft-deleted records so clients can synchronize deletions.
//  */
// export const getDailyUseCoreSyncSnapshotService = async (
//     userId: string,
//     since: Date
// ): Promise<{
//     dailyTasks: TSelectDailyTask[];
//     energyCheckIns: TSelectEnergyCheckIn[];
//     focusSessions: TSelectFocusSession[];
//     brainDumps: TSelectBrainDump[];
//     fieldNotes: TSelectFieldNote[];
//     healthLogs: TSelectHealthLog[];
//     contextBookmarks: TSelectContextBookmark[];
//     syncedAt: Date;
// }> => {
//     assertUserId(userId);

//     const [
//         tasks,
//         energy,
//         focus,
//         dumps,
//         notes,
//         health,
//         bookmarks,
//     ] = await Promise.all([
//         getDailyTasksForSyncService(userId, since),
//         getEnergyCheckInsForSyncService(userId, since),
//         getFocusSessionsForSyncService(userId, since),
//         getBrainDumpsForSyncService(userId, since),
//         getFieldNotesForSyncService(userId, since),
//         getHealthLogsForSyncService(userId, since),
//         getContextBookmarksForSyncService(userId, since),
//     ]);

//     return {
//         dailyTasks: tasks,
//         energyCheckIns: energy,
//         focusSessions: focus,
//         brainDumps: dumps,
//         fieldNotes: notes,
//         healthLogs: health,
//         contextBookmarks: bookmarks,
//         syncedAt: now(),
//     };
// };