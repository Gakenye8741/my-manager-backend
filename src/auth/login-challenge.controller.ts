
import type {
    Response,
    RequestHandler,
} from "express";

import jwt, { type JwtPayload } from "jsonwebtoken";

import {
    AuthServiceError,
} from "./auth.service";

import {
    getLoginChallengeService,
    approveLoginChallengeService,
    denyLoginChallengeService,
    verifyLoginChallengeOtpService,
    registerDevicePushTokenService,
    listActiveDevicePushTokensService,
    deactivateDevicePushTokenService,
    removeDevicePushTokenService,
} from "./login-challenge.service";

import {
    loginChallengeIdValidator,
    loginChallengeDecisionValidator,
    verifyLoginChallengeOtpValidator,
    registerDevicePushTokenValidator,
    devicePushTokenIdValidator,
} from "../validators/login-challenge.validator";

// ============================================================================
// CONSTANTS
// ============================================================================

const ACCESS_COOKIE = "auth_token";
const DEVICE_COOKIE = "device_id";

// ============================================================================
// TYPES
// ============================================================================

interface AuthContext {
    userId: string;
    sessionId: string;
}

interface AccessTokenPayload extends JwtPayload {
    userId: string;
    sessionId: string;
}

// ============================================================================
// SHARED HELPERS
// ============================================================================

/**
 * Gets and validates the JWT secret.
 */
const getJwtSecret = (): string => {
    const secret = process.env.JWT_SECRET;

    if (!secret || secret.length < 32) {
        throw new AuthServiceError(
            "JWT_SECRET is missing or too weak",
            "CONFIG_ERROR",
            500
        );
    }

    return secret;
};

/**
 * Extracts the access token from:
 * - HTTP-only auth_token cookie.
 * - Authorization: Bearer <token>.
 */
const getAccessToken = (
    req: Parameters<RequestHandler>[0]
): string | undefined => {
    const cookieToken = req.cookies?.[ACCESS_COOKIE];

    if (typeof cookieToken === "string" && cookieToken) {
        return cookieToken;
    }

    const authorization = req.headers.authorization;

    if (typeof authorization === "string") {
        const match = authorization.match(/^Bearer\s+(.+)$/i);

        if (match) {
            return match[1].trim();
        }
    }

    return undefined;
};

/**
 * Validates the access token and extracts its user/session identity.
 *
 * This is a temporary standalone authentication helper until
 * the dedicated authentication middleware is implemented.
 */
const getAuthContext = (
    req: Parameters<RequestHandler>[0]
): AuthContext => {
    const token = getAccessToken(req);

    if (!token) {
        throw new AuthServiceError(
            "Authentication is required",
            "SESSION_INVALID",
            401
        );
    }

    let decoded: string | JwtPayload;

    try {
        decoded = jwt.verify(token, getJwtSecret(), {
            algorithms: ["HS256"],
        });
    } catch {
        throw new AuthServiceError(
            "Invalid or expired access token",
            "SESSION_INVALID",
            401
        );
    }

    if (
        typeof decoded === "string" ||
        typeof decoded.userId !== "string" ||
        typeof decoded.sessionId !== "string"
    ) {
        throw new AuthServiceError(
            "Invalid authentication payload",
            "SESSION_INVALID",
            401
        );
    }

    const payload = decoded as AccessTokenPayload;

    return {
        userId: payload.userId,
        sessionId: payload.sessionId,
    };
};

/**
 * Standard response for authentication service errors.
 */
const respondWithError = (
    res: Response,
    tag: string,
    error: unknown,
    fallback: string
): void => {
    console.error(`[${tag}]`, error);

    if (error instanceof AuthServiceError) {
        res.status(error.status).json({
            error: error.message,
            code: error.code,
        });

        return;
    }

    res.status(500).json({
        error: fallback,
    });
};

/**
 * Validates challenge ID route parameters.
 */
const getChallengeId = (
    req: Parameters<RequestHandler>[0]
): string | undefined => {
    const parsed = loginChallengeIdValidator.safeParse({
        challengeId: req.params.challengeId,
    });

    return parsed.success
        ? parsed.data.challengeId
        : undefined;
};

/**
 * Gets the device ID associated with an unauthenticated login attempt.
 *
 * The device ID is established by the login flow.
 */
const getRequestDeviceId = (
    req: Parameters<RequestHandler>[0]
): string | undefined => {
    const cookieDeviceId = req.cookies?.[DEVICE_COOKIE];

    if (
        typeof cookieDeviceId === "string" &&
        cookieDeviceId.trim()
    ) {
        return cookieDeviceId.trim();
    }

    const headerDeviceId = req.headers["x-device-id"];

    if (
        typeof headerDeviceId === "string" &&
        headerDeviceId.trim()
    ) {
        return headerDeviceId.trim();
    }

    return undefined;
};

