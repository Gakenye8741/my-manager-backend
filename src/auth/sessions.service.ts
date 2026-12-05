
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
    and,
    asc,
    desc,
    eq,
    gt,
    inArray,
    isNull,
    lt,
    ne,
    or,
} from "drizzle-orm";

import db from "../drizzle/db";
import {
    TSelectUserSession,
    users,
    userSessions,
    refreshTokens,
    loginChallenges,
} from "../drizzle/schema";
import { AuthServiceError } from "./auth.service";

// ============================================================================
// CONSTANTS & TYPES
// ============================================================================

export const REFRESH_TOKEN_TTL_DAYS = 30;
export const SESSION_TTL_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Database update executor shared by the database and transaction handles.
 */
type UpdateExecutor = Pick<typeof db, "update">;

/**
 * Opaque refresh tokens have high entropy, so SHA-256 is sufficient.
 * Only the hash is ever persisted.
 */
const sha256 = (value: string): string =>
    createHash("sha256").update(value).digest("hex");

const generateOpaqueToken = (): { token: string; hash: string } => {
    const token = randomBytes(48).toString("base64url");

    return {
        token,
        hash: sha256(token),
    };
};

const getExpiryDate = (days: number): Date => {
    if (!Number.isFinite(days) || days <= 0 || days > 365) {
        throw new AuthServiceError(
            "Invalid token expiration period",
            "CONFIG_ERROR",
            500
        );
    }

    return new Date(Date.now() + days * DAY_MS);
};

const getEarlierDate = (first: Date, second: Date): Date =>
    first.getTime() <= second.getTime() ? first : second;

const assertValidId = (value: string, label: string): void => {
    if (
        typeof value !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
            value
        )
    ) {
        throw new AuthServiceError(
            `Invalid ${label}`,
            "INVALID_TOKEN",
            400
        );
    }
};

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

/**
 * Revokes sessions and all unrevoked refresh tokens belonging to them.
 *
 * Refresh tokens are revoked first to prevent a session from remaining
 * refreshable after its session has been revoked.
 */
const revokeSessionRows = async (
    ex: UpdateExecutor,
    sessionIds: string[],
    reason: string
): Promise<void> => {
    const uniqueIds = [...new Set(sessionIds)];

    if (uniqueIds.length === 0) return;

    const now = new Date();

    await ex
        .update(refreshTokens)
        .set({
            revokedAt: now,
            revokedReason: reason,
        })
        .where(
            and(
                inArray(refreshTokens.sessionId, uniqueIds),
                isNull(refreshTokens.revokedAt)
            )
        );

    await ex
        .update(userSessions)
        .set({
            revokedAt: now,
            isDefaultDevice: false,
        })
        .where(
            and(
                inArray(userSessions.id, uniqueIds),
                isNull(userSessions.revokedAt)
            )
        );
};

/**
 * Revokes an entire refresh-token family inside an existing transaction.
 *
 * The associated sessions are also revoked. This is deliberately performed
 * inside the caller's transaction so reuse detection cannot be rolled back
 * by throwing an exception.
 */
const revokeRefreshTokenFamilyRows = async (
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    familyId: string,
    reason: string
): Promise<void> => {
    const rows = await tx
        .select({
            sessionId: refreshTokens.sessionId,
        })
        .from(refreshTokens)
        .where(eq(refreshTokens.familyId, familyId));

    const sessionIds = [
        ...new Set(rows.map((row) => row.sessionId)),
    ];

    const now = new Date();

    await tx
        .update(refreshTokens)
        .set({
            revokedAt: now,
            revokedReason: reason,
        })
        .where(
            and(
                eq(refreshTokens.familyId, familyId),
                isNull(refreshTokens.revokedAt)
            )
        );

    await revokeSessionRows(tx, sessionIds, reason);
};

// ============================================================================
// SESSIONS
// ============================================================================

export interface CreateSessionInput {
    userId: string;
    deviceId: string;
    deviceName?: string | null;
    clientApp?: "web" | "mobile";
    deviceInfo?: string | null;
    ipAddress?: string | null;
    clerkSessionId?: string | null;
    isDefaultDevice?: boolean;
    expiresAt?: Date;
}

/**
 * Creates a session while enforcing:
 *
 * 1. One unrevoked session per device.
 * 2. The user's maximum concurrent-session limit.
 * 3. One default device per user.
 * 4. Active-account requirements.
 *
 * The user row is locked to serialize concurrent login/session-creation
 * requests for the same user.
 */
