
import {
    createHmac,
    randomInt,
    timingSafeEqual,
} from "node:crypto";

import {
    and,
    desc,
    eq,
    gt,
    inArray,
    isNull,
    lt,
    lte,
    or,
} from "drizzle-orm";

import db from "../drizzle/db";

import {
    TSelectLoginChallenge,
    TSelectDevicePushToken,
    loginChallenges,
    devicePushTokens,
    userSessions,
    users,
} from "../drizzle/schema";

import { AuthServiceError } from "./auth.service";

// ============================================================================
// CONSTANTS
// ============================================================================

export const LOGIN_CHALLENGE_TTL_MINUTES = 5;
export const LOGIN_CHALLENGE_MAX_ATTEMPTS = 5;

export const PUSH_TOKEN_MAX_LENGTH = 512;
export const DEVICE_ID_MAX_LENGTH = 128;

const MIN_DEVICE_ID_LENGTH = 8;
const MAX_TARGET_APP_LENGTH = 64;

const MINUTES_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// ============================================================================
// TYPES
// ============================================================================

export type LoginChallengeStatus =
    | "pending"
    | "approved"
    | "denied"
    | "expired";

export type PushPlatform = "ios" | "android" | "web";

export type PublicLoginChallenge = Omit<
    TSelectLoginChallenge,
    "otpCodeHash"
>;

export interface CreateLoginChallengeInput {
    userId: string;
    targetDeviceId: string;
    targetDeviceName?: string | null;
    targetApp?: string;
    ipAddress?: string | null;
    ttlMinutes?: number;
}

export interface CreatedLoginChallenge {
    challenge: PublicLoginChallenge;
    otpCode: string;

    notifiedSession: {
        id: string;
        deviceId: string;
        deviceName: string | null;
    } | null;

    pushTokens: TSelectDevicePushToken[];
}

export interface RegisterDevicePushTokenInput {
    userId: string;
    sessionId: string;
    deviceId: string;
    platform: PushPlatform;
    expoPushToken: string;
}

export interface VerifyLoginChallengeOtpInput {
    challengeId: string;
    userId: string;
    targetDeviceId: string;
    otpCode: string;
}

export interface ApproveLoginChallengeInput {
    challengeId: string;
    userId: string;
    approverSessionId: string;
}

export interface ConsumeApprovedLoginChallengeInput {
    challengeId: string;
    userId: string;
    targetDeviceId: string;
}

// ============================================================================
// INTERNAL HELPERS
// ============================================================================

