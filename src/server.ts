// ============================================================================
//  GNH COMMAND — API SERVER
//  Personal Life, Finance & Engineering Command Center
//  Author: Gakenye Ndiritu
//  Stack:  Node.js · Express · TypeScript · Drizzle ORM · Clerk · Pino
// ============================================================================

import express, { Request, Response, NextFunction } from "express";
import dotenv from "dotenv";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import pino from "pino";
import { createServer } from "node:http";
import { clerkMiddleware } from "@clerk/express";

// ----------------------------------------------------------------------------
//  Background jobs (enable once the scheduler exists)
// ----------------------------------------------------------------------------
// import { initScheduler } from './jobs/scheduler';

// ----------------------------------------------------------------------------
//  Route imports
// ----------------------------------------------------------------------------
import { authRouter } from "./auth/auth.route";
import loginChallengeRouter from "./auth/login-challenge.routes";

import sendTicketEmailRoute from "./middleware/emailTicket";
import routineRouter from "./services/routine/routine.route";
import priorityRouter from "./services/priority/priority.route";
import reentryRouter from "./services/reentry/reentry.route";
import healthRouter from "./services/health/health.route";
import moneyRouter from "./services/money/money.route";
import recurringRouter from "./services/recurring/recurring.route";
import communicationRouter from "./services/communication/communication.route";
import buildRouter from "./services/build/build.route";
import reflectRouter from "./services/reflect/reflect.route";

// NOTE: `requireAuth` is applied INSIDE each protected router
// (Pattern B — self-contained). Do not import it here unless a router
// is mounted without internal auth and you want app-level protection.

dotenv.config();

// ============================================================================
//  1. APP BOOTSTRAP & LOGGER
// ============================================================================

const app = express();
const PORT = process.env.PORT || 8080;
const NODE_ENV = process.env.NODE_ENV || "development";
const isProd = NODE_ENV === "production";

const loggerInstance = pino({
  level: isProd ? "info" : "debug",
  transport: !isProd ? { target: "pino-pretty" } : undefined,
});

// Trust proxy when running behind Nginx / Cloudflare
app.set("trust proxy", 1);

// ============================================================================
//  2. WEBHOOKS (raw body)
// ============================================================================

// import {
//   mpesaCallbackHandler,
//   paystackWebhookHandler,
//   stripeWebhookHandler,
// } from './payments/webhooks';
//
// app.post('/api/payments/paystack/webhook', express.raw({ type: 'application/json' }), paystackWebhookHandler);
// app.post('/api/payments/stripe/webhook', express.raw({ type: 'application/json' }), stripeWebhookHandler);
// app.post('/api/payments/mpesa/callback', express.json(), mpesaCallbackHandler);

// ============================================================================
//  3. SECURITY, COMPRESSION & GLOBAL MIDDLEWARE
// ============================================================================

app.use(helmet());
app.use(compression());

// ---- CORS ------------------------------------------------------------------

const allowedOrigins = [
  "http://localhost:5173",
  "https://ticketstream-events.netlify.app",
  "https://ticketstream.gakenye-ndiritu.co.ke",
  "https://www.ticketstream.gakenye-ndiritu.co.ke",
  "https://gakenye-ndiritu.co.ke",
  "https://www.gakenye-ndiritu.co.ke",
  ...(process.env.EXTRA_ALLOWED_ORIGINS?.split(",")
    .map((o) => o.trim())
    .filter(Boolean) ?? []),
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        allowedOrigins.includes(origin) ||
        NODE_ENV === "development"
      ) {
        callback(null, true);
      } else {
        callback(new Error("Blocked by CORS policy: Unauthorized Origin"));
      }
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  }),
);

// ---- Global rate limiter ---------------------------------------------------

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests from this IP, please try again later.",
  },
});

app.use("/api/", globalLimiter);

// ---- Body & cookie parsing -------------------------------------------------

app.use(cookieParser());
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

// ---- Auth & logging --------------------------------------------------------

app.use(clerkMiddleware());

app.use(pinoHttp({ logger: loggerInstance }));

// Optional auth debugging
if (process.env.DEBUG_AUTH === "true") {
  app.use("/api", (req: Request, _res: Response, next: NextFunction) => {
    (req as any).log.info(
      {
        url: (req as any).originalUrl,
        origin: (req as any).headers.origin,
        hasCookieHeader: !!(req as any).headers.cookie,
        // FIX: login sets `auth_token`, not `token`. Check both for safety.
        hasTokenCookie: !!(
          (req as any).cookies?.auth_token || (req as any).cookies?.token
        ),
        hasAuthHeader: !!(req as any).headers.authorization,
      },
      "auth debug",
    );

    next();
  });
}

// ============================================================================
//  4. HEALTH CHECK & SYSTEM STATUS
// ============================================================================

