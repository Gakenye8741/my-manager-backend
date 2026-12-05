import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";

type DomainError = { code: string; status: number; message: string };

const isDomainError = (err: unknown): err is DomainError => {
    if (!err || typeof err !== "object") return false;
    const e = err as Record<string, unknown>;
    return (
        typeof e.code === "string" &&
        typeof e.status === "number" &&
        typeof e.message === "string"
    );
};

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ZodError) {
        res.status(422).json({
            error: {
                code: "VALIDATION",
                message: "Invalid input",
                details: err.issues,
            },
        });
        return;
    }

    if (isDomainError(err)) {
        res.status(err.status).json({
            error: { code: err.code, message: err.message },
        });
        return;
    }

    // Log unexpected errors — never leak stack to client
    console.error("[unhandled]", err);
    res.status(500).json({
        error: { code: "INTERNAL", message: "Internal error" },
    });
};

export const notFoundHandler: RequestHandler = (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
};