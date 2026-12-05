// import type { RequestHandler, Response } from "express";

// import {
//     createTaskValidator,
//     updateTaskValidator,
//     markTaskStatusValidator,
//     rolloverTaskValidator,
//     listTasksQueryValidator,
//     bulkRolloverValidator,
//     rescheduleTaskValidator,
// } from "../../validators/tasks.validator";

// import {
//     createTaskService,
//     createRuleOfThreeTaskService,
//     getTaskByIdForUserService,
//     listTasksService,
//     listTasksByDateService,
//     listTasksByProjectService,
//     listRuleOfThreeForDateService,
//     listSecondaryForDateService,
//     getTodayTasksViewService,
//     updateTaskService,
//     markTaskStatusService,
//     markTaskDoneService,
//     markTaskInProgressService,
//     markTaskBlockedService,
//     rolloverTaskService,
//     bulkRolloverTasksService,
//     rescheduleTaskService,
//     reassignProjectService,
//     reassignPriorityService,
//     updateTaskActualMinutesService,
//     softDeleteTaskService,
//     restoreTaskService,
//     countRuleOfThreeService,
//     getNextRuleOfThreeSlotService,
//     getRolloverChainService,
//     listTasksUpdatedSinceService,
//     TasksServiceError,
// } from "./tasks.service";

// // ============================================================================
// // SHARED ERROR RESPONDER (inlined — matches auth.controller.ts)
// // ============================================================================

// const respondWithError = (
//     res: Response,
//     tag: string,
//     error: unknown,
//     fallback: string
// ): void => {
//     console.error(`[${tag}]`, error);

//     if (error instanceof TasksServiceError) {
//         res.status(error.status).json({
//             error: error.message,
//             code: error.code,
//         });

//         return;
//     }

//     const message =
//         error instanceof Error ? error.message : fallback;

//     res.status(500).json({
//         error: message || fallback,
//     });
// };

// // ============================================================================
// // CREATE
// // ============================================================================

// /**
//  * POST /api/tasks
//  *
//  * Creates a task. Rule-of-3 tasks acquire the next free slot automatically.
//  */
// export const createTaskHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const parsed = createTaskValidator.safeParse(req.body);

//         if (!parsed.success) {
//             res.status(400).json({
//                 error: "Invalid task input",
//                 details: parsed.error.issues,
//             });

//             return;
//         }

//         const task = await createTaskService(req.id, parsed.data);

//         const message = task.isRuleOfThree
//             ? `Rule-of-3 task created — slot ${task.ruleOfThreeOrder} of 3 secured for ${task.scheduledDate}.`
//             : `Task "${task.title}" scheduled for ${task.scheduledDate}.`;

//         res.status(201).json({
//             success: true,
//             message,
//             task,
//         });
//     } catch (error) {
//         respondWithError(res, "CREATE TASK ERROR", error, "Failed to create task");
//     }
// };

// /**
//  * POST /api/tasks/rule-of-three
//  *
//  * Creates a rule-of-3 task with the next free slot on the given day.
//  */
// export const createRuleOfThreeHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const { title, scheduledDate, projectId } = req.body as {
//             title?: string;
//             scheduledDate?: string;
//             projectId?: string;
//         };

//         if (!title || !scheduledDate) {
//             res.status(400).json({
//                 error: "title and scheduledDate are required",
//             });

//             return;
//         }

//         const task = await createRuleOfThreeTaskService(
//             req.id,
//             title,
//             scheduledDate,
//             projectId
//         );

//         res.status(201).json({
//             success: true,
//             message: `Rule-of-3 slot ${task.ruleOfThreeOrder} of 3 acquired for "${task.title}".`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "CREATE RULE3 ERROR",
//             error,
//             "Failed to create Rule-of-3 task"
//         );
//     }
// };

// // ============================================================================
// // READ
// // ============================================================================