app.get("/", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "🚀 GNH Command API Operational",
    architecture: "Node.js / Express / Drizzle ORM",
    developer: "Gakenye Ndiritu",
    environment: NODE_ENV,
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// ============================================================================
//  5. API ROUTE REGISTRATION
// ============================================================================

// ---- Protected routers ------------------------------------------------------
//
// Each router applies `requireAuth` internally (Pattern B — self-contained).
// Mounted here before the apiRoutes array for clarity — but order between
// the two doesn't matter functionally; what matters is that a router is
// never mounted twice.

app.use("/api/routine", routineRouter);

// ---- Public / mixed routers -------------------------------------------------

const apiRoutes = [
  // ── Tier 1 · Authentication (public / optional auth) ─────────
  { path: "/api/auth", router: authRouter },
  { path: "/api/auth/login-challenges", router: loginChallengeRouter },
  { path: "/api/priority", router: priorityRouter },
  { path: "/api/reentry", router: reentryRouter },
  { path: "/api/health", router: healthRouter },
  { path: "/api/money", router: moneyRouter },
    { path: "/api/recurring", router: recurringRouter },
     { path: "/api/communication", router: communicationRouter },
     { path: "/api/build", router: buildRouter },
      { path: "/api/reflect", router: reflectRouter },
  // ── Tier 3 · Hubs ─────────────────────────────────────────────
  // { path: '/api/clients',        router: clientsRouter },
  // { path: '/api/projects',       router: projectsRouter },

  // ── Tier 4 · Daily core ───────────────────────────────────────
  // { path: '/api/tasks',          router: tasksRouter },
  // { path: '/api/energy',         router: energyRouter },
  // { path: '/api/focus',          router: focusRouter },
  // { path: '/api/brain-dumps',    router: brainDumpsRouter },
  // { path: '/api/bookmarks',      router: bookmarksRouter },

  // ── Tier 5 · Money & clients ──────────────────────────────────
  // { path: '/api/invoices',       router: invoicesRouter },
  // { path: '/api/money',          router: moneyRouter },
  // { path: '/api/subscriptions',  router: subscriptionsRouter },
  // { path: '/api/rules',          router: rulesRouter },
  // { path: '/api/comm-logs',      router: commLogsRouter },

  // ── Tier 6 · Projects, watchdog & vaults ──────────────────────
  // { path: '/api/board',          router: boardRouter },
  // { path: '/api/snippets',       router: snippetsRouter },
  // { path: '/api/monitors',       router: monitorsRouter },
  // { path: '/api/study',          router: studyRouter },
  // { path: '/api/vault',          router: vaultRouter },
  // { path: '/api/media',          router: mediaRouter },

  // ── Tier 7 · Reviews, health & sync ───────────────────────────
  // { path: '/api/milestones',     router: milestonesRouter },
  // { path: '/api/health',         router: healthRouter },
  // { path: '/api/gear',           router: gearRouter },
  // { path: '/api/reviews',        router: reviewsRouter },
  // { path: '/api/sync',           router: syncRouter },
];

apiRoutes.forEach(({ path, router }) => {
  if (typeof router === "function") {
    app.use(path, router);
  } else {
    loggerInstance.warn(
      { path },
      "⚠️ Route registration skipped: Imported module is not a valid Express router function.",
    );
  }
});

// ============================================================================
//  6. CENTRALIZED ERROR HANDLING
// ============================================================================

// 404 — no route matched
app.use((req: Request, res: Response, _next: NextFunction) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

// Global error handler
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  const isCorsError =
    typeof err?.message === "string" &&
    err.message.startsWith("Blocked by CORS");

  const status = isCorsError ? 403 : err?.status || err?.statusCode || 500;

  (req as any).log?.error({ err }, "Unhandled error");

  res.status(status).json({
    success: false,
    message: isCorsError
      ? err.message
      : isProd && status === 500
        ? "Internal server error"
        : err?.message || "Internal server error",
  });
});

// ============================================================================
//  7. SERVER INITIALIZATION & JOB BOOTUP
// ============================================================================

const server = createServer(app).listen(PORT, () => {
  console.clear();

  console.log(`
  ==========================================================
  🛡️  GNH COMMAND API INITIALIZED
  ----------------------------------------------------------
  Port:         ${PORT}
  Environment:  ${NODE_ENV}
  Process ID:   ${process.pid}
  Developer:    GAKENYE NDIRITU
  Status:       ⚡ Online & Ready for Command
  ==========================================================
  `);

  // initScheduler();
});

// ============================================================================
//  8. GRACEFUL SHUTDOWN
// ============================================================================

const shutdown = () => {
  loggerInstance.info("Received kill signal, shutting down gracefully...");

  server.close(() => {
    loggerInstance.info("HTTP server closed successfully.");
    process.exit(0);
  });

  setTimeout(() => {
    loggerInstance.error(
      "Could not close connections in time, forcefully shutting down",
    );

    process.exit(1);
  }, 10000);
};

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

export default app;
