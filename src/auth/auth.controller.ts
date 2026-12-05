import type { RequestHandler, Request, Response } from "express";
import {
    randomBytes,
    randomInt,
    randomUUID,
} from "node:crypto";

import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";

import { getAuth, clerkClient } from "@clerk/express";

import type {
    TSelectUser,
} from "../drizzle/schema";

import {
    getUserByEmailService,
    getUserById,
    registerUserService,
    savePasswordResetTokenService,
    getUserByResetTokenService,
    updatePasswordWithResetTokenService,
    AuthServiceError,
    isOwnerRegisteredService,
    getUserByClerkIdService,
    linkClerkIdentityService,
    getLocalIdentityByEmailService,
    recordFailedLoginService,
    isIdentityLocked,
    saveEmailVerificationCodeService,
    verifyEmailCodeService,
    updateLastLoginService,
} from "./auth.service";

import {
    createSessionService,
    issueRefreshTokenService,
    rotateRefreshTokenService,
    revokeRefreshTokenService,
    revokeSessionService,
    listActiveSessionsService,
} from "./sessions.service";

import {
    registerUserValidator,
    userLogInValidator,
    passwordResetRequestValidator,
    updatePasswordValidator,
    verifyOtpValidator,
    deviceInfoValidator,
    refreshTokenValidator,
} from "../validators/user.validator";

import type {
    TDeviceInfo,
} from "../validators/user.validator";

import {
    sendNotificationEmail,
} from "../middleware/googleMailer";

// CHANGED: added expireLoginChallengeService and consumeApprovedLoginChallengeService
import {
    createLoginChallengeService,
    expireLoginChallengeService,
    consumeApprovedLoginChallengeService,
} from "./login-challenge.service";

// ============================================================================
// CONSTANTS
// ============================================================================

const isProd = process.env.NODE_ENV === "production";

const ACCESS_COOKIE = "auth_token";
const REFRESH_COOKIE = "refresh_token";
const DEVICE_COOKIE = "device_id";

const ACCESS_TOKEN_TTL = "15m";
const ACCESS_TOKEN_MAX_AGE_MS = 15 * 60 * 1000;

const DEVICE_COOKIE_MAX_AGE_MS =
    365 * 24 * 60 * 60 * 1000;

const PASSWORD_RESET_TTL_MS =
    60 * 60 * 1000;

const BCRYPT_SALT_ROUNDS = 10;

/**
 * NEW: Set to true once Expo push delivery is implemented.
 * Until then, the OTP is ALWAYS emailed, even if a push token exists,
 * otherwise the user would receive nothing.
 */
const PUSH_DELIVERY_ENABLED = false;

const baseCookieOptions = {
    httpOnly: true,
    secure: isProd,
    sameSite: (isProd ? "strict" : "lax") as
        "strict" | "lax",
};

const generateConfirmationCode = (): string =>
    randomInt(100000, 1000000).toString();

const frontendBaseUrl = (): string =>
    (process.env.FRONTEND_URL || "http://localhost:5173")
        .replace(/\/+$/, "");

// ============================================================================
// SHARED HELPERS
// ============================================================================

/**
 * Escapes user-provided values before inserting them into HTML emails.
 */
const escapeHtml = (value: string): string =>
    value.replace(/[&<>"']/g, (character) => {
        const entities: Record<string, string> = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
        };

        return entities[character];
    });

/**
 * Only exposes safe user information to clients.
 */
const publicUser = (user: TSelectUser) => ({
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    timezone: user.timezone,
    preferredCurrency: user.preferredCurrency,
    defaultPomodoroMinutes: user.defaultPomodoroMinutes,
    defaultBreakMinutes: user.defaultBreakMinutes,
    dailyRuleOfThreeLimit: user.dailyRuleOfThreeLimit,
    lastLoginAt: user.lastLoginAt,
});

/**
 * Standard service/controller error handler.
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

    const message =
        error instanceof Error
            ? error.message
            : fallback;

    res.status(500).json({
        error: message || fallback,
    });
};

/**
 * Ensures JWT configuration exists before signing.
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
 * Creates a short-lived access token.
 */
const signAccessToken = (
    user: TSelectUser,
    sessionId: string
): string => {
    return jwt.sign(
        {
            userId: user.id,
            sessionId,
            email: user.email,
            role: user.role,
            fullName: user.fullName,
        },
        getJwtSecret(),
        {
            expiresIn: ACCESS_TOKEN_TTL,
        }
    );
};

/**
 * Sets authentication cookies.
 */
const setAuthCookies = (
    res: Response,
    accessToken: string,
    refreshToken: string,
    refreshExpiresAt: Date
): void => {
    res.cookie(ACCESS_COOKIE, accessToken, {
        ...baseCookieOptions,
        maxAge: ACCESS_TOKEN_MAX_AGE_MS,
    });

    res.cookie(REFRESH_COOKIE, refreshToken, {
        ...baseCookieOptions,
        path: "/api/auth",
        maxAge: Math.max(
            refreshExpiresAt.getTime() - Date.now(),
            0
        ),
    });
};