// /**
//  * GET /api/tasks/today
//  *
//  * Returns the full "today view": Rule of 3, secondary tasks, done tasks,
//  * energy state, and whether heavy tasks are hidden due to low energy.
//  */
// export const getTodayTasksHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const date =
//             typeof req.query.date === "string" ? req.query.date : undefined;

//         const view = await getTodayTasksViewService(req.id, date);

//         const energyNote =
//             view.energy?.energyLevel === "tired"
//                 ? ` (low-energy mode: ${view.hiddenHeavyCount} heavy task${view.hiddenHeavyCount === 1 ? "" : "s"} hidden)`
//                 : "";

//         res.status(200).json({
//             success: true,
//             message: `Today's command loaded — ${view.ruleOfThree.length}/${view.ruleOfThreeCap} Rule-of-3 slots taken${energyNote}.`,
//             ...view,
//         });
//     } catch (error) {
//         respondWithError(res, "TODAY VIEW ERROR", error, "Failed to load today's view");
//     }
// };

// /**
//  * GET /api/tasks
//  *
//  * Lists tasks with filters (date range, status, project, priority, shift).
//  */
// export const listTasksHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const parsed = listTasksQueryValidator.safeParse(req.query);

//         if (!parsed.success) {
//             res.status(400).json({
//                 error: "Invalid query parameters",
//                 details: parsed.error.issues,
//             });

//             return;
//         }

//         const tasks = await listTasksService(req.id, parsed.data);

//         res.status(200).json({
//             success: true,
//             message:
//                 tasks.length === 0
//                     ? "No tasks match those filters."
//                     : `Loaded ${tasks.length} task${tasks.length === 1 ? "" : "s"}.`,
//             count: tasks.length,
//             tasks,
//         });
//     } catch (error) {
//         respondWithError(res, "LIST TASKS ERROR", error, "Failed to list tasks");
//     }
// };

// /**
//  * GET /api/tasks/date/:date
//  */
// export const listTasksByDateHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const tasks = await listTasksByDateService(req.id, req.params.date);

//         res.status(200).json({
//             success: true,
//             message: `Loaded ${tasks.length} task${tasks.length === 1 ? "" : "s"} for ${req.params.date}.`,
//             count: tasks.length,
//             tasks,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "LIST TASKS BY DATE ERROR",
//             error,
//             "Failed to list tasks for that date"
//         );
//     }
// };

// /**
//  * GET /api/tasks/project/:projectId
//  */
// export const listTasksByProjectHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const tasks = await listTasksByProjectService(req.id, req.params.projectId);

//         res.status(200).json({
//             success: true,
//             message: `Loaded ${tasks.length} task${tasks.length === 1 ? "" : "s"} for this project.`,
//             count: tasks.length,
//             tasks,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "LIST TASKS BY PROJECT ERROR",
//             error,
//             "Failed to list tasks for that project"
//         );
//     }
// };

// /**
//  * GET /api/tasks/date/:date/rule-of-three
//  */
// export const listRuleOfThreeHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const tasks = await listRuleOfThreeForDateService(req.id, req.params.date);

//         res.status(200).json({
//             success: true,
//             message: `${tasks.length} of 3 Rule-of-3 slots filled for ${req.params.date}.`,
//             count: tasks.length,
//             cap: 3,
//             tasks,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "LIST RULE3 ERROR",
//             error,
//             "Failed to list Rule-of-3 tasks"
//         );
//     }
// };

// /**
//  * GET /api/tasks/date/:date/secondary
//  *
//  * Heavy tasks are excluded when `onlyLight=true`.
//  */
// export const listSecondaryHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const onlyLight = req.query.onlyLight === "true";
//         const tasks = await listSecondaryForDateService(
//             req.id,
//             req.params.date,
//             onlyLight
//         );

//         res.status(200).json({
//             success: true,
//             message: onlyLight
//                 ? `Loaded ${tasks.length} light task${tasks.length === 1 ? "" : "s"} (heavy tasks hidden).`
//                 : `Loaded ${tasks.length} secondary task${tasks.length === 1 ? "" : "s"}.`,
//             count: tasks.length,
//             tasks,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "LIST SECONDARY ERROR",
//             error,
//             "Failed to list secondary tasks"
//         );
//     }
// };