/**
 * Gets the user ID associated with an unauthenticated login challenge.
 *
 * This value is only used to scope the challenge lookup.
 * It is not treated as proof of authentication.
 */
const getLoginChallengeUserId = (
    req: Parameters<RequestHandler>[0]
): string | undefined => {
    const userId = req.headers["x-login-user-id"];

    if (typeof userId === "string" && userId.trim()) {
        return userId.trim();
    }

    return undefined;
};

// ============================================================================
// GET LOGIN CHALLENGE
// ============================================================================

/**
 * GET /api/auth/login-challenges/:challengeId
 *
 * Retrieves a challenge belonging to the authenticated user.
 */
export const getLoginChallenge: RequestHandler = async (
    req,
    res
) => {
    try {
        const auth = getAuthContext(req);

        const challengeId = getChallengeId(req);

        if (!challengeId) {
            res.status(400).json({
                error: "Invalid login challenge ID",
            });

            return;
        }

        const challenge = await getLoginChallengeService(
            challengeId,
            auth.userId
        );

        if (!challenge) {
            res.status(404).json({
                error: "Login challenge not found",
            });

            return;
        }

        res.status(200).json({
            message: "Login challenge retrieved successfully",
            challenge,
        });
    } catch (error) {
        respondWithError(
            res,
            "GET LOGIN CHALLENGE ERROR",
            error,
            "Failed to retrieve login challenge"
        );
    }
};

// ============================================================================
// APPROVE LOGIN CHALLENGE
// ============================================================================

/**
 * POST /api/auth/login-challenges/:challengeId/approve
 *
 * The currently authenticated session must be the trusted device
 * that received the challenge notification.
 *
 * Approval does not create a session on the requesting device.
 */
export const approveLoginChallenge: RequestHandler = async (
    req,
    res
) => {
    try {
        const auth = getAuthContext(req);

        const parsed = loginChallengeDecisionValidator.safeParse({
            challengeId: req.params.challengeId,
        });

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const challenge = await approveLoginChallengeService({
            challengeId: parsed.data.challengeId,
            userId: auth.userId,
            approverSessionId: auth.sessionId,
        });

        res.status(200).json({
            message: "Login request approved successfully",
            challenge,
        });
    } catch (error) {
        respondWithError(
            res,
            "APPROVE LOGIN CHALLENGE ERROR",
            error,
            "Failed to approve login request"
        );
    }
};

// ============================================================================
// DENY LOGIN CHALLENGE
// ============================================================================

/**
 * POST /api/auth/login-challenges/:challengeId/deny
 *
 * Only the trusted session that received the notification
 * can deny the login request.
 */
export const denyLoginChallenge: RequestHandler = async (
    req,
    res
) => {
    try {
        const auth = getAuthContext(req);

        const parsed = loginChallengeDecisionValidator.safeParse({
            challengeId: req.params.challengeId,
        });

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const challenge = await denyLoginChallengeService({
            challengeId: parsed.data.challengeId,
            userId: auth.userId,
            approverSessionId: auth.sessionId,
        });

        res.status(200).json({
            message: "Login request denied successfully",
            challenge,
        });
    } catch (error) {
        respondWithError(
            res,
            "DENY LOGIN CHALLENGE ERROR",
            error,
            "Failed to deny login request"
        );
    }
};

// ============================================================================
// VERIFY LOGIN CHALLENGE OTP
// ============================================================================

/**
 * POST /api/auth/login-challenges/verify-otp
 *
 * Called by the new device before it receives an authenticated session.
 *
 * The user ID is used only to scope the challenge.
 * The device ID comes from the device cookie or x-device-id header.
 *
 * The service verifies that both match the stored challenge.
 *
 * This endpoint must be rate-limited.
 */
export const verifyLoginChallengeOtp: RequestHandler = async (
    req,
    res
) => {
    try {
        const parsed = verifyLoginChallengeOtpValidator.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const userId = getLoginChallengeUserId(req);
        const targetDeviceId = getRequestDeviceId(req);

        if (!userId || !targetDeviceId) {
            res.status(400).json({
                error: "Login challenge user ID and device identity are required",
            });

            return;
        }

        const challenge = await verifyLoginChallengeOtpService({
            challengeId: parsed.data.challengeId,
            userId,
            targetDeviceId,
            otpCode: parsed.data.otp,
        });

        res.status(200).json({
            success: true,
            requiresSessionCreation: true,
            message:
                "Login challenge verified successfully. Complete login to create your session.",
            challenge: {
                id: challenge.id,
                status: challenge.status,
                approvedAt: challenge.approvedAt,
                expiresAt: challenge.expiresAt,
            },
        });
    } catch (error) {
        respondWithError(
            res,
            "VERIFY LOGIN CHALLENGE OTP ERROR",
            error,
            "Failed to verify login challenge"
        );
    }
};