export const createSessionService = async (
    input: CreateSessionInput
): Promise<TSelectUserSession> => {
    assertValidId(input.userId, "user ID");

    if (
        typeof input.deviceId !== "string" ||
        input.deviceId.trim().length < 8 ||
        input.deviceId.length > 128
    ) {
        throw new AuthServiceError(
            "Invalid device identifier",
            "SESSION_INVALID",
            400
        );
    }

    const deviceId = input.deviceId.trim();
    const now = new Date();

    const expiresAt =
        input.expiresAt ??
        new Date(now.getTime() + SESSION_TTL_DAYS * DAY_MS);

    if (!(expiresAt instanceof Date) || expiresAt <= now) {
        throw new AuthServiceError(
            "Session expiration must be in the future",
            "SESSION_INVALID",
            400
        );
    }

    if (
        input.clientApp !== undefined &&
        !["web", "mobile"].includes(input.clientApp)
    ) {
        throw new AuthServiceError(
            "Invalid client application",
            "SESSION_INVALID",
            400
        );
    }

    return db.transaction(async (tx) => {
        // Lock the user row to prevent concurrent session-cap races.
        const [user] = await tx
            .select({
                id: users.id,
                isActive: users.isActive,
                maxConcurrentSessions: users.maxConcurrentSessions,
            })
            .from(users)
            .where(eq(users.id, input.userId))
            .for("update");

        if (!user || !user.isActive) {
            throw new AuthServiceError(
                "Account is not active",
                "USER_NOT_FOUND",
                403
            );
        }

        const maxSessions = Math.max(
            1,
            user.maxConcurrentSessions ?? 1
        );

        // --------------------------------------------------------------------
        // 1. Replace previous sessions on this device.
        // --------------------------------------------------------------------

        const sameDevice = await tx
            .select({
                id: userSessions.id,
            })
            .from(userSessions)
            .where(
                and(
                    eq(userSessions.userId, input.userId),
                    eq(userSessions.deviceId, deviceId),
                    isNull(userSessions.revokedAt)
                )
            );

        await revokeSessionRows(
            tx,
            sameDevice.map((session) => session.id),
            "replaced"
        );

        // --------------------------------------------------------------------
        // 2. Enforce maximum concurrent sessions.
        // --------------------------------------------------------------------

        const liveSessions = await tx
            .select()
            .from(userSessions)
            .where(
                and(
                    eq(userSessions.userId, input.userId),
                    isNull(userSessions.revokedAt),
                    gt(userSessions.expiresAt, now)
                )
            )
            .orderBy(asc(userSessions.lastActiveAt));

        const overflow =
            liveSessions.length - maxSessions + 1;

        if (overflow > 0) {
            // Non-default sessions are removed before default sessions.
            const nonDefault = liveSessions.filter(
                (session) => !session.isDefaultDevice
            );

            const defaults = liveSessions.filter(
                (session) => session.isDefaultDevice
            );

            const toRevoke = [
                ...nonDefault,
                ...defaults,
            ]
                .slice(0, overflow)
                .map((session) => session.id);

            await revokeSessionRows(
                tx,
                toRevoke,
                "session_limit"
            );
        }

        // --------------------------------------------------------------------
        // 3. Enforce one default device.
        // --------------------------------------------------------------------

        if (input.isDefaultDevice) {
            await tx
                .update(userSessions)
                .set({
                    isDefaultDevice: false,
                })
                .where(
                    and(
                        eq(userSessions.userId, input.userId),
                        eq(userSessions.isDefaultDevice, true),
                        isNull(userSessions.revokedAt)
                    )
                );
        }

        // --------------------------------------------------------------------
        // 4. Create the new session.
        // --------------------------------------------------------------------

        const [session] = await tx
            .insert(userSessions)
            .values({
                userId: input.userId,
                deviceId,
                deviceName: input.deviceName ?? null,
                clientApp: input.clientApp ?? "mobile",
                deviceInfo: input.deviceInfo ?? null,
                ipAddress: input.ipAddress ?? null,
                clerkSessionId: input.clerkSessionId ?? null,
                isDefaultDevice: input.isDefaultDevice ?? false,
                expiresAt,
            })
            .returning();

        if (!session) {
            throw new AuthServiceError(
                "Failed to create session",
                "SESSION_INVALID",
                500
            );
        }

        return session;
    });
};