// /**
//  * GET /api/tasks/:id
//  */
// export const getTaskHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const task = await getTaskByIdForUserService(req.id, req.params.id);

//         res.status(200).json({
//             success: true,
//             message: `Task "${task.title}" loaded.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(res, "GET TASK ERROR", error, "Task not found");
//     }
// };

// /**
//  * GET /api/tasks/:id/chain
//  *
//  * Walks the rollover chain from the original task up to the current one.
//  */
// export const getRolloverChainHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const chain = await getRolloverChainService(req.id, req.params.id);

//         res.status(200).json({
//             success: true,
//             message:
//                 chain.length === 1
//                     ? "This task has never been rolled over."
//                     : `Rollover chain: ${chain.length} generation${chain.length === 1 ? "" : "s"}.`,
//             length: chain.length,
//             chain,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "ROLLOVER CHAIN ERROR",
//             error,
//             "Failed to load rollover chain"
//         );
//     }
// };

// /**
//  * GET /api/tasks/date/:date/rule-of-three/count
//  */
// export const countRuleOfThreeHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const count = await countRuleOfThreeService(req.id, req.params.date);

//         res.status(200).json({
//             success: true,
//             message:
//                 count === 3
//                     ? `Rule of 3 is full for ${req.params.date} — 3 of 3 slots taken.`
//                     : `${3 - count} Rule-of-3 slot${3 - count === 1 ? "" : "s"} still open for ${req.params.date}.`,
//             count,
//             cap: 3,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "COUNT RULE3 ERROR",
//             error,
//             "Failed to count Rule-of-3 tasks"
//         );
//     }
// };

// /**
//  * GET /api/tasks/date/:date/rule-of-three/next-slot
//  */
// export const nextRuleOfThreeSlotHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const slot = await getNextRuleOfThreeSlotService(req.id, req.params.date);

//         res.status(200).json({
//             success: true,
//             message:
//                 slot == null
//                     ? `No Rule-of-3 slots remaining for ${req.params.date}.`
//                     : `Next available Rule-of-3 slot: ${slot}.`,
//             slot,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "NEXT SLOT ERROR",
//             error,
//             "Failed to find next Rule-of-3 slot"
//         );
//     }
// };

// /**
//  * GET /api/tasks/sync?since=ISO&limit=500
//  */
// export const syncTasksHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const since = new Date(String(req.query.since ?? 0));

//         if (Number.isNaN(since.getTime())) {
//             res.status(400).json({ error: "Invalid 'since' date" });

//             return;
//         }

//         const limit = Math.min(Number(req.query.limit ?? 500), 500);
//         const tasks = await listTasksUpdatedSinceService(req.id, since, limit);

//         res.status(200).json({
//             success: true,
//             message:
//                 tasks.length === 0
//                     ? "No task updates since that timestamp."
//                     : `Synced ${tasks.length} updated task${tasks.length === 1 ? "" : "s"}.`,
//             count: tasks.length,
//             since: since.toISOString(),
//             tasks,
//         });
//     } catch (error) {
//         respondWithError(res, "SYNC TASKS ERROR", error, "Failed to sync tasks");
//     }
// };

// // ============================================================================
// // UPDATE
// // ============================================================================

// /**
//  * PATCH /api/tasks/:id
//  */
// export const updateTaskHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const parsed = updateTaskValidator.safeParse(req.body);

//         if (!parsed.success) {
//             res.status(400).json({
//                 error: "Invalid task update",
//                 details: parsed.error.issues,
//             });

//             return;
//         }

//         const task = await updateTaskService(req.id, req.params.id, parsed.data);

//         res.status(200).json({
//             success: true,
//             message: `Task "${task.title}" updated.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(res, "UPDATE TASK ERROR", error, "Failed to update task");
//     }
// };

// /**
//  * PATCH /api/tasks/:id/status
//  */
// export const markTaskStatusHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const parsed = markTaskStatusValidator.safeParse(req.body);

