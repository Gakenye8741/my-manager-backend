
import { z } from "zod";

// ============================================================================
// SHARED FIELD RULES
// ============================================================================

const challengeIdField = z
    .string({
        required_error: "Login challenge ID is required",
        invalid_type_error: "Login challenge ID must be a string",
    })
    .uuid("Invalid login challenge ID");

const deviceIdField = z
    .string({
        required_error: "Device ID is required",
        invalid_type_error: "Device ID must be a string",
    })
    .trim()
    .min(8, "Device ID is too short")
    .max(128, "Device ID cannot exceed 128 characters");

const deviceNameField = z
    .string({
        invalid_type_error: "Device name must be a string",
    })
    .trim()
    .min(1, "Device name cannot be empty")
    .max(128, "Device name cannot exceed 128 characters");

const sessionIdField = z
    .string({
        invalid_type_error: "Session ID must be a string",
    })
    .uuid("Invalid session ID");

// ============================================================================
// LOGIN CHALLENGE CREATION
// ============================================================================

/**
 * Used when a new device requests trusted-device verification.
 *
 * The user ID, trusted session ID, IP address, OTP hash and expiry
 * are server-controlled.
 */
export const createLoginChallengeValidator = z
    .object({
        targetDeviceId: deviceIdField,

        targetDeviceName: deviceNameField.optional(),

        targetApp: z
            .enum(["web", "mobile", "other_app"])
            .optional(),
    })
    .strict();

// ============================================================================
// LOGIN CHALLENGE ID
// ============================================================================

/**
 * Used by endpoints that operate on a specific challenge.
 */
export const loginChallengeIdValidator = z
    .object({
        challengeId: challengeIdField,
    })
    .strict();

// ============================================================================
// PUSH APPROVAL / DENIAL
// ============================================================================

/**
 * The approving or denying session must be identified from
 * authenticated server-side session context, not trusted from the body.
 */
export const loginChallengeDecisionValidator = z
    .object({
        challengeId: challengeIdField,
    })
    .strict();

// ============================================================================
// OTP VERIFICATION
// ============================================================================

/**
 * Six-digit OTP entered on the new device.
 */
export const verifyLoginChallengeOtpValidator = z
    .object({
        challengeId: challengeIdField,

        otp: z
            .string({
                required_error: "OTP code is required",
                invalid_type_error: "OTP code must be a string",
            })
            .trim()
            .length(6, "OTP code must be exactly 6 characters")
            .regex(
                /^\d{6}$/,
                "OTP code must contain digits only"
            ),
    })
    .strict();

// ============================================================================
// DEVICE PUSH TOKEN REGISTRATION
// ============================================================================

/**
 * Registers or updates an Expo push token for a device.
 *
 * userId and sessionId must come from authenticated server context.
 */
export const registerDevicePushTokenValidator = z
    .object({
        deviceId: deviceIdField,

        platform: z.enum(["ios", "android", "web"], {
            required_error: "Platform is required",
            invalid_type_error: "Invalid device platform",
        }),

        expoPushToken: z
            .string({
                required_error: "Expo push token is required",
                invalid_type_error: "Expo push token must be a string",
            })
            .trim()
            .min(10, "Invalid Expo push token")
            .max(512, "Expo push token is too long"),
    })
    .strict();

// ============================================================================
// PUSH TOKEN MANAGEMENT
// ============================================================================

/**
 * Used to deactivate or remove a registered push token.
 *
 * The service identifies a push-token record using userId + deviceId.
 */
export const devicePushTokenIdValidator = z
    .object({
        deviceId: deviceIdField,
    })
    .strict();

// ============================================================================
// EXPORTED TYPES
// ============================================================================

export type TCreateLoginChallenge = z.infer<
    typeof createLoginChallengeValidator
>;

export type TLoginChallengeId = z.infer<
    typeof loginChallengeIdValidator
>;

export type TLoginChallengeDecision = z.infer<
    typeof loginChallengeDecisionValidator
>;

export type TVerifyLoginChallengeOtp = z.infer<
    typeof verifyLoginChallengeOtpValidator
>;

export type TRegisterDevicePushToken = z.infer<
    typeof registerDevicePushTokenValidator
>;

export type TDevicePushTokenId = z.infer<
    typeof devicePushTokenIdValidator
>;