/**
 * Clears authentication cookies.
 */
const clearAuthCookies = (res: Response): void => {
    res.clearCookie(ACCESS_COOKIE, baseCookieOptions);

    res.clearCookie(REFRESH_COOKIE, {
        ...baseCookieOptions,
        path: "/api/auth",
    });
};

/**
 * Extracts only recognized device properties.
 *
 * This prevents login fields such as email and password from causing
 * deviceInfoValidator's strict validation to fail.
 */
const extractDeviceInfo = (
    body: unknown
): TDeviceInfo => {
    if (!body || typeof body !== "object") {
        return {};
    }

    const input = body as Record<string, unknown>;

    const deviceData = {
        ...(typeof input.deviceId === "string"
            ? { deviceId: input.deviceId }
            : {}),

        ...(typeof input.deviceName === "string"
            ? { deviceName: input.deviceName }
            : {}),

        ...(input.clientApp === "web" ||
        input.clientApp === "mobile"
            ? { clientApp: input.clientApp }
            : {}),

        ...(typeof input.isDefaultDevice === "boolean"
            ? { isDefaultDevice: input.isDefaultDevice }
            : {}),
    };

    const parsed = deviceInfoValidator.safeParse(deviceData);

    return parsed.success ? parsed.data : {};
};

/**
 * Normalizes request metadata.
 */
const getRequestMetadata = (req: Request) => ({
    ipAddress: req.ip ?? null,
    userAgent:
        typeof req.headers["user-agent"] === "string"
            ? req.headers["user-agent"]
            : null,
});

// ============================================================================
// NEW: LOGIN OTP EMAIL
// ============================================================================

/**
 * Emails the login OTP to the user's registered email address.
 * Returns true if the email was sent, false otherwise.
 */
