// import type { Request, Response } from "express";

// /**
//  * Sends a consistent error response for service errors and unknown errors.
//  * Mirrors the auth controller's `respondWithError` behaviour but works
//  * with any `*ServiceError` that exposes `{ code, status, message }`.
//  */
// export const respondWithError = (
//     res: Response,
//     tag: string,
//     error: unknown,
//     fallback: string
// ): void => {
//     console.error(`[${tag}]`, error);

//     if (error && typeof error === "object") {
//         const e = error as Record<string, unknown>;

//         if (
//             typeof e.code === "string" &&
//             typeof e.status === "number" &&
//             typeof e.message === "string"
//         ) {
//             res.status(e.status).json({
//                 error: e.message,
//                 code: e.code,
//             });

//             return;
//         }
//     }

//     const message =
//         error instanceof Error ? error.message : fallback;

//     res.status(500).json({
//         error: message || fallback,
//     });
// };

// /**
//  * Ensures `req.userId` was populated by the auth middleware.
//  * Returns `false` and writes a 401 response when missing.
//  */
// export const requireUserId = (
//     req: Request,
//     res: Response
// ): req is Request & { userId: string } => {
//     if (!req.userId) {
//         res.status(401).json({ error: "Not authenticated" });
//         return false;
//     }

//     return true;
// };