// ============================================================================
// REGISTER DEVICE PUSH TOKEN
// ============================================================================

/**
 * POST /api/auth/push-tokens
 *
 * Registers a push token for the currently authenticated device.
 *
 * User ID and session ID come from the access token.
 */
export const registerDevicePushToken: RequestHandler = async (
    req,
    res
) => {
    try {
        const auth = getAuthContext(req);

        const parsed = registerDevicePushTokenValidator.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const token = await registerDevicePushTokenService({
            userId: auth.userId,
            sessionId: auth.sessionId,
            deviceId: parsed.data.deviceId,
            platform: parsed.data.platform,
            expoPushToken: parsed.data.expoPushToken,
        });

        // Never expose the raw Expo push token in the response.
        res.status(201).json({
            message: "Device push token registered successfully",
            device: {
                id: token.id,
                deviceId: token.deviceId,
                platform: token.platform,
                isActive: token.isActive,
                lastSeenAt: token.lastSeenAt,
            },
        });
    } catch (error) {
        respondWithError(
            res,
            "REGISTER DEVICE PUSH TOKEN ERROR",
            error,
            "Failed to register device push token"
        );
    }
};

// ============================================================================
// LIST ACTIVE DEVICE PUSH TOKENS
// ============================================================================

/**
 * GET /api/auth/push-tokens
 *
 * Returns active push-token registrations belonging to the authenticated
 * user. Raw Expo tokens are never returned.
 *
 * Optional query parameters:
 * - deviceId
 * - sessionId
 */
export const listActiveDevicePushTokens: RequestHandler = async (
    req,
    res
) => {
    try {
        const auth = getAuthContext(req);

        const deviceId =
            typeof req.query.deviceId === "string"
                ? req.query.deviceId
                : undefined;

        const sessionId =
            typeof req.query.sessionId === "string"
                ? req.query.sessionId
                : undefined;

        const tokens = await listActiveDevicePushTokensService(
            auth.userId,
            {
                deviceId,
                sessionId,
            }
        );

        res.status(200).json({
            message: "Device push tokens retrieved successfully",
            devices: tokens.map((token) => ({
                id: token.id,
                deviceId: token.deviceId,
                platform: token.platform,
                isActive: token.isActive,
                lastSeenAt: token.lastSeenAt,
                createdAt: token.createdAt,
            })),
        });
    } catch (error) {
        respondWithError(
            res,
            "LIST DEVICE PUSH TOKENS ERROR",
            error,
            "Failed to retrieve device push tokens"
        );
    }
};

// ============================================================================
// DEACTIVATE DEVICE PUSH TOKEN
// ============================================================================

/**
 * PATCH /api/auth/push-tokens/deactivate
 *
 * Deactivates the push token associated with the supplied device ID.
 */
export const deactivateDevicePushToken: RequestHandler = async (
    req,
    res
) => {
    try {
        const auth = getAuthContext(req);

        const parsed = devicePushTokenIdValidator.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const deactivated = await deactivateDevicePushTokenService(
            auth.userId,
            parsed.data.deviceId
        );

        if (!deactivated) {
            res.status(404).json({
                error: "Active device push token not found",
            });

            return;
        }

        res.status(200).json({
            message: "Device push token deactivated successfully",
        });
    } catch (error) {
        respondWithError(
            res,
            "DEACTIVATE DEVICE PUSH TOKEN ERROR",
            error,
            "Failed to deactivate device push token"
        );
    }
};

// ============================================================================
// REMOVE DEVICE PUSH TOKEN
// ============================================================================

/**
 * DELETE /api/auth/push-tokens
 *
 * Permanently removes the push token associated with the supplied device ID.
 */
export const removeDevicePushToken: RequestHandler = async (
    req,
    res
) => {
    try {
        const auth = getAuthContext(req);

        const parsed = devicePushTokenIdValidator.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const removed = await removeDevicePushTokenService(
            auth.userId,
            parsed.data.deviceId
        );

        if (!removed) {
            res.status(404).json({
                error: "Device push token not found",
            });

            return;
        }

        res.status(200).json({
            message: "Device push token removed successfully",
        });
    } catch (error) {
        respondWithError(
            res,
            "REMOVE DEVICE PUSH TOKEN ERROR",
            error,
            "Failed to remove device push token"
        );
    }
};