const sendLoginOtpEmail = async (
    user: TSelectUser,
    otpCode: string,
    deviceName: string | null,
    ipAddress: string | null
): Promise<boolean> => {
    const safeName = escapeHtml(user.fullName);
    const safeDevice = escapeHtml(deviceName ?? "Unknown device");
    const safeIp = escapeHtml(ipAddress ?? "Unknown");

    const subject = "Your GNH Command Login Code";

    const message = `
Hello ${user.fullName},

A sign-in was attempted on a new device.

Device: ${deviceName ?? "Unknown device"}
IP address: ${ipAddress ?? "Unknown"}

Your login code is:

${otpCode}

This code is valid for 5 minutes.

If this was not you, do not share this code and change your password immediately.

GNH Command
© ${new Date().getFullYear()} Gakenye Ndiritu.
    `.trim();

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Your GNH Command Login Code</title>
</head>
<body style="margin:0;padding:30px 15px;background:#f4f5f7;font-family:Arial,sans-serif;color:#14171a;">
    <div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
        <div style="padding:30px 24px;text-align:center;background:#0B0B0B;">
            <h1 style="margin:0;font-size:28px;color:#fff;">GNH <span style="color:#C9A24D;">Command</span></h1>
            <p style="color:#d1d5db;font-size:13px;">Security &amp; Account Protection</p>
        </div>
        <div style="padding:32px 28px;">
            <p>Hello <strong>${safeName}</strong>,</p>
            <h2>New device sign-in</h2>
            <p style="color:#5b6472;line-height:1.7;">Use the code below to approve a sign-in from a new device.</p>
            <p style="color:#5b6472;font-size:13px;">Device: <strong>${safeDevice}</strong><br />IP address: <strong>${safeIp}</strong></p>
            <div style="margin:28px 0;padding:22px;text-align:center;background:#fafafa;border:1px dashed #C9A24D;border-radius:10px;">
                <p style="color:#6b7280;font-size:12px;text-transform:uppercase;">Your login code</p>
                <div style="font-size:34px;font-weight:700;letter-spacing:9px;">${otpCode}</div>
            </div>
            <p style="color:#5b6472;line-height:1.7;">This code expires in <strong>5 minutes</strong>.</p>
            <p style="color:#5b6472;line-height:1.7;">If this wasn't you, do not share this code and change your password immediately.</p>
            <hr style="border:0;border-top:1px solid #eceff1;margin:28px 0;" />
            <p style="color:#9ca3af;font-size:12px;text-align:center;">GNH Command · Gakenye Ndiritu<br />© ${new Date().getFullYear()} All rights reserved.</p>
        </div>
    </div>
</body>
</html>
    `;

    try {
        return await sendNotificationEmail(
            user.email,
            subject,
            user.fullName,
            message,
            html
        );
    } catch (error) {
        console.error("[LOGIN OTP EMAIL ERROR]", error);
        return false;
    }
};

// ============================================================================
// SESSION CREATION
// ============================================================================

/**
 * Shared by local login and Clerk authentication.
 *
 * Flow:
 * 1. Resolve device information.
 * 2. Create a session.
 * 3. Issue a refresh token.
 * 4. Sign an access token.
 * 5. Update login bookkeeping.
 * 6. Set cookies.
 *
 * If token issuance or subsequent setup fails, revoke the newly created
 * session instead of leaving an orphaned live session.
 */
const startAuthSession = async (
    req: Request,
    res: Response,
    user: TSelectUser,
    provider: "local" | "clerk",
    suppliedDevice?: TDeviceInfo
) => {
    const device = suppliedDevice ??
        extractDeviceInfo(req.body);

    const deviceId =
        device.deviceId ??
        req.cookies?.[DEVICE_COOKIE] ??
        randomUUID();

    res.cookie(DEVICE_COOKIE, deviceId, {
        ...baseCookieOptions,
        maxAge: DEVICE_COOKIE_MAX_AGE_MS,
    });

    const clientApp = device.clientApp ?? "web";

    const metadata = getRequestMetadata(req);

    const session = await createSessionService({
        userId: user.id,
        deviceId,
        deviceName: device.deviceName ?? null,
        clientApp,
        deviceInfo: metadata.userAgent,
        ipAddress: metadata.ipAddress,
        isDefaultDevice: device.isDefaultDevice ?? false,
    });

    try {
        const refresh = await issueRefreshTokenService({
            userId: user.id,
            sessionId: session.id,
            ipAddress: metadata.ipAddress,
            userAgent: metadata.userAgent,
        });

        const accessToken = signAccessToken(
            user,
            session.id
        );

        await updateLastLoginService(
            user.id,
            provider
        );

        setAuthCookies(
            res,
            accessToken,
            refresh.token,
            refresh.expiresAt
        );

        const tokens = clientApp === "mobile"
            ? {
                accessToken,
                refreshToken: refresh.token,
            }
            : {};

        return {
            tokens,
        };
    } catch (error) {
        try {
            await revokeSessionService(
                session.id,
                "session_initialization_failed"
            );
        } catch (revokeError) {
            console.error(
                "[SESSION CLEANUP ERROR]",
                revokeError
            );
        }

        throw error;
    }
};

// ============================================================================
// REGISTER
// ============================================================================

/**
 * Creates the initial owner account.
 *
 * Registration closes permanently once an owner exists.
 */

export const registerUser: RequestHandler = async (
    req,
    res
) => {
    try {
        const parsed = registerUserValidator.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const userInput = parsed.data;

        // =====================================================
        // 1. CHECK REGISTRATION ELIGIBILITY
        // =====================================================

        if (await isOwnerRegisteredService()) {
            res.status(403).json({
                error: "Registration is closed. This system already has an owner.",
            });

            return;
        }

        const existingUser = await getUserByEmailService(
            userInput.email
        );

        if (existingUser) {
            res.status(409).json({
                error: "User with this email already exists",
            });

            return;
        }

        // =====================================================
        // 2. CREATE USER
        // =====================================================

        const hashedPassword = await bcrypt.hash(
            userInput.password,
            BCRYPT_SALT_ROUNDS
        );

        const confirmationCode =
            generateConfirmationCode();

        const newUser = await registerUserService(
            {
                fullName: userInput.fullName,
                email: userInput.email,
                role: "owner",
                timezone: userInput.timezone,
                preferredCurrency: userInput.preferredCurrency,
            },
            {
                passwordHash: hashedPassword,
                emailVerified: false,
            }
        );

        // =====================================================
        // 3. REGISTER FIRST DEVICE AS DEFAULT DEVICE
        // =====================================================

        // Device information is extracted separately because
        // registerUserValidator is intentionally strict.

        const device = extractDeviceInfo(req.body);

        const deviceId =
            device.deviceId ??
            req.cookies?.[DEVICE_COOKIE] ??
            randomUUID();

        const deviceName =
            device.deviceName ?? "Default Device";

        const clientApp =
            device.clientApp ?? "web";

        const metadata = getRequestMetadata(req);

        // Preserve the device identity for subsequent login.
        res.cookie(DEVICE_COOKIE, deviceId, {
            ...baseCookieOptions,
            maxAge: DEVICE_COOKIE_MAX_AGE_MS,
        });

        // The first registered device is trusted automatically.
        // Do not trust isDefaultDevice from the client.
        const defaultSession = await createSessionService({
            userId: newUser.id,
            deviceId,
            deviceName,
            clientApp,
            deviceInfo: metadata.userAgent,
            ipAddress: metadata.ipAddress,
            isDefaultDevice: true,
        });

        // =====================================================
        // 4. SEND EMAIL VERIFICATION
        // =====================================================

        await saveEmailVerificationCodeService(
            newUser.email,
            confirmationCode
        );

        const safeName = escapeHtml(userInput.fullName);

        const subject =
            "Verify Your GNH Command Account";

        const message = `
Hello ${userInput.fullName},

Welcome to GNH Command — your personal life, finance, and engineering command center.

Your account has been created successfully.

Your verification code is:

${confirmationCode}

This code is valid for 15 minutes.

If you did not request this registration, you can safely ignore this email.

GNH Command
© ${new Date().getFullYear()} Gakenye Ndiritu.
        `.trim();

        const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Verify Your GNH Command Account</title>
</head>
<body style="margin:0;padding:30px 15px;background:#f4f5f7;font-family:Arial,sans-serif;color:#14171a;">
    <div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
        <div style="padding:30px 24px;text-align:center;background:#0B0B0B;">
            <h1 style="margin:0;font-size:28px;color:#fff;">GNH <span style="color:#C9A24D;">Command</span></h1>
            <p style="color:#d1d5db;font-size:13px;">Your Personal Life, Finance &amp; Engineering Command Center</p>
        </div>
        <div style="padding:32px 28px;">
            <p>Hello <strong>${safeName}</strong>,</p>
            <h2>Verify your email address</h2>
            <p style="color:#5b6472;line-height:1.7;">Your account has been created successfully. Use the code below to verify your email address.</p>
            <div style="margin:28px 0;padding:22px;text-align:center;background:#fafafa;border:1px dashed #C9A24D;border-radius:10px;">
                <p style="color:#6b7280;font-size:12px;text-transform:uppercase;">Your verification code</p>
                <div style="font-size:34px;font-weight:700;letter-spacing:9px;">${confirmationCode}</div>
            </div>
            <p style="color:#5b6472;line-height:1.7;">This code expires in <strong>15 minutes</strong>.</p>
            <p style="color:#5b6472;line-height:1.7;">If you did not request this registration, ignore this email.</p>
            <hr style="border:0;border-top:1px solid #eceff1;margin:28px 0;" />
            <p style="color:#9ca3af;font-size:12px;text-align:center;">GNH Command · Gakenye Ndiritu<br />© ${new Date().getFullYear()} All rights reserved.</p>
        </div>
    </div>
</body>
</html>
        `;

        try {
            const sent = await sendNotificationEmail(
                userInput.email,
                subject,
                userInput.fullName,
                message,
                html
            );

            if (!sent) {
                console.warn(
                    `[EMAIL WARNING] Registration email could not be sent to ${userInput.email}`
                );
            }
        } catch (mailError) {
            console.error(
                "[REGISTRATION EMAIL ERROR]",
                mailError
            );
        }

        // =====================================================
        // 5. RETURN REGISTRATION RESULT
        // =====================================================

        res.status(201).json({
            success: true,
            message: "Account registered successfully. Verify your email before signing in.",
            user: publicUser(newUser),
            defaultDevice: {
                id: defaultSession.id,
                deviceId: defaultSession.deviceId,
                deviceName: defaultSession.deviceName,
                clientApp: defaultSession.clientApp,
                isDefaultDevice: defaultSession.isDefaultDevice,
            },
            requiresEmailVerification: true,
        });
    } catch (error) {
        respondWithError(
            res,
            "REGISTER ERROR",
            error,
            "Failed to register user"
        );
    }
};