const assertValidId = (
    value: string,
    label: string
): void => {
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

const assertValidDeviceId = (deviceId: string): void => {
    if (
        typeof deviceId !== "string" ||
        deviceId.trim().length < MIN_DEVICE_ID_LENGTH ||
        deviceId.length > DEVICE_ID_MAX_LENGTH
    ) {
        throw new AuthServiceError(
            "Invalid device identifier",
            "SESSION_INVALID",
            400
        );
    }
};

const hashOtp = (otp: string): string => {
    const secret = process.env.AUTH_TOKEN_SECRET;

    if (!secret || secret.length < 32) {
        throw new AuthServiceError(
            "AUTH_TOKEN_SECRET is missing or too weak",
            "CONFIG_ERROR",
            500
        );
    }

    return createHmac("sha256", secret)
        .update(otp)
        .digest("hex");
};

const safeEqualHex = (
    first: string,
    second: string
): boolean => {
    if (
        typeof first !== "string" ||
        typeof second !== "string" ||
        !/^[a-f0-9]{64}$/i.test(first) ||
        !/^[a-f0-9]{64}$/i.test(second)
    ) {
        return false;
    }

    const firstBuffer = Buffer.from(first, "hex");
    const secondBuffer = Buffer.from(second, "hex");

    return (
        firstBuffer.length === secondBuffer.length &&
        timingSafeEqual(firstBuffer, secondBuffer)
    );
};

const generateOtp = (): string =>
    randomInt(0, 1_000_000)
        .toString()
        .padStart(6, "0");

const getChallengeExpiry = (ttlMinutes: number): Date => {
    if (
        !Number.isFinite(ttlMinutes) ||
        ttlMinutes <= 0 ||
        ttlMinutes > 30
    ) {
        throw new AuthServiceError(
            "Invalid login challenge expiration",
            "CONFIG_ERROR",
            500
        );
    }

    return new Date(Date.now() + ttlMinutes * MINUTES_MS);
};

const removeOtpHash = (
    challenge: TSelectLoginChallenge
): PublicLoginChallenge => {
    const { otpCodeHash, ...publicChallenge } = challenge;

    return publicChallenge;
};

/**
 * Extracts PostgreSQL error codes, including wrapped errors.
 */
const getDatabaseErrorCode = (
    error: unknown
): string | undefined => {
    if (!error || typeof error !== "object") {
        return undefined;
    }

    const databaseError = error as {
        code?: string;
        cause?: unknown;
    };

    if (databaseError.code) {
        return databaseError.code;
    }

    if (databaseError.cause) {
        return getDatabaseErrorCode(databaseError.cause);
    }

    return undefined;
};

/**
 * Confirms that a session belongs to an active user and is still live.
 *
 * No joins are used.
 */
const getLiveSession = async (
    executor: Pick<typeof db, "select">,
    userId: string,
    sessionId: string
) => {
    const now = new Date();

    const [session] = await executor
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
        .limit(1);

    if (!session) return undefined;

    const [user] = await executor
        .select({
            id: users.id,
            isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

    if (!user || !user.isActive) return undefined;

    return session;
};

/**
 * Checks challenge ownership, pending state and expiration.
 *
 * The caller must lock the challenge row before using this helper.
 */
const assertChallengePending = (
    challenge: TSelectLoginChallenge,
    now: Date
): void => {
    if (challenge.status !== "pending") {
        throw new AuthServiceError(
            "Login challenge is no longer pending",
            "INVALID_CODE",
            400
        );
    }

    if (challenge.expiresAt <= now) {
        throw new AuthServiceError(
            "Login challenge has expired",
            "INVALID_CODE",
            400
        );
    }

    if (challenge.attemptCount >= challenge.maxAttempts) {
        throw new AuthServiceError(
            "Too many attempts. Request a new login challenge.",
            "TOO_MANY_ATTEMPTS",
            429
        );
    }
};

// ============================================================================
// CREATE LOGIN CHALLENGE
// ============================================================================

/**
 * Creates a login challenge for a new device.
 *
 * Process:
 * 1. Locks the user row to serialize challenge creation.
 * 2. Confirms the account is active.
 * 3. Looks for an active default-device session.
 * 4. Retrieves active push tokens when a trusted device is available.
 * 5. Uses push notification when an active push token exists.
 * 6. Allows email OTP fallback when push is unavailable.
 * 7. Expires older pending challenges for the same target device.
 * 8. Generates and stores an HMAC-hashed six-digit OTP.
 *
 * Notification delivery is handled by the calling controller.
 *
 * The controller should:
 * - Send a push notification when pushTokens are available.
 * - Otherwise send otpCode to the user's verified registered email.
 *
 * The OTP must never be returned to the login client.
 */
export const createLoginChallengeService = async (
    input: CreateLoginChallengeInput
): Promise<CreatedLoginChallenge> => {
    assertValidId(input.userId, "user ID");
    assertValidDeviceId(input.targetDeviceId);

    const targetDeviceId = input.targetDeviceId.trim();
    const targetApp = input.targetApp?.trim() || "other_app";

    if (targetApp.length > MAX_TARGET_APP_LENGTH) {
        throw new AuthServiceError(
            "Invalid target application",
            "SESSION_INVALID",
            400
        );
    }

    if (
        input.targetDeviceName &&
        input.targetDeviceName.length > 128
    ) {
        throw new AuthServiceError(
            "Invalid target device name",
            "SESSION_INVALID",
            400
        );
    }

    const expiresAt = getChallengeExpiry(
        input.ttlMinutes ?? LOGIN_CHALLENGE_TTL_MINUTES
    );

    const otpCode = generateOtp();
    const otpCodeHash = hashOtp(otpCode);
    const now = new Date();

    return db.transaction(async (tx) => {
        // Serialize challenge creation for this user.
        const [user] = await tx
            .select({
                id: users.id,
                isActive: users.isActive,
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

        // Find the trusted default device.
        const [trustedSession] = await tx
            .select({
                id: userSessions.id,
                userId: userSessions.userId,
                deviceId: userSessions.deviceId,
                deviceName: userSessions.deviceName,
            })
            .from(userSessions)
            .where(
                and(
                    eq(userSessions.userId, input.userId),
                    eq(userSessions.isDefaultDevice, true),
                    isNull(userSessions.revokedAt),
                    gt(userSessions.expiresAt, now)
                )
            )
            .limit(1);

        // Retrieve push tokens only when a trusted session exists.
        const pushTokens: TSelectDevicePushToken[] =
            trustedSession
                ? await tx
                    .select()
                    .from(devicePushTokens)
                    .where(
                        and(
                            eq(devicePushTokens.userId, input.userId),
                            eq(
                                devicePushTokens.deviceId,
                                trustedSession.deviceId
                            ),
                            eq(devicePushTokens.isActive, true),
                            or(
                                isNull(devicePushTokens.sessionId),
                                eq(
                                    devicePushTokens.sessionId,
                                    trustedSession.id
                                )
                            )
                        )
                    )
                : [];

        /**
         * Associate the challenge with the trusted session only
         * when an active push token is available.
         *
         * This prevents an unnotified device from being treated
         * as the device authorized to approve the challenge.
         *
         * When there is no push token, the controller must use
         * the registered email OTP fallback.
         */
        const pushAvailable = pushTokens.length > 0;

        const notifiedSession = (
            trustedSession && pushAvailable
        )
            ? {
                id: trustedSession.id,
                deviceId: trustedSession.deviceId,
                deviceName: trustedSession.deviceName,
            }
            : null;

        // Expire previous pending challenges for this target device.
        await tx
            .update(loginChallenges)
            .set({
                status: "expired",
            })
            .where(
                and(
                    eq(loginChallenges.userId, input.userId),
                    eq(
                        loginChallenges.targetDeviceId,
                        targetDeviceId
                    ),
                    eq(loginChallenges.status, "pending")
                )
            );

        const [challenge] = await tx
            .insert(loginChallenges)
            .values({
                userId: input.userId,
                notifiedSessionId: notifiedSession?.id ?? null,
                targetDeviceId,
                targetDeviceName: input.targetDeviceName ?? null,
                targetApp,
                ipAddress: input.ipAddress ?? null,
                otpCodeHash,
                status: "pending",
                attemptCount: 0,
                maxAttempts: LOGIN_CHALLENGE_MAX_ATTEMPTS,
                expiresAt,
            })
            .returning();

        if (!challenge) {
            throw new AuthServiceError(
                "Failed to create login challenge",
                "INVALID_TOKEN",
                500
            );
        }

        return {
            challenge: removeOtpHash(challenge),
            otpCode,
            notifiedSession,
            pushTokens: pushAvailable ? pushTokens : [],
        };
    });
};

// ============================================================================
// RETRIEVE LOGIN CHALLENGE
// ============================================================================

/**
 * Retrieves a challenge belonging to the specified user.
 *
 * The OTP hash is never returned.
 */
export const getLoginChallengeService = async (
    challengeId: string,
    userId: string
): Promise<PublicLoginChallenge | undefined> => {
    assertValidId(challengeId, "challenge ID");
    assertValidId(userId, "user ID");

    const [challenge] = await db
        .select()
        .from(loginChallenges)
        .where(
            and(
                eq(loginChallenges.id, challengeId),
                eq(loginChallenges.userId, userId)
            )
        )
        .limit(1);

    if (!challenge) return undefined;

    const now = new Date();

    // Automatically expire a pending challenge when it times out.
    if (
        challenge.status === "pending" &&
        challenge.expiresAt <= now
    ) {
        const [updated] = await db
            .update(loginChallenges)
            .set({
                status: "expired",
            })
            .where(
                and(
                    eq(loginChallenges.id, challenge.id),
                    eq(loginChallenges.status, "pending"),
                    lte(loginChallenges.expiresAt, now)
                )
            )
            .returning();

        return removeOtpHash(
            updated ?? {
                ...challenge,
                status: "expired",
            }
        );
    }

    return removeOtpHash(challenge);
};

// ============================================================================
// MARK CHALLENGE AS NOTIFIED
// ============================================================================

/**
 * Call after the notification provider successfully accepts the push message.
 */
export const markLoginChallengeNotifiedService = async (
    challengeId: string,
    userId: string
): Promise<void> => {
    assertValidId(challengeId, "challenge ID");
    assertValidId(userId, "user ID");

    const now = new Date();

    const [updated] = await db
        .update(loginChallenges)
        .set({
            defaultDeviceNotifiedAt: now,
        })
        .where(
            and(
                eq(loginChallenges.id, challengeId),
                eq(loginChallenges.userId, userId),
                eq(loginChallenges.status, "pending"),
                gt(loginChallenges.expiresAt, now)
            )
        )
        .returning({
            id: loginChallenges.id,
        });

    if (!updated) {
        throw new AuthServiceError(
            "Login challenge is no longer active",
            "INVALID_CODE",
            400
        );
    }
};

// ============================================================================
// APPROVE LOGIN CHALLENGE
// ============================================================================

/**
 * Approves a challenge directly from the trusted device.
 *
 * Approval does not consume the challenge.
 * Consumption happens separately when the requesting device completes login.
 */
export const approveLoginChallengeService = async (
    input: ApproveLoginChallengeInput
): Promise<PublicLoginChallenge> => {
    assertValidId(input.challengeId, "challenge ID");
    assertValidId(input.userId, "user ID");
    assertValidId(input.approverSessionId, "approver session ID");

    const now = new Date();

    const result = await db.transaction(async (tx) => {
        const [challenge] = await tx
            .select()
            .from(loginChallenges)
            .where(
                and(
                    eq(loginChallenges.id, input.challengeId),
                    eq(loginChallenges.userId, input.userId)
                )
            )
            .for("update");

        if (!challenge) {
            throw new AuthServiceError(
                "Login challenge not found",
                "INVALID_CODE",
                404
            );
        }

        assertChallengePending(challenge, now);

        if (
            !challenge.notifiedSessionId ||
            challenge.notifiedSessionId !== input.approverSessionId
        ) {
            throw new AuthServiceError(
                "Only the trusted device can approve this login",
                "SESSION_INVALID",
                403
            );
        }

        const session = await getLiveSession(
            tx,
            input.userId,
            input.approverSessionId
        );

        if (!session) {
            throw new AuthServiceError(
                "Trusted device session is no longer active",
                "SESSION_INVALID",
                401
            );
        }

        const [updated] = await tx
            .update(loginChallenges)
            .set({
                status: "approved",
                approvedAt: now,
                consumedAt: null,
            })
            .where(
                and(
                    eq(loginChallenges.id, challenge.id),
                    eq(loginChallenges.status, "pending"),
                    gt(loginChallenges.expiresAt, now)
                )
            )
            .returning();

        if (!updated) {
            throw new AuthServiceError(
                "Login challenge could not be approved",
                "INVALID_CODE",
                409
            );
        }

        return updated;
    });

    return removeOtpHash(result);
};

// ============================================================================
// DENY LOGIN CHALLENGE
// ============================================================================

/**
 * Denies a pending challenge from the trusted device.
 *
 * Only the session that received the notification can deny it.
 */
export const denyLoginChallengeService = async (
    input: ApproveLoginChallengeInput
): Promise<PublicLoginChallenge> => {
    assertValidId(input.challengeId, "challenge ID");
    assertValidId(input.userId, "user ID");
    assertValidId(input.approverSessionId, "approver session ID");

    const now = new Date();

    const result = await db.transaction(async (tx) => {
        const [challenge] = await tx
            .select()
            .from(loginChallenges)
            .where(
                and(
                    eq(loginChallenges.id, input.challengeId),
                    eq(loginChallenges.userId, input.userId)
                )
            )
            .for("update");

        if (!challenge) {
            throw new AuthServiceError(
                "Login challenge not found",
                "INVALID_CODE",
                404
            );
        }

        assertChallengePending(challenge, now);

        if (
            !challenge.notifiedSessionId ||
            challenge.notifiedSessionId !== input.approverSessionId
        ) {
            throw new AuthServiceError(
                "Only the trusted device can deny this login",
                "SESSION_INVALID",
                403
            );
        }

        const session = await getLiveSession(
            tx,
            input.userId,
            input.approverSessionId
        );

        if (!session) {
            throw new AuthServiceError(
                "Trusted device session is no longer active",
                "SESSION_INVALID",
                401
            );
        }

        const [updated] = await tx
            .update(loginChallenges)
            .set({
                status: "denied",
                consumedAt: now,
            })
            .where(
                and(
                    eq(loginChallenges.id, challenge.id),
                    eq(loginChallenges.status, "pending"),
                    gt(loginChallenges.expiresAt, now)
                )
            )
            .returning();

        if (!updated) {
            throw new AuthServiceError(
                "Login challenge could not be denied",
                "INVALID_CODE",
                409
            );
        }

        return updated;
    });

    return removeOtpHash(result);
};

// ============================================================================
// CONSUME APPROVED LOGIN CHALLENGE
// ============================================================================

/**
 * Atomically consumes an approved login challenge.
 *
 * This must be called before creating a session for the requesting device.
 *
 * Security properties:
 * - The challenge must belong to the user.
 * - The target device must match.
 * - The challenge must already be approved.
 * - The challenge must not have been consumed previously.
 * - The challenge must not have expired.
 * - The user account must still be active.
 *
 * Only one request can successfully consume the approval.
 */
export const consumeApprovedLoginChallengeService = async (
    input: ConsumeApprovedLoginChallengeInput
): Promise<PublicLoginChallenge> => {
    assertValidId(input.challengeId, "challenge ID");
    assertValidId(input.userId, "user ID");
    assertValidDeviceId(input.targetDeviceId);

    const now = new Date();

    const result = await db.transaction(async (tx) => {
        const [challenge] = await tx
            .select()
            .from(loginChallenges)
            .where(
                and(
                    eq(loginChallenges.id, input.challengeId),
                    eq(loginChallenges.userId, input.userId)
                )
            )
            .for("update");

        if (!challenge) {
            throw new AuthServiceError(
                "Login challenge not found",
                "INVALID_CODE",
                404
            );
        }

        if (
            challenge.targetDeviceId !== input.targetDeviceId.trim()
        ) {
            throw new AuthServiceError(
                "This challenge belongs to another device",
                "SESSION_INVALID",
                403
            );
        }

        if (challenge.status !== "approved") {
            throw new AuthServiceError(
                "Login challenge has not been approved",
                "INVALID_CODE",
                400
            );
        }

        if (challenge.consumedAt) {
            throw new AuthServiceError(
                "Login approval has already been used",
                "INVALID_CODE",
                409
            );
        }

        if (challenge.expiresAt <= now) {
            throw new AuthServiceError(
                "Login challenge has expired",
                "INVALID_CODE",
                400
            );
        }

        const [user] = await tx
            .select({
                id: users.id,
                isActive: users.isActive,
            })
            .from(users)
            .where(eq(users.id, input.userId))
            .limit(1);

        if (!user || !user.isActive) {
            throw new AuthServiceError(
                "Account is not active",
                "USER_NOT_FOUND",
                403
            );
        }

        const [updated] = await tx
            .update(loginChallenges)
            .set({
                consumedAt: now,
            })
            .where(
                and(
                    eq(loginChallenges.id, challenge.id),
                    eq(loginChallenges.userId, input.userId),
                    eq(loginChallenges.status, "approved"),
                    isNull(loginChallenges.consumedAt),
                    gt(loginChallenges.expiresAt, now)
                )
            )
            .returning();

        if (!updated) {
            throw new AuthServiceError(
                "Login approval could not be consumed",
                "INVALID_CODE",
                409
            );
        }

        return updated;
    });

    return removeOtpHash(result);
};

// ============================================================================
// VERIFY LOGIN CHALLENGE OTP
// ============================================================================

/**
 * Verifies the six-digit OTP on the device requesting login.
 *
 * Failed attempts are committed before the error is returned.
 *
 * Successful verification approves the challenge but does not consume it.
 * The login flow must subsequently call consumeApprovedLoginChallengeService.
 */
export const verifyLoginChallengeOtpService = async (
    input: VerifyLoginChallengeOtpInput
): Promise<PublicLoginChallenge> => {
    assertValidId(input.challengeId, "challenge ID");
    assertValidId(input.userId, "user ID");
    assertValidDeviceId(input.targetDeviceId);

    if (
        typeof input.otpCode !== "string" ||
        !/^\d{6}$/.test(input.otpCode)
    ) {
        throw new AuthServiceError(
            "Enter a valid six-digit code",
            "INVALID_CODE",
            400
        );
    }

    const submittedHash = hashOtp(input.otpCode);
    const now = new Date();

    const result = await db.transaction(async (tx) => {
        const [challenge] = await tx
            .select()
            .from(loginChallenges)
            .where(
                and(
                    eq(loginChallenges.id, input.challengeId),
                    eq(loginChallenges.userId, input.userId)
                )
            )
            .for("update");

        if (!challenge) {
            throw new AuthServiceError(
                "Login challenge not found",
                "INVALID_CODE",
                404
            );
        }

        if (
            challenge.targetDeviceId !== input.targetDeviceId.trim()
        ) {
            throw new AuthServiceError(
                "This challenge belongs to another device",
                "SESSION_INVALID",
                403
            );
        }

        assertChallengePending(challenge, now);

        if (!safeEqualHex(challenge.otpCodeHash, submittedHash)) {
            const nextAttemptCount = challenge.attemptCount + 1;
            const attemptsExhausted =
                nextAttemptCount >= challenge.maxAttempts;

            const [updated] = await tx
                .update(loginChallenges)
                .set({
                    attemptCount: nextAttemptCount,
                    ...(attemptsExhausted
                        ? { status: "expired" as const }
                        : {}),
                })
                .where(
                    and(
                        eq(loginChallenges.id, challenge.id),
                        eq(loginChallenges.status, "pending")
                    )
                )
                .returning({
                    id: loginChallenges.id,
                });

            if (!updated) {
                return {
                    success: false as const,
                    error: "CONFLICT" as const,
                };
            }

            return {
                success: false as const,
                error: attemptsExhausted
                    ? "TOO_MANY_ATTEMPTS" as const
                    : "INVALID_CODE" as const,
            };
        }

        // Check that the user account remains active.
        const [user] = await tx
            .select({
                id: users.id,
                isActive: users.isActive,
            })
            .from(users)
            .where(eq(users.id, input.userId))
            .limit(1);

        if (!user || !user.isActive) {
            throw new AuthServiceError(
                "Account is not active",
                "USER_NOT_FOUND",
                403
            );
        }

        const [updated] = await tx
            .update(loginChallenges)
            .set({
                status: "approved",
                approvedAt: now,
                consumedAt: null,
            })
            .where(
                and(
                    eq(loginChallenges.id, challenge.id),
                    eq(loginChallenges.status, "pending"),
                    gt(loginChallenges.expiresAt, now)
                )
            )
            .returning();

        if (!updated) {
            return {
                success: false as const,
                error: "CONFLICT" as const,
            };
        }

        return {
            success: true as const,
            challenge: updated,
        };
    });

    // Throw only after the transaction commits.
    if (!result.success) {
        if (result.error === "TOO_MANY_ATTEMPTS") {
            throw new AuthServiceError(
                "Too many attempts. Request a new login challenge.",
                "TOO_MANY_ATTEMPTS",
                429
            );
        }

        if (result.error === "INVALID_CODE") {
            throw new AuthServiceError(
                "The verification code is incorrect",
                "INVALID_CODE",
                400
            );
        }

        throw new AuthServiceError(
            "Login challenge could not be verified. Please try again.",
            "INVALID_CODE",
            409
        );
    }

    return removeOtpHash(result.challenge);
};

// ============================================================================
// EXPIRE LOGIN CHALLENGE
// ============================================================================

/**
 * Manually expires a pending challenge.
 *
 * Ownership is checked to prevent one user from expiring another user's
 * challenge.
 */
export const expireLoginChallengeService = async (
    challengeId: string,
    userId: string
): Promise<boolean> => {
    assertValidId(challengeId, "challenge ID");
    assertValidId(userId, "user ID");

    const [updated] = await db
        .update(loginChallenges)
        .set({
            status: "expired",
        })
        .where(
            and(
                eq(loginChallenges.id, challengeId),
                eq(loginChallenges.userId, userId),
                eq(loginChallenges.status, "pending")
            )
        )
        .returning({
            id: loginChallenges.id,
        });

    return !!updated;
};

// ============================================================================
// DEVICE PUSH TOKEN REGISTRATION
// ============================================================================

/**
 * Registers or updates the push token for a device.
 *
 * The session must:
 * - Belong to the supplied user.
 * - Be active and unexpired.
 * - Match the supplied device ID.
 *
 * A device can have one current push-token record per user.
 */
export const registerDevicePushTokenService = async (
    input: RegisterDevicePushTokenInput
): Promise<TSelectDevicePushToken> => {
    assertValidId(input.userId, "user ID");
    assertValidId(input.sessionId, "session ID");
    assertValidDeviceId(input.deviceId);

    if (!["ios", "android", "web"].includes(input.platform)) {
        throw new AuthServiceError(
            "Invalid push notification platform",
            "SESSION_INVALID",
            400
        );
    }

    if (
        typeof input.expoPushToken !== "string" ||
        !input.expoPushToken.trim() ||
        input.expoPushToken.length > PUSH_TOKEN_MAX_LENGTH
    ) {
        throw new AuthServiceError(
            "Invalid Expo push token",
            "INVALID_TOKEN",
            400
        );
    }

    const now = new Date();

    return db.transaction(async (tx) => {
        const session = await getLiveSession(
            tx,
            input.userId,
            input.sessionId
        );

        if (!session) {
            throw new AuthServiceError(
                "Session is no longer valid",
                "SESSION_INVALID",
                401
            );
        }

        if (session.deviceId !== input.deviceId.trim()) {
            throw new AuthServiceError(
                "Device identifier does not match the session",
                "SESSION_INVALID",
                403
            );
        }

        try {
            const [token] = await tx
                .insert(devicePushTokens)
                .values({
                    userId: input.userId,
                    sessionId: input.sessionId,
                    deviceId: input.deviceId.trim(),
                    platform: input.platform,
                    expoPushToken: input.expoPushToken.trim(),
                    isActive: true,
                    lastSeenAt: now,
                })
                .onConflictDoUpdate({
                    target: [
                        devicePushTokens.userId,
                        devicePushTokens.deviceId,
                    ],
                    set: {
                        sessionId: input.sessionId,
                        platform: input.platform,
                        expoPushToken: input.expoPushToken.trim(),
                        isActive: true,
                        lastSeenAt: now,
                    },
                })
                .returning();

            if (!token) {
                throw new AuthServiceError(
                    "Failed to register device push token",
                    "INVALID_TOKEN",
                    500
                );
            }

            return token;
        } catch (error) {
            if (error instanceof AuthServiceError) {
                throw error;
            }

            // Only a unique-constraint violation should be translated
            // into a token ownership conflict.
            if (getDatabaseErrorCode(error) === "23505") {
                throw new AuthServiceError(
                    "This push token is already registered to another device",
                    "IDENTITY_TAKEN",
                    409
                );
            }

            throw error;
        }
    });
};

// ============================================================================
// LIST ACTIVE DEVICE PUSH TOKENS
// ============================================================================

/**
 * Lists active push tokens for a user.
 *
 * Optionally filters by device ID or session ID.
 */
export const listActiveDevicePushTokensService = async (
    userId: string,
    filters: {
        deviceId?: string;
        sessionId?: string;
    } = {}
): Promise<TSelectDevicePushToken[]> => {
    assertValidId(userId, "user ID");

    const conditions = [
        eq(devicePushTokens.userId, userId),
        eq(devicePushTokens.isActive, true),
    ];

    if (filters.deviceId) {
        assertValidDeviceId(filters.deviceId);

        conditions.push(
            eq(devicePushTokens.deviceId, filters.deviceId.trim())
        );
    }

    if (filters.sessionId) {
        assertValidId(filters.sessionId, "session ID");

        conditions.push(
            eq(devicePushTokens.sessionId, filters.sessionId)
        );
    }

    return db
        .select()
        .from(devicePushTokens)
        .where(and(...conditions))
        .orderBy(desc(devicePushTokens.lastSeenAt));
};

// ============================================================================
// DEACTIVATE DEVICE PUSH TOKEN
// ============================================================================

/**
 * Deactivates the push token associated with a user's device.
 */
export const deactivateDevicePushTokenService = async (
    userId: string,
    deviceId: string
): Promise<boolean> => {
    assertValidId(userId, "user ID");
    assertValidDeviceId(deviceId);

    const [updated] = await db
        .update(devicePushTokens)
        .set({
            isActive: false,
        })
        .where(
            and(
                eq(devicePushTokens.userId, userId),
                eq(devicePushTokens.deviceId, deviceId.trim()),
                eq(devicePushTokens.isActive, true)
            )
        )
        .returning({
            id: devicePushTokens.id,
        });

    return !!updated;
};

// ============================================================================
// REMOVE DEVICE PUSH TOKEN
// ============================================================================

/**
 * Permanently removes a device push-token record.
 *
 * Prefer deactivation when you want to preserve the device registration
 * record for auditing or future reactivation.
 */
export const removeDevicePushTokenService = async (
    userId: string,
    deviceId: string
): Promise<boolean> => {
    assertValidId(userId, "user ID");
    assertValidDeviceId(deviceId);

    const [deleted] = await db
        .delete(devicePushTokens)
        .where(
            and(
                eq(devicePushTokens.userId, userId),
                eq(devicePushTokens.deviceId, deviceId.trim())
            )
        )
        .returning({
            id: devicePushTokens.id,
        });

    return !!deleted;
};

// ============================================================================
// EXPIRE AND PURGE OLD CHALLENGES
// ============================================================================

/**
 * Expires pending challenges that have passed their expiration time.
 */
export const expirePendingLoginChallengesService = async (): Promise<number> => {
    const now = new Date();

    const expired = await db
        .update(loginChallenges)
        .set({
            status: "expired",
        })
        .where(
            and(
                eq(loginChallenges.status, "pending"),
                lte(loginChallenges.expiresAt, now)
            )
        )
        .returning({
            id: loginChallenges.id,
        });

    return expired.length;
};

/**
 * Maintenance operation.
 *
 * First expires pending challenges whose expiration time has passed.
 * Then deletes:
 * - Expired challenges older than 24 hours.
 * - Denied challenges older than 24 hours.
 * - Approved challenges consumed more than 24 hours ago.
 * - Approved but unconsumed challenges created more than 24 hours ago.
 */
export const purgeExpiredLoginChallengesService = async (): Promise<{
    expired: number;
    deleted: number;
}> => {
    const now = new Date();

    const deletionCutoff = new Date(
        now.getTime() - DAY_MS
    );

    return db.transaction(async (tx) => {
        const expired = await tx
            .update(loginChallenges)
            .set({
                status: "expired",
            })
            .where(
                and(
                    eq(loginChallenges.status, "pending"),
                    lte(loginChallenges.expiresAt, now)
                )
            )
            .returning({
                id: loginChallenges.id,
            });

        const expiredOrDenied = and(
            inArray(loginChallenges.status, [
                "expired",
                "denied",
            ]),
            lt(loginChallenges.expiresAt, deletionCutoff)
        );

        const consumedApproved = and(
            eq(loginChallenges.status, "approved"),
            lt(loginChallenges.consumedAt, deletionCutoff)
        );

        const staleUnconsumedApproved = and(
            eq(loginChallenges.status, "approved"),
            isNull(loginChallenges.consumedAt),
            lt(loginChallenges.createdAt, deletionCutoff)
        );

        const deleted = await tx
            .delete(loginChallenges)
            .where(
                or(
                    expiredOrDenied,
                    consumedApproved,
                    staleUnconsumedApproved
                )
            )
            .returning({
                id: loginChallenges.id,
            });

        return {
            expired: expired.length,
            deleted: deleted.length,
        };
    });
};