/**
 * Lists all active sessions, newest activity first.
 */
export const listActiveSessionsService = async (
    userId: string
): Promise<TSelectUserSession[]> => {
    assertValidId(userId, "user ID");

    return db
        .select()
        .from(userSessions)
        .where(
            and(
                eq(userSessions.userId, userId),
                isNull(userSessions.revokedAt),
                gt(userSessions.expiresAt, new Date())
            )
        )
        .orderBy(desc(userSessions.lastActiveAt));
};

/**
 * Roadmap-compatible session-listing export.
 *
 * Currently returns active sessions, matching listActiveSessionsService.
 */
export const listSessionsService = listActiveSessionsService;

/**
 * Retrieves a session by its ID.
 */
export const getSessionByIdService = async (
    sessionId: string
): Promise<TSelectUserSession | undefined> => {
    assertValidId(sessionId, "session ID");

    return db.query.userSessions.findFirst({
        where: eq(userSessions.id, sessionId),
    });
};

/**
 * Retrieves an active, unexpired session using its Clerk session ID.
 */
export const getSessionByClerkSessionIdService = async (
    clerkSessionId: string
): Promise<TSelectUserSession | undefined> => {
    if (!clerkSessionId?.trim()) return undefined;

    const [session] = await db
        .select()
        .from(userSessions)
        .where(
            and(
                eq(userSessions.clerkSessionId, clerkSessionId),
                isNull(userSessions.revokedAt),
                gt(userSessions.expiresAt, new Date())
            )
        )
        .limit(1);

    return session;
};

/**
 * Checks whether a session is currently live.
 *
 * Also checks whether its associated user account is active.
 */