// ============================================================================
// LOGIN
// ============================================================================


export const loginUser: RequestHandler = async (
    req,
    res
) => {
    try {
        const parsed = userLogInValidator.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const {
            email,
            password,
            deviceId: suppliedDeviceId,
            deviceName,
            clientApp,
        } = parsed.data;

        // =====================================================
        // 1. FIND AND VALIDATE USER
        // =====================================================

        const found = await getLocalIdentityByEmailService(
            email
        );

        if (!found) {
            res.status(401).json({
                error: "Invalid email or password",
            });

            return;
        }

        const {
            user,
            identity,
        } = found;

        if (!user.isActive) {
            res.status(403).json({
                error: "This account has been deactivated.",
            });

            return;
        }

        if (!identity.emailVerifiedAt) {
            res.status(403).json({
                error: "Please verify your email.",
            });

            return;
        }

        if (isIdentityLocked(identity)) {
            res.status(429).json({
                error: "Too many failed attempts. Account temporarily locked.",
                lockedUntil: identity.lockedUntil,
            });

            return;
        }

        if (!identity.passwordHash) {
            res.status(401).json({
                error: "Invalid email or password",
            });

            return;
        }

        // =====================================================
        // 2. VERIFY PASSWORD
        // =====================================================

        const passwordMatches = await bcrypt.compare(
            password,
            identity.passwordHash
        );

        if (!passwordMatches) {
            const failure = await recordFailedLoginService(
                email
            );

            if (
                failure?.lockedUntil &&
                failure.lockedUntil > new Date()
            ) {
                res.status(429).json({
                    error: "Too many failed attempts. Account temporarily locked.",
                    lockedUntil: failure.lockedUntil,
                });

                return;
            }

            res.status(401).json({
                error: "Invalid email or password",
            });

            return;
        }

        // =====================================================
        // 3. RESOLVE DEVICE INFORMATION
        // =====================================================

        const deviceId =
            suppliedDeviceId ??
            req.cookies?.[DEVICE_COOKIE] ??
            randomUUID();

        const resolvedDevice = {
            deviceId,
            deviceName: deviceName ?? null,
            clientApp: clientApp ?? "web",
        };

        // Keep the device identifier stable between requests.
        res.cookie(DEVICE_COOKIE, deviceId, {
            ...baseCookieOptions,
            maxAge: DEVICE_COOKIE_MAX_AGE_MS,
        });

        const metadata = getRequestMetadata(req);

        // =====================================================
        // 4. IDENTIFY THE TRUSTED DEFAULT DEVICE
        // =====================================================

        // Never trust isDefaultDevice supplied by the client.
        // Read the actual registered sessions from the database.

        const activeSessions =
            await listActiveSessionsService(user.id);

        const trustedDefaultSession =
            activeSessions.find(
                (session) => session.isDefaultDevice
            );

        // =====================================================
        // 5. TRUSTED DEVICE -> NORMAL LOGIN
        // =====================================================

        if (
            trustedDefaultSession &&
            trustedDefaultSession.deviceId === deviceId
        ) {
            const { tokens } = await startAuthSession(
                req,
                res,
                user,
                "local",
                {
                    ...resolvedDevice,
                    deviceName: resolvedDevice.deviceName ?? undefined,
                    isDefaultDevice: true,
                }
            );

            res.status(200).json({
                ...publicUser(user),
                ...tokens,
                requiresVerification: false,
                message: "Login successful",
            });

            return;
        }

        // =====================================================
        // 6. NEW DEVICE (OR NO DEFAULT DEVICE) -> CREATE CHALLENGE
        // =====================================================

        const created = await createLoginChallengeService({
            userId: user.id,
            targetDeviceId: deviceId,
            targetDeviceName: deviceName ?? null,
            targetApp: clientApp ?? "web",
            ipAddress: metadata.ipAddress,
        });

        // =====================================================
        // 7. DELIVER THE OTP
        // =====================================================

        const pushWillBeUsed =
            PUSH_DELIVERY_ENABLED &&
            created.notifiedSession !== null &&
            created.pushTokens.length > 0;

        let deliveryMethod: "push" | "email" = "email";

        if (pushWillBeUsed) {
            deliveryMethod = "push";
            // TODO: send Expo push to created.pushTokens, then call
            // markLoginChallengeNotifiedService(created.challenge.id, user.id)
        } else {
            const sent = await sendLoginOtpEmail(
                user,
                created.otpCode,
                deviceName ?? null,
                metadata.ipAddress
            );

            if (!sent) {
                // Don't leave a live challenge the user can never complete.
                await expireLoginChallengeService(
                    created.challenge.id,
                    user.id
                );

                res.status(503).json({
                    error: "We could not send your login code. Please try again.",
                });

                return;
            }
        }

        // Never include created.otpCode in the response.
        res.status(202).json({
            success: true,
            requiresVerification: true,
            deliveryMethod,
            message:
                deliveryMethod === "email"
                    ? "A login code has been sent to your registered email."
                    : "Login approval is required from your trusted device.",
            userId: user.id,   // needed by the client for verify-otp
            deviceId,          // needed by the client for verify-otp
            challenge: {
                id: created.challenge.id,
                status: created.challenge.status,
                expiresAt: created.challenge.expiresAt,
                targetDeviceName: created.challenge.targetDeviceName,
                targetApp: created.challenge.targetApp,
            },
        });

        return;
    } catch (error) {
        respondWithError(
            res,
            "LOGIN ERROR",
            error,
            "Failed to login user"
        );
    }
};

