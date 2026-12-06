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

import {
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

const clearAuthCookies = (res: Response): void => {
    res.clearCookie(ACCESS_COOKIE, baseCookieOptions);

    res.clearCookie(REFRESH_COOKIE, {
        ...baseCookieOptions,
        path: "/api/auth",
    });
};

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

const getRequestMetadata = (req: Request) => ({
    ipAddress: req.ip ?? null,
    userAgent:
        typeof req.headers["user-agent"] === "string"
            ? req.headers["user-agent"]
            : null,
});

// ============================================================================
// SESSION CREATION
// ============================================================================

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
 * Registers a new user.
 *
 * The role is auto-detected:
 *   - If no owner exists yet, the first registrant becomes the owner.
 *   - Otherwise, the registrant becomes a member.
 *
 * The database enforces a single-owner invariant via a partial unique
 * index (the "single_owner" constraint). Attempts to create a second
 * owner throw OWNER_EXISTS from the service.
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
        // 1. DETERMINE ROLE
        // =====================================================

        // First registrant -> owner (system invariant).
        // Subsequent registrants -> member (default).
        // Admin promotion happens via updateAdminUserSchema.
        const ownerExists = await isOwnerRegisteredService();
        const role: "owner" | "member" = ownerExists
            ? "member"
            : "owner";

        // =====================================================
        // 2. PREVENT DUPLICATE EMAIL
        // =====================================================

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
        // 3. CREATE USER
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
                role,
                timezone: userInput.timezone,
                preferredCurrency: userInput.preferredCurrency,
            },
            {
                passwordHash: hashedPassword,
                emailVerified: false,
            }
        );

        // =====================================================
        // 4. REGISTER FIRST DEVICE
        // =====================================================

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

        res.cookie(DEVICE_COOKIE, deviceId, {
            ...baseCookieOptions,
            maxAge: DEVICE_COOKIE_MAX_AGE_MS,
        });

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
        // 5. SEND EMAIL VERIFICATION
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
        // 6. RETURN REGISTRATION RESULT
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

        // Only the EMAIL verification from registration is enforced here.
        // New-device OTP challenge has been removed.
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

        res.cookie(DEVICE_COOKIE, deviceId, {
            ...baseCookieOptions,
            maxAge: DEVICE_COOKIE_MAX_AGE_MS,
        });

        // =====================================================
        // 4. START A NORMAL AUTHENTICATED SESSION
        // =====================================================

        const { tokens } = await startAuthSession(
            req,
            res,
            user,
            "local",
            {
                ...resolvedDevice,
                deviceName: resolvedDevice.deviceName ?? undefined,
                isDefaultDevice: false,
            }
        );

        res.status(200).json({
            ...publicUser(user),
            ...tokens,
            requiresVerification: false,
            message: "Login successful",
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
// COMPLETE LOGIN AFTER OTP VERIFICATION (unused by current frontend)
// ============================================================================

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