//         if (!parsed.success) {
//             res.status(400).json({
//                 error: "Invalid status update",
//                 details: parsed.error.issues,
//             });

//             return;
//         }

//         const task = await markTaskStatusService(
//             req.id,
//             req.params.id,
//             parsed.data
//         );

//         res.status(200).json({
//             success: true,
//             message: `Task "${task.title}" marked as ${task.status.replace("_", " ")}.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "MARK STATUS ERROR",
//             error,
//             "Failed to update task status"
//         );
//     }
// };

// /**
//  * POST /api/tasks/:id/done
//  */
// export const markTaskDoneHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const actualMinutes = (req.body as { actualMinutes?: number })?.actualMinutes;
//         const task = await markTaskDoneService(req.id, req.params.id, actualMinutes);

//         const timeNote =
//             task.actualMinutes && task.actualMinutes > 0
//                 ? ` — ${task.actualMinutes} min logged.`
//                 : "";

//         res.status(200).json({
//             success: true,
//             message: `Task "${task.title}" completed.${timeNote}`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "MARK DONE ERROR",
//             error,
//             "Failed to complete task"
//         );
//     }
// };

// /**
//  * POST /api/tasks/:id/in-progress
//  */
// export const markTaskInProgressHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const task = await markTaskInProgressService(req.id, req.params.id);

//         res.status(200).json({
//             success: true,
//             message: `"${task.title}" is now in progress.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "MARK IN-PROGRESS ERROR",
//             error,
//             "Failed to update task"
//         );
//     }
// };

// /**
//  * POST /api/tasks/:id/blocked
//  */
// export const markTaskBlockedHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const task = await markTaskBlockedService(req.id, req.params.id);

//         res.status(200).json({
//             success: true,
//             message: `"${task.title}" marked as blocked.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "MARK BLOCKED ERROR",
//             error,
//             "Failed to update task"
//         );
//     }
// };

// /**
//  * POST /api/tasks/:id/rollover
//  *
//  * Creates a clone for tomorrow (or the supplied date), marks the source
//  * `rolled_over`. If the target day's Rule-of-3 is full, the clone is
//  * demoted to a normal task instead of failing.
//  */
// export const rolloverTaskHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const parsed = rolloverTaskValidator.safeParse(req.body);

//         if (!parsed.success) {
//             res.status(400).json({
//                 error: "Invalid rollover input",
//                 details: parsed.error.issues,
//             });

//             return;
//         }

//         const clone = await rolloverTaskService(
//             req.id,
//             req.params.id,
//             parsed.data
//         );

//         res.status(201).json({
//             success: true,
//             message: clone.isRuleOfThree
//                 ? `Rolled over to ${clone.scheduledDate} — Rule-of-3 slot ${clone.ruleOfThreeOrder} of 3 secured. Reason: "${clone.rolloverReason}".`
//                 : `Rolled over to ${clone.scheduledDate}. Reason: "${clone.rolloverReason}".`,
//             task: clone,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "ROLLOVER ERROR",
//             error,
//             "Failed to roll over task"
//         );
//     }
// };

// /**
//  * POST /api/tasks/rollover/bulk
//  *
//  * Rolls over every unfinished task from a given date.
//  */
// export const bulkRolloverHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const parsed = bulkRolloverValidator.safeParse(req.body);

//         if (!parsed.success) {
//             res.status(400).json({
//                 error: "Invalid bulk rollover input",
//                 details: parsed.error.issues,
//             });

//             return;
//         }

//         const clones = await bulkRolloverTasksService(req.id, parsed.data);

//         res.status(200).json({
//             success: true,
//             message:
//                 clones.length === 0
//                     ? "No unfinished tasks to roll over."
//                     : `Rolled over ${clones.length} task${clones.length === 1 ? "" : "s"} from ${parsed.data.fromDate} to ${parsed.data.toDate}.`,
//             count: clones.length,
//             tasks: clones,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "BULK ROLLOVER ERROR",
//             error,
//             "Failed to bulk roll over tasks"
//         );
//     }
// };