// ============================================================================
// NEW: COMPLETE LOGIN AFTER OTP VERIFICATION
// ============================================================================

/**
 * POST /api/auth/login-challenges/:challengeId/complete
 *
 * Called by the new device AFTER verify-otp succeeds.
 * Consumes the approved challenge and creates the session + tokens.
 *
 * Required headers:
 * - x-login-user-id
 * - x-device-id (or the device_id cookie)
 */
export const completeLoginChallenge: RequestHandler = async (
    req,
    res
) => {
    try {
        const challengeId = req.params.challengeId;
        const userId = req.headers["x-login-user-id"];
        const deviceId =
            req.cookies?.[DEVICE_COOKIE] ??
            req.headers["x-device-id"];

        if (
            typeof challengeId !== "string" ||
            typeof userId !== "string" ||
            typeof deviceId !== "string"
        ) {
            res.status(400).json({
                error: "Challenge, user and device are required",
            });

            return;
        }

        const challenge = await consumeApprovedLoginChallengeService({
            challengeId,
            userId: userId.trim(),
            targetDeviceId: deviceId,
        });

        const user = await getUserById(userId.trim());

        if (!user || !user.isActive) {
            res.status(403).json({
                error: "This account has been deactivated.",
            });

            return;
        }

        const { tokens } = await startAuthSession(
            req,
            res,
            user,
            "local",
            {
                deviceId: deviceId.trim(),
                deviceName: challenge.targetDeviceName ?? undefined,
                clientApp:
                    challenge.targetApp === "mobile"
                        ? "mobile"
                        : "web",
                isDefaultDevice: false,
            }
        );

        res.status(200).json({
            ...publicUser(user),
            ...tokens,
            message: "Login successful",
        });
    } catch (error) {
        respondWithError(
            res,
            "COMPLETE LOGIN ERROR",
            error,
            "Failed to complete login"
        );
    }
};