export const isSessionLiveService = async (
    sessionId: string
): Promise<boolean> => {
    assertValidId(sessionId, "session ID");

    const now = new Date();

    const [session] = await db
        .select({
            id: userSessions.id,
            userId: userSessions.userId,
        })
        .from(userSessions)
        .where(
            and(
                eq(userSessions.id, sessionId),
                isNull(userSessions.revokedAt),
                gt(userSessions.expiresAt, now)
            )
        )
        .limit(1);

    if (!session) return false;

    const [user] = await db
        .select({
            id: users.id,
            isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);

    return !!user && user.isActive;
};


/**
 * Updates last activity only for a live session.
 */
export const touchSessionService = async (
    sessionId: string,
    ipAddress?: string | null
): Promise<void> => {
    assertValidId(sessionId, "session ID");

    const now = new Date();

    await db
        .update(userSessions)
        .set({
            lastActiveAt: now,
            ...(ipAddress ? { ipAddress } : {}),
        })
        .where(
            and(
                eq(userSessions.id, sessionId),
                isNull(userSessions.revokedAt),
                gt(userSessions.expiresAt, now)
            )
        );
};

/**
 * Changes the default device.
 *
 * The user row is locked to serialize simultaneous default-device changes.
 */
export const setDefaultDeviceService = async (
    userId: string,
    sessionId: string
): Promise<TSelectUserSession> => {
    assertValidId(userId, "user ID");
    assertValidId(sessionId, "session ID");

    return db.transaction(async (tx) => {
        const [user] = await tx
            .select({
                id: users.id,
                isActive: users.isActive,
            })
            .from(users)
            .where(eq(users.id, userId))
            .for("update");

        if (!user || !user.isActive) {
            throw new AuthServiceError(
                "Account is not active",
                "USER_NOT_FOUND",
                403
            );
        }

        const now = new Date();

        const [target] = await tx
            .select()
            .from(userSessions)
            .where(
                and(
                    eq(userSessions.id, sessionId),
                    eq(userSessions.userId, userId),
                    isNull(userSessions.revokedAt),
                    gt(userSessions.expiresAt, now)
                )
            )
            .for("update");

        if (!target) {
            throw new AuthServiceError(
                "Session not found or no longer active",
                "SESSION_INVALID",
                404
            );
        }

        // Clear existing defaults before setting the new default.
        await tx
            .update(userSessions)
            .set({
                isDefaultDevice: false,
            })
            .where(
                and(
                    eq(userSessions.userId, userId),
                    eq(userSessions.isDefaultDevice, true),
                    isNull(userSessions.revokedAt)
                )
            );

        const [updated] = await tx
            .update(userSessions)
            .set({
                isDefaultDevice: true,
            })
            .where(
                and(
                    eq(userSessions.id, sessionId),
                    eq(userSessions.userId, userId),
                    isNull(userSessions.revokedAt),
                    gt(userSessions.expiresAt, now)
                )
            )
            .returning();

        if (!updated) {
            throw new AuthServiceError(
                "Failed to set default device",
                "SESSION_INVALID",
                500
            );
        }

        return updated;
    });
};

/**
 * Revokes one session and its refresh tokens.
 */
export const revokeSessionService = async (
    sessionId: string,
    reason: string = "logout"
): Promise<void> => {
    assertValidId(sessionId, "session ID");

    await db.transaction(async (tx) => {
        await revokeSessionRows(tx, [sessionId], reason);
    });
};

/**
 * Revokes all sessions belonging to a user.
 *
 * Optionally preserves one session, useful when a user changes their
 * password but wants to remain logged in on the current device.
 */
export const revokeAllSessionsService = async (
    userId: string,
    reason: string = "logout_all",
    exceptSessionId?: string
): Promise<number> => {
    assertValidId(userId, "user ID");

    if (exceptSessionId) {
        assertValidId(exceptSessionId, "session ID");
    }

    return db.transaction(async (tx) => {
        const conditions = [
            eq(userSessions.userId, userId),
            isNull(userSessions.revokedAt),
        ];

        if (exceptSessionId) {
            conditions.push(ne(userSessions.id, exceptSessionId));
        }

        const sessions = await tx
            .select({
                id: userSessions.id,
            })
            .from(userSessions)
            .where(and(...conditions));

        const ids = sessions.map((session) => session.id);

        await revokeSessionRows(tx, ids, reason);

        return ids.length;
    });
};

// ============================================================================
// REFRESH TOKENS
// ============================================================================

export interface IssuedRefreshToken {
    /** Raw opaque token. Return to client once; never persist it. */
    token: string;
    expiresAt: Date;
    familyId: string;
    sessionId: string;
}

export interface IssueRefreshTokenInput {
    userId: string;
    sessionId: string;
    familyId?: string;
    ipAddress?: string | null;
    userAgent?: string | null;
    ttlDays?: number;
}

/**
 * Issues the first refresh token in a login chain.
 *
 * The associated session and user must both be valid.
 * Token expiry cannot exceed session expiry.
 */
export const issueRefreshTokenService = async (
    input: IssueRefreshTokenInput
): Promise<IssuedRefreshToken> => {
    assertValidId(input.userId, "user ID");
    assertValidId(input.sessionId, "session ID");

    const { token, hash } = generateOpaqueToken();
    const familyId = input.familyId ?? randomUUID();

    const requestedExpiry = getExpiryDate(
        input.ttlDays ?? REFRESH_TOKEN_TTL_DAYS
    );

    return db.transaction(async (tx) => {
        const [session] = await tx
            .select()
            .from(userSessions)
            .where(
                and(
                    eq(userSessions.id, input.sessionId),
                    eq(userSessions.userId, input.userId),
                    isNull(userSessions.revokedAt),
                    gt(userSessions.expiresAt, new Date())
                )
            )
            .for("update");

        if (!session) {
            throw new AuthServiceError(
                "Session is no longer valid",
                "SESSION_INVALID",
                401
            );
        }

        const [user] = await tx
            .select({
                id: users.id,
                isActive: users.isActive,
            })
            .from(users)
            .where(eq(users.id, input.userId));

        if (!user || !user.isActive) {
            throw new AuthServiceError(
                "Account is not active",
                "USER_NOT_FOUND",
                403
            );
        }

        const expiresAt = getEarlierDate(
            requestedExpiry,
            session.expiresAt
        );

        await tx.insert(refreshTokens).values({
            userId: input.userId,
            sessionId: input.sessionId,
            familyId,
            tokenHash: hash,
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent ?? null,
            expiresAt,
        });

        return {
            token,
            expiresAt,
            familyId,
            sessionId: input.sessionId,
        };
    });
};

/**
 * Revokes an entire refresh-token family and its associated sessions.
 */
export const revokeRefreshTokenFamilyService = async (
    familyId: string,
    reason: string = "reuse_detected"
): Promise<void> => {
    if (!familyId?.trim()) return;

    await db.transaction(async (tx) => {
        await revokeRefreshTokenFamilyRows(tx, familyId, reason);
    });
};

// ============================================================================
// REFRESH TOKEN ROTATION
// ============================================================================

/**
 * Exchanges an existing refresh token for a replacement.
 *
 * Security properties:
 *
 * - The token is located using its SHA-256 hash.
 * - The old token row is locked before rotation.
 * - Only one request can successfully rotate a particular token.
 * - The old token is marked as rotated and linked to its replacement.
 * - Replaying a rotated token revokes its entire family.
 * - Reuse detection commits before TOKEN_REUSE is returned.
 */
export const rotateRefreshTokenService = async (
    plainToken: string,
    context: {
        ipAddress?: string | null;
        userAgent?: string | null;
    } = {}
): Promise<IssuedRefreshToken & { userId: string }> => {
    if (
        typeof plainToken !== "string" ||
        plainToken.length < 20 ||
        plainToken.length > 512
    ) {
        throw new AuthServiceError(
            "Invalid refresh token",
            "INVALID_TOKEN",
            401
        );
    }

    const next = generateOpaqueToken();
    const nextId = randomUUID();

    const result = await db.transaction(async (tx) => {
        // Lock the existing token. Concurrent requests for this token wait
        // and then observe the first request's committed rotation.
        const [existing] = await tx
            .select()
            .from(refreshTokens)
            .where(
                eq(
                    refreshTokens.tokenHash,
                    sha256(plainToken)
                )
            )
            .for("update");

        if (!existing) {
            return {
                status: "invalid" as const,
            };
        }

        const now = new Date();

        // ------------------------------------------------------------
        // 1. Reuse detection.
        // ------------------------------------------------------------

        if (existing.revokedAt) {
            if (existing.revokedReason === "rotation") {
                await revokeRefreshTokenFamilyRows(
                    tx,
                    existing.familyId,
                    "reuse_detected"
                );

                return {
                    status: "reuse" as const,
                };
            }

            return {
                status: "invalid" as const,
            };
        }

        // ------------------------------------------------------------
        // 2. Expiry validation.
        // ------------------------------------------------------------

        if (existing.expiresAt <= now) {
            await tx
                .update(refreshTokens)
                .set({
                    revokedAt: now,
                    revokedReason: "expired",
                })
                .where(
                    and(
                        eq(refreshTokens.id, existing.id),
                        isNull(refreshTokens.revokedAt)
                    )
                );

            return {
                status: "expired" as const,
            };
        }

        // ------------------------------------------------------------
        // 3. Lock and validate the associated session.
        // ------------------------------------------------------------

        const [session] = await tx
            .select()
            .from(userSessions)
            .where(
                and(
                    eq(userSessions.id, existing.sessionId),
                    eq(userSessions.userId, existing.userId)
                )
            )
            .for("update");

        if (
            !session ||
            session.revokedAt ||
            session.expiresAt <= now
        ) {
            return {
                status: "session_invalid" as const,
            };
        }

        // ------------------------------------------------------------
        // 4. Validate account status.
        // ------------------------------------------------------------

        const [user] = await tx
            .select({
                id: users.id,
                isActive: users.isActive,
            })
            .from(users)
            .where(eq(users.id, existing.userId));

        if (!user || !user.isActive) {
            return {
                status: "account_inactive" as const,
            };
        }

        // ------------------------------------------------------------
        // 5. Calculate replacement expiry.
        // ------------------------------------------------------------

        const expiresAt = getEarlierDate(
            getExpiryDate(REFRESH_TOKEN_TTL_DAYS),
            session.expiresAt
        );

        // ------------------------------------------------------------
        // 6. Insert replacement.
        // ------------------------------------------------------------

        await tx.insert(refreshTokens).values({
            id: nextId,
            userId: existing.userId,
            sessionId: existing.sessionId,
            familyId: existing.familyId,
            tokenHash: next.hash,
            ipAddress: context.ipAddress ?? null,
            userAgent: context.userAgent ?? null,
            expiresAt,
        });

        // ------------------------------------------------------------
        // 7. Atomically consume the old token.
        // ------------------------------------------------------------

        const [rotated] = await tx
            .update(refreshTokens)
            .set({
                revokedAt: now,
                revokedReason: "rotation",
                replacedByTokenId: nextId,
            })
            .where(
                and(
                    eq(refreshTokens.id, existing.id),
                    isNull(refreshTokens.revokedAt)
                )
            )
            .returning({
                id: refreshTokens.id,
            });

        if (!rotated) {
            // Throwing rolls back the replacement insertion.
            throw new Error(
                "Refresh token rotation lost its conditional update"
            );
        }

        // ------------------------------------------------------------
        // 8. Update session activity.
        // ------------------------------------------------------------

        await tx
            .update(userSessions)
            .set({
                lastActiveAt: now,
                ipAddress:
                    context.ipAddress ?? session.ipAddress,
            })
            .where(
                and(
                    eq(userSessions.id, session.id),
                    isNull(userSessions.revokedAt),
                    gt(userSessions.expiresAt, now)
                )
            );

        return {
            status: "success" as const,
            userId: existing.userId,
            sessionId: existing.sessionId,
            familyId: existing.familyId,
            expiresAt,
        };
    });

    // Errors are thrown OUTSIDE the transaction so security actions,
    // particularly family revocation, remain committed.
    switch (result.status) {
        case "invalid":
            throw new AuthServiceError(
                "Invalid refresh token",
                "INVALID_TOKEN",
                401
            );

        case "expired":
            throw new AuthServiceError(
                "Refresh token expired",
                "INVALID_TOKEN",
                401
            );

        case "session_invalid":
            throw new AuthServiceError(
                "Session is no longer valid",
                "SESSION_INVALID",
                401
            );

        case "account_inactive":
            throw new AuthServiceError(
                "Account is not active",
                "USER_NOT_FOUND",
                403
            );

        case "reuse":
            throw new AuthServiceError(
                "Refresh token reuse detected. Please sign in again.",
                "TOKEN_REUSE",
                401
            );

        case "success":
            return {
                token: next.token,
                expiresAt: result.expiresAt,
                familyId: result.familyId,
                sessionId: result.sessionId,
                userId: result.userId,
            };
    }
};

// ============================================================================
// LOGOUT USING REFRESH TOKEN
// ============================================================================

/**
 * Logout using the refresh token itself.
 *
 * Revokes the associated session and all its refresh tokens.
 * Missing or unknown tokens are treated idempotently.
 */
export const revokeRefreshTokenService = async (
    plainToken: string,
    reason: string = "logout"
): Promise<void> => {
    if (
        typeof plainToken !== "string" ||
        plainToken.length < 20 ||
        plainToken.length > 512
    ) {
        return;
    }

    await db.transaction(async (tx) => {
        const [existing] = await tx
            .select({
                sessionId: refreshTokens.sessionId,
            })
            .from(refreshTokens)
            .where(
                eq(
                    refreshTokens.tokenHash,
                    sha256(plainToken)
                )
            );

        if (!existing) return;

        await revokeSessionRows(
            tx,
            [existing.sessionId],
            reason
        );
    });
};

// ============================================================================
// MAINTENANCE
// ============================================================================

/**
 * Removes old refresh tokens, expired login challenges and old sessions.
 *
 * The deletion order preserves the existing foreign-key relationships:
 * refresh tokens and old challenges are removed before their sessions.
 */
export const purgeExpiredSessionsService = async (): Promise<{
    refreshTokens: number;
    sessions: number;
    loginChallenges: number;
}> => {
    const now = Date.now();

    const cutoff7 = new Date(now - 7 * DAY_MS);
    const cutoff30 = new Date(now - 30 * DAY_MS);
    const cutoff1 = new Date(now - 1 * DAY_MS);

    return db.transaction(async (tx) => {
        const tokens = await tx
            .delete(refreshTokens)
            .where(lt(refreshTokens.expiresAt, cutoff7))
            .returning({
                id: refreshTokens.id,
            });

        const challenges = await tx
            .delete(loginChallenges)
            .where(lt(loginChallenges.expiresAt, cutoff1))
            .returning({
                id: loginChallenges.id,
            });

        const sessions = await tx
            .delete(userSessions)
            .where(
                or(
                    lt(userSessions.expiresAt, cutoff30),
                    lt(userSessions.revokedAt, cutoff30)
                )
            )
            .returning({
                id: userSessions.id,
            });

        return {
            refreshTokens: tokens.length,
            sessions: sessions.length,
            loginChallenges: challenges.length,
        };
    });
};