// /**
//  * PATCH /api/tasks/:id/reschedule
//  */
// export const rescheduleTaskHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const parsed = rescheduleTaskValidator.safeParse(req.body);

//         if (!parsed.success) {
//             res.status(400).json({
//                 error: "Invalid reschedule input",
//                 details: parsed.error.issues,
//             });

//             return;
//         }

//         const task = await rescheduleTaskService(req.id, req.params.id, parsed.data);

//         res.status(200).json({
//             success: true,
//             message: `Task rescheduled to ${task.scheduledDate}.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "RESCHEDULE ERROR",
//             error,
//             "Failed to reschedule task"
//         );
//     }
// };

// /**
//  * PATCH /api/tasks/:id/project
//  */
// export const reassignProjectHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const projectId = (req.body as { projectId?: string | null })?.projectId ?? null;
//         const task = await reassignProjectService(req.id, req.params.id, projectId);

//         res.status(200).json({
//             success: true,
//             message:
//                 projectId == null
//                     ? `Task "${task.title}" detached from its project.`
//                     : `Task "${task.title}" reassigned to a new project.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "REASSIGN PROJECT ERROR",
//             error,
//             "Failed to reassign project"
//         );
//     }
// };

// /**
//  * PATCH /api/tasks/:id/priority
//  */
// export const reassignPriorityHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const priority = (req.body as {
//             priority?: "low" | "medium" | "high" | "critical";
//         })?.priority;

//         if (!priority) {
//             res.status(400).json({ error: "priority is required" });

//             return;
//         }

//         const task = await reassignPriorityService(req.id, req.params.id, priority);

//         res.status(200).json({
//             success: true,
//             message: `Priority updated to ${task.priority}.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "REASSIGN PRIORITY ERROR",
//             error,
//             "Failed to reassign priority"
//         );
//     }
// };

// /**
//  * PATCH /api/tasks/:id/actual-minutes
//  */
// export const updateActualMinutesHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const raw = (req.body as { actualMinutes?: unknown })?.actualMinutes;
//         const actualMinutes = Number(raw);

//         if (!Number.isInteger(actualMinutes) || actualMinutes < 0) {
//             res.status(400).json({
//                 error: "actualMinutes must be a non-negative integer",
//             });

//             return;
//         }

//         const task = await updateTaskActualMinutesService(
//             req.id,
//             req.params.id,
//             actualMinutes
//         );

//         res.status(200).json({
//             success: true,
//             message: `Actual time logged: ${task.actualMinutes} minute${task.actualMinutes === 1 ? "" : "s"}.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "UPDATE ACTUAL MINUTES ERROR",
//             error,
//             "Failed to update actual minutes"
//         );
//     }
// };

// // ============================================================================
// // DELETE / RESTORE
// // ============================================================================

// /**
//  * DELETE /api/tasks/:id
//  *
//  * Soft-delete. Rule-of-3 slots are released for reuse.
//  */
// export const deleteTaskHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         await softDeleteTaskService(req.id, req.params.id);

//         res.status(200).json({
//             success: true,
//             message: "Task moved to trash. Any Rule-of-3 slot has been freed.",
//         });
//     } catch (error) {
//         respondWithError(res, "DELETE TASK ERROR", error, "Failed to delete task");
//     }
// };

// /**
//  * POST /api/tasks/:id/restore
//  */
// export const restoreTaskHandler: RequestHandler = async (req, res) => {
//     if (!req.id) {
//         res.status(401).json({ error: "Not authenticated" });

//         return;
//     }

//     try {
//         const task = await restoreTaskService(req.id, req.params.id);

//         res.status(200).json({
//             success: true,
//             message: `Task "${task.title}" restored.`,
//             task,
//         });
//     } catch (error) {
//         respondWithError(
//             res,
//             "RESTORE TASK ERROR",
//             error,
//             "Failed to restore task"
//         );
//     }
// };