// ============================================================================
// CLERK SYNC
// ============================================================================

/**
 * Synchronizes an authenticated Clerk identity with GNH Command.
 *
 * Clerk verifies the external identity.
 * GNH creates and manages its own local sessions and refresh tokens.
 */
export const clerkSync: RequestHandler = async (
    req,
    res
) => {
    try {
        const { userId: clerkId } = getAuth(req);

        if (!clerkId) {
            res.status(401).json({
                error: "Not signed in with Clerk",
            });

            return;
        }

        const clerkUser = await clerkClient.users.getUser(
            clerkId
        );

        const primaryEmail =
            clerkUser.emailAddresses.find(
                (email) =>
                    email.id === clerkUser.primaryEmailAddressId
            ) ??
            clerkUser.emailAddresses[0];

        const email = primaryEmail?.emailAddress
            ?.trim()
            .toLowerCase();

        if (!email) {
            res.status(400).json({
                error: "No email address found on this account",
            });

            return;
        }

        const emailIsVerified =
            primaryEmail?.verification?.status === "verified";

        let dbUser = await getUserByClerkIdService(
            clerkId
        );

        if (!dbUser) {
            const existingByEmail =
                await getUserByEmailService(email);

            if (existingByEmail) {
                if (!emailIsVerified) {
                    res.status(403).json({
                        error: "Your email must be verified before it can be linked.",
                    });

                    return;
                }

                await linkClerkIdentityService(
                    existingByEmail.id,
                    clerkId,
                    email
                );

                dbUser = existingByEmail;
            } else {
                if (await isOwnerRegisteredService()) {
                    res.status(403).json({
                        error: "Registration is closed. This system already has an owner.",
                    });

                    return;
                }

                if (!emailIsVerified) {
                    res.status(403).json({
                        error: "Your email must be verified before creating the account.",
                    });

                    return;
                }

                const fullName =
                    [
                        clerkUser.firstName,
                        clerkUser.lastName,
                    ]
                        .filter(Boolean)
                        .join(" ")
                        .trim() ||
                    email.split("@")[0];

                dbUser = await registerUserService(
                    {
                        fullName,
                        email,
                        role: "owner",
                    },
                    {
                        clerkUserId: clerkId,
                        emailVerified: true,
                    }
                );
            }
        }

        if (!dbUser) {
            res.status(500).json({
                error: "Failed to create or find your account",
            });

            return;
        }

        if (!dbUser.isActive) {
            res.status(403).json({
                error: "This account has been deactivated.",
            });

            return;
        }

        const device = extractDeviceInfo(req.body);

        const { tokens } = await startAuthSession(
            req,
            res,
            dbUser,
            "clerk",
            device
        );

        res.status(200).json({
            ...publicUser(dbUser),
            ...tokens,
            message: "Login successful",
        });
    } catch (error) {
        respondWithError(
            res,
            "CLERK SYNC ERROR",
            error,
            "Failed to sync Clerk user"
        );
    }
};

// ============================================================================
// REFRESH SESSION
// ============================================================================

/**
 * Exchanges a refresh token for a new access token and refresh token.
 *
 * Web: refresh token comes from the HTTP-only cookie.
 * Mobile: refresh token comes from the request body.
 *
 * Refresh token rotation and reuse detection are handled by session.service.
 */
export const refreshSession: RequestHandler = async (
    req,
    res
) => {
    try {
        const cookieToken = req.cookies?.[REFRESH_COOKIE];

        let bodyToken: string | undefined;

        if (!cookieToken) {
            const parsed = refreshTokenValidator.safeParse(
                req.body ?? {}
            );

            if (!parsed.success) {
                res.status(400).json({
                    error: "Invalid refresh token input",
                    details: parsed.error.issues,
                });

                return;
            }

            bodyToken = parsed.data.refreshToken;
        }

        const token = cookieToken ?? bodyToken;

        if (!token) {
            clearAuthCookies(res);

            res.status(401).json({
                error: "Refresh token is required",
            });

            return;
        }

        let rotated;

        try {
            rotated = await rotateRefreshTokenService(
                token,
                getRequestMetadata(req)
            );
        } catch (error) {
            clearAuthCookies(res);
            throw error;
        }

        const user = await getUserById(
            rotated.userId
        );

        if (!user || !user.isActive) {
            try {
                await revokeRefreshTokenService(
                    rotated.token,
                    "account_inactive"
                );
            } catch (revokeError) {
                console.error(
                    "[INACTIVE ACCOUNT REVOCATION ERROR]",
                    revokeError
                );
            }

            clearAuthCookies(res);

            res.status(403).json({
                error: "This account has been deactivated.",
            });

            return;
        }

        const accessToken = signAccessToken(
            user,
            rotated.sessionId
        );

        setAuthCookies(
            res,
            accessToken,
            rotated.token,
            rotated.expiresAt
        );

        const isMobile = !cookieToken;

        res.status(200).json({
            ...publicUser(user),

            ...(isMobile
                ? {
                    accessToken,
                    refreshToken: rotated.token,
                }
                : {}),

            message: "Session refreshed",
        });
    } catch (error) {
        respondWithError(
            res,
            "REFRESH ERROR",
            error,
            "Failed to refresh session"
        );
    }
};

