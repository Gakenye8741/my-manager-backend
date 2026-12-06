// src/middleware/auth.middleware.ts

import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";

dotenv.config();

// ============================================================================
// TYPES
// ============================================================================

export type UserRole = "owner" | "admin" | "member";

const VALID_ROLES: UserRole[] = ["owner", "admin", "member"];

export type DecodedToken = {
  userId: string;   // UUID — matches `userId` in signAccessToken
  id: string;       // alias of userId, so req.user.id works everywhere
  sessionId: string;
  email: string;
  role: UserRole;
  fullName: string;
  iat: number;
  exp: number;
};

declare global {
  namespace Express {
    interface Request {
      user?: DecodedToken;
    }
  }
}

// ============================================================================
// TOKEN VERIFICATION
// ============================================================================

export const verifyToken = async (
  token: string,
  secret: string
): Promise<DecodedToken | null> => {
  try {
    const decoded = jwt.verify(token, secret);

    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof decoded.userId !== "string" ||
      typeof decoded.email !== "string" ||
      typeof decoded.sessionId !== "string" ||
      typeof decoded.fullName !== "string" ||
      !VALID_ROLES.includes(decoded.role as UserRole)
    ) {
      return null;
    }

    const payload = decoded as Omit<DecodedToken, "id">;

    return { ...payload, id: payload.userId };
  } catch {
    return null;
  }
};

// ============================================================================
// TOKEN EXTRACTION
// ============================================================================

const getToken = (req: Request): string | undefined => {
  const authorization = req.header("Authorization");

  return (
    req.cookies?.auth_token ||          // GNH custom-JWT cookie (web)
    req.cookies?.token ||
    authorization?.match(/^Bearer\s+(.+)$/i)?.[1]  // mobile / REST clients
  );
};

// ============================================================================
// REQUIRED AUTH
// ============================================================================

export const authMiddleware = (
  requiredRoles: UserRole | UserRole[] | "any"
) => {
  return async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    const token = getToken(req);

    if (!token) {
      res.status(401).json({
        success: false,
        message: "Sign in to GNH Command to continue.",
      });
      return;
    }

    const secret = process.env.JWT_SECRET;

    if (!secret) {
      res.status(500).json({
        success: false,
        message: "Authentication is not configured on the server.",
      });
      return;
    }

    const decodedToken = await verifyToken(token, secret);

    if (!decodedToken) {
      res.status(401).json({
        success: false,
        message: "Your session has expired. Please sign in again.",
      });
      return;
    }

    const allowedRoles =
      requiredRoles === "any"
        ? null
        : Array.isArray(requiredRoles)
          ? requiredRoles
          : [requiredRoles];

    if (allowedRoles && !allowedRoles.includes(decodedToken.role)) {
      res.status(403).json({
        success: false,
        message:
          "You don't have permission to access this resource.",
      });
      return;
    }

    req.user = decodedToken;
    next();
  };
};

// ============================================================================
// OPTIONAL AUTH
// ============================================================================
//
// Attaches req.user when the token is valid.
// Guests, expired sessions, and bad tokens all continue as anonymous.

export const optionalAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const token = getToken(req);

  if (!token) {
    next();
    return;
  }

  const secret = process.env.JWT_SECRET;

  if (!secret) {
    next();
    return;
  }

  const decodedToken = await verifyToken(token, secret);

  if (decodedToken) {
    req.user = decodedToken;
  }

  next();
};

// ============================================================================
// ROLE GUARDS
// ============================================================================

// Any authenticated user regardless of role.
export const anyAuthenticatedUser = authMiddleware("any");

// Alias used by routine.router.ts and any other new modules that just need
// "signed in".
export const requireAuth = anyAuthenticatedUser;

// Single-role guards.
export const ownerAuth = authMiddleware("owner");
export const adminAuth = authMiddleware("admin");
export const memberAuth = authMiddleware("member");

// Owner OR admin — for admin-style operations where either is allowed.
export const staffAuth = authMiddleware(["owner", "admin"]);

// Every non-owner role. Useful if you ever add more roles.
export const nonOwnerAuth = authMiddleware(["admin", "member"]);