// ============================================================================
// LOGOUT
// ============================================================================

/**
 * Revokes the current device session.
 *
 * Safe to call when the client has already lost its refresh token.
 */
export const logoutUser: RequestHandler = async (
    req,
    res
) => {
    try {
        const cookieToken = req.cookies?.[REFRESH_COOKIE];

        let bodyToken: string | undefined;

        if (!cookieToken) {
            const parsed = refreshTokenValidator.safeParse(
                req.body ?? {}
            );

            if (parsed.success) {
                bodyToken = parsed.data.refreshToken;
            }
        }

        const token = cookieToken ?? bodyToken;

        if (token) {
            await revokeRefreshTokenService(
                token,
                "logout"
            );
        }

        clearAuthCookies(res);

        res.status(200).json({
            message: "Logged out successfully",
        });
    } catch (error) {
        respondWithError(
            res,
            "LOGOUT ERROR",
            error,
            "Failed to log out"
        );
    }
};

// ============================================================================
// PASSWORD RESET REQUEST
// ============================================================================

/**
 * Requests a password-reset email.
 *
 * The response is intentionally generic to prevent email enumeration.
 */
export const passwordReset: RequestHandler = async (
    req,
    res
) => {
    try {
        const parsed = passwordResetRequestValidator.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const { email } = parsed.data;

        const genericMessage =
            "If an account with that email exists, a password reset link has been sent.";

        const user = await getUserByEmailService(email);

        if (!user || !user.isActive) {
            res.status(200).json({
                message: genericMessage,
            });

            return;
        }

        const resetToken = randomBytes(32).toString(
            "base64url"
        );

        const expiresAt = new Date(
            Date.now() + PASSWORD_RESET_TTL_MS
        );

        await savePasswordResetTokenService(
            email,
            resetToken,
            expiresAt
        );

        const resetLink =
            `${frontendBaseUrl()}/reset-password/${encodeURIComponent(resetToken)}`;

        const safeName = escapeHtml(user.fullName);

        const subject =
            "Reset Your GNH Command Password";

        const message = `
Hello ${user.fullName},

We received a request to reset the password for your GNH Command account.

Use this secure link to choose a new password:

${resetLink}

This link expires in one hour and can only be used once.

If you did not request a password reset, you can safely ignore this email.

GNH Command
© ${new Date().getFullYear()} Gakenye Ndiritu.
        `.trim();

        const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Reset Your GNH Command Password</title>
</head>
<body style="margin:0;padding:30px 15px;background:#f4f5f7;font-family:Arial,sans-serif;color:#14171a;">
    <div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
        <div style="padding:30px 24px;text-align:center;background:#0B0B0B;">
            <h1 style="margin:0;font-size:28px;color:#fff;">GNH <span style="color:#C9A24D;">Command</span></h1>
            <p style="color:#d1d5db;font-size:13px;">Security &amp; Account Recovery</p>
        </div>
        <div style="padding:32px 28px;">
            <p>Hello <strong>${safeName}</strong>,</p>
            <h2>Reset your password</h2>
            <p style="color:#5b6472;line-height:1.7;">We received a request to reset your GNH Command password.</p>
            <div style="margin:30px 0;text-align:center;">
                <a href="${resetLink}" style="display:inline-block;padding:14px 28px;background:#0B0B0B;border:1px solid #C9A24D;border-radius:8px;color:#C9A24D;text-decoration:none;font-weight:700;">Reset Password</a>
            </div>
            <p style="color:#5b6472;line-height:1.7;">This link expires in <strong>one hour</strong> and can only be used once.</p>
            <p style="color:#5b6472;line-height:1.7;">If the button does not work, copy this link into your browser:</p>
            <p style="word-break:break-all;color:#8a6d1f;font-size:13px;">${resetLink}</p>
            <p style="color:#5b6472;line-height:1.7;">If you did not request a password reset, you can safely ignore this email.</p>
            <hr style="border:0;border-top:1px solid #eceff1;margin:28px 0;" />
            <p style="color:#9ca3af;font-size:12px;text-align:center;">GNH Command · Gakenye Ndiritu<br />© ${new Date().getFullYear()} All rights reserved.</p>
        </div>
    </div>
</body>
</html>
        `;

        try {
            const sent = await sendNotificationEmail(
                email,
                subject,
                user.fullName,
                message,
                html
            );

            if (!sent) {
                console.warn(
                    `[PASSWORD RESET EMAIL WARNING] Email delivery failed for ${email}`
                );
            }
        } catch (mailError) {
            console.error(
                "[PASSWORD RESET EMAIL ERROR]",
                mailError
            );
        }

        // The response is the same whether the account exists or not,
        // and whether the email provider succeeds or fails.
        res.status(200).json({
            message: genericMessage,
        });
    } catch (error) {
        respondWithError(
            res,
            "PASSWORD RESET ERROR",
            error,
            "Failed to process password reset request"
        );
    }
};

// ============================================================================
// UPDATE PASSWORD
// ============================================================================

/**
 * Completes password reset.
 *
 * The reset token is checked and consumed atomically by the auth service.
 */
export const updatePassword: RequestHandler = async (
    req,
    res
) => {
    try {
        const token = req.params.token;

        if (!token || typeof token !== "string") {
            res.status(400).json({
                error: "Password reset token is required",
            });

            return;
        }

        const parsed = updatePasswordValidator.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const { newPassword } = parsed.data;

        const hashedPassword = await bcrypt.hash(
            newPassword,
            BCRYPT_SALT_ROUNDS
        );

        await updatePasswordWithResetTokenService(
            token,
            hashedPassword
        );

        clearAuthCookies(res);

        res.status(200).json({
            message: "Password has been reset successfully",
        });
    } catch (error) {
        respondWithError(
            res,
            "UPDATE PASSWORD ERROR",
            error,
            "Invalid or expired password reset token"
        );
    }
};

// ============================================================================
// EMAIL VERIFICATION
// ============================================================================

/**
 * Verifies the six-digit email confirmation code.
 *
 * Verification is handled transactionally by auth.service.
 * Confirmation email delivery is best-effort.
 */
export const emailVerfication: RequestHandler = async (
    req,
    res
) => {
    try {
        const parsed = verifyOtpValidator.safeParse(
            req.body
        );

        if (!parsed.success) {
            res.status(400).json({
                error: "Invalid input",
                details: parsed.error.issues,
            });

            return;
        }

        const {
            email,
            otp,
        } = parsed.data;

        await verifyEmailCodeService(
            email,
            otp
        );

        const verifiedUser = await getUserByEmailService(
            email
        );

        const firstName =
            verifiedUser?.fullName
                ?.trim()
                .split(/\s+/)[0] ||
            "there";

        const safeFirstName = escapeHtml(firstName);

        const subject =
            "Your GNH Command Email Is Verified";

        const message = `
Hello ${firstName},

Your email address has been successfully verified.

Your GNH Command account is now ready for sign-in.

Welcome to GNH Command — your personal life, finance, and engineering command center.

GNH Command
© ${new Date().getFullYear()} Gakenye Ndiritu.
        `.trim();

        const html = `
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Your GNH Command Email Is Verified</title>
</head>
<body style="margin:0;padding:30px 15px;background:#f4f5f7;font-family:Arial,sans-serif;color:#14171a;">
    <div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;">
        <div style="padding:32px 24px;text-align:center;background:#0B0B0B;">
            <h1 style="margin:0;font-size:28px;color:#fff;">GNH <span style="color:#C9A24D;">Command</span></h1>
            <p style="color:#d1d5db;font-size:13px;">Your Personal Life, Finance &amp; Engineering Command Center</p>
        </div>
        <div style="padding:34px 28px;">
            <div style="width:58px;height:58px;margin:0 auto 22px;border-radius:50%;background:#f5f0e3;text-align:center;line-height:58px;color:#9a762b;font-size:30px;font-weight:700;">&#10003;</div>
            <p>Hello <strong>${safeFirstName}</strong>,</p>
            <h2 style="text-align:center;color:#111827;">Your email is verified!</h2>
            <p style="color:#5b6472;line-height:1.8;">Your email address has been successfully verified, and your GNH Command account is now ready for sign-in.</p>
            <div style="margin:25px 0;padding:20px;background:#fafafa;border:1px solid #eee7d6;border-radius:10px;">
                <p style="margin:0 0 8px;color:#9a762b;font-size:12px;font-weight:700;text-transform:uppercase;">You're all set</p>
                <p style="margin:0;color:#374151;line-height:1.7;">You can now sign in and continue setting up your personal command center.</p>
            </div>
            <p style="color:#5b6472;line-height:1.8;">Thank you for making GNH Command part of your journey.</p>
            <hr style="border:0;border-top:1px solid #eceff1;margin:28px 0;" />
            <p style="color:#9ca3af;font-size:12px;text-align:center;">GNH Command · Gakenye Ndiritu<br />© ${new Date().getFullYear()} All rights reserved.</p>
        </div>
    </div>
</body>
</html>
        `;

        try {
            const sent = await sendNotificationEmail(
                email,
                subject,
                firstName,
                message,
                html
            );

            if (!sent) {
                console.warn(
                    `[EMAIL WARNING] Verification succeeded, but confirmation email could not be sent to ${email}`
                );
            }
        } catch (mailError) {
            console.error(
                "[VERIFICATION EMAIL ERROR]",
                mailError
            );
        }

        res.status(200).json({
            message: "Email verified successfully",
        });
    } catch (error) {
        respondWithError(
            res,
            "EMAIL VERIFICATION ERROR",
            error,
            "Email verification failed"
        );
    }
};