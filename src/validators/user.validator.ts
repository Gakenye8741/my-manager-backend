import { z } from "zod";

// ============================================================================
// SHARED FIELD RULES
// ============================================================================

const emailField = z
    .string({
        required_error: "Email is required",
        invalid_type_error: "Email must be a string",
    })
    .trim()
    .email("Invalid email format")
    .max(254, "Email address is too long")
    .toLowerCase();

/**
 * Must be a valid IANA timezone.
 *
 * Example: Africa/Nairobi
 */
const timezoneField = z
    .string({
        invalid_type_error: "Timezone must be a string",
    })
    .trim()
    .min(1, "Timezone is required")
    .max(64, "Timezone is too long")
    .refine((value) => {
        try {
            new Intl.DateTimeFormat("en-US", {
                timeZone: value,
            });

            return true;
        } catch {
            return false;
        }
    }, "Invalid timezone (use an IANA name such as Africa/Nairobi)");

/**
 * ISO 4217-style three-letter currency code.
 *
 * Examples: KES, USD, EUR
 */
const currencyField = z
    .string({
        invalid_type_error: "Currency must be a string",
    })
    .trim()
    .length(3, "Currency must be a 3-letter code (e.g. KES)")
    .regex(/^[a-zA-Z]{3}$/, "Currency must contain letters only")
    .toUpperCase();

/**
 * Password rules shared by registration and password updates.
 *
 * Minimum length is strengthened to 8 characters.
 */
const passwordField = z
    .string({
        required_error: "Password is required",
        invalid_type_error: "Password must be a string",
    })
    .min(8, "Password must be at least 8 characters long")
    .max(100, "Password cannot exceed 100 characters")
    .refine(
        (value) => !/\s/.test(value),
        "Password cannot contain whitespace"
    );

/**
 * Full-name validation.
 */
const fullNameField = z
    .string({
        required_error: "Full name is required",
        invalid_type_error: "Full name must be a string",
    })
    .trim()
    .min(2, "Full name must be at least 2 characters long")
    .max(100, "Full name cannot exceed 100 characters");

// ============================================================================
// REGISTRATION
// ============================================================================

export const registerUserValidator = z
    .object({
        fullName: fullNameField,

        email: emailField,

        password: passwordField,

        // Optional explicit member role.
        //
        // The server auto-detects the role of every registrant:
        //   - First registrant  -> "owner" (enforced by the DB)
        //   - Subsequent ones   -> "member" (default)
        //
        // Only "member" is accepted here to prevent privilege escalation
        // through the public register endpoint. Admin promotion is handled
        // by the admin update flow (updateAdminUserSchema).
        role: z.enum(["member"]).optional(),

        // Database defaults: Africa/Nairobi and KES.
        timezone: timezoneField.optional(),

        preferredCurrency: currencyField.optional(),
    })
    .strict();

// ============================================================================
// DEVICE INFORMATION
// ============================================================================

/**
 * Optional device information sent by web/mobile clients.
 *
 * If deviceId is omitted, the server can use its stable device cookie.
 */
export const deviceInfoValidator = z
    .object({
        deviceId: z
            .string()
            .trim()
            .min(8, "Device ID is too short")
            .max(128, "Device ID is too long")
            .optional(),

        deviceName: z
            .string()
            .trim()
            .max(100, "Device name cannot exceed 100 characters")
            .optional(),

        clientApp: z
            .enum(["web", "mobile"])
            .optional(),

        isDefaultDevice: z
            .boolean()
            .optional(),
    })
    .strict();

// ============================================================================
// LOGIN
// ============================================================================

export const userLogInValidator = z
    .object({
        email: emailField,

        password: z
            .string({
                required_error: "Password is required",
                invalid_type_error: "Password must be a string",
            })
            .min(1, "Password is required")
            .max(100, "Password is too long"),
    })
    .merge(deviceInfoValidator)
    .strict();

// ============================================================================
// PASSWORD RESET
// ============================================================================

export const passwordResetRequestValidator = z
    .object({
        email: emailField,
    })
    .strict();

export const updatePasswordValidator = z
    .object({
        newPassword: passwordField,
    })
    .strict();

// ============================================================================
// EMAIL VERIFICATION
// ============================================================================

export const verifyOtpValidator = z
    .object({
        email: emailField,

        otp: z
            .string({
                required_error: "OTP code is required",
                invalid_type_error: "OTP code must be a string",
            })
            .trim()
            .length(6, "Confirmation code must be exactly 6 characters")
            .regex(
                /^\d{6}$/,
                "Confirmation code must contain digits only"
            ),
    })
    .strict();

// ============================================================================
// REFRESH TOKEN
// ============================================================================

/**
 * Refresh tokens can come from:
 *
 * - HTTP-only refresh cookie (web).
 * - Request body (mobile).
 *
 * The controller must ensure that at least one source contains a token.
 */
export const refreshTokenValidator = z
    .object({
        refreshToken: z
            .string()
            .trim()
            .min(20, "Invalid refresh token")
            .max(512, "Refresh token is too long")
            .optional(),
    })
    .strict();

// ============================================================================
// USER CONTROLLER SCHEMAS
// ============================================================================

/**
 * Used by createUser.
 *
 * Kept as a separate export for compatibility with existing imports.
 */
export const insertUserSchema = registerUserValidator;

// ============================================================================
// SELF-SERVICE PROFILE UPDATE
// ============================================================================

/**
 * Users can update their own profile and preferences.
 *
 * Explicitly excluded:
 * - email
 * - password
 * - role
 * - isActive
 * - emailVerified
 * - maxConcurrentSessions
 */
export const updateProfileSchema = z
    .object({
        fullName: fullNameField.optional(),

        timezone: timezoneField.optional(),

        preferredCurrency: currencyField.optional(),

        defaultPomodoroMinutes: z
            .number({
                invalid_type_error: "Focus duration must be a number",
            })
            .int("Must be a whole number")
            .min(5, "Focus session must be at least 5 minutes")
            .max(180, "Focus session cannot exceed 180 minutes")
            .optional(),

        defaultBreakMinutes: z
            .number({
                invalid_type_error: "Break duration must be a number",
            })
            .int("Must be a whole number")
            .min(1, "Break must be at least 1 minute")
            .max(60, "Break cannot exceed 60 minutes")
            .optional(),

        // Rule of Three: between 1 and 3 daily priorities.
        dailyRuleOfThreeLimit: z
            .number({
                invalid_type_error: "Rule of Three limit must be a number",
            })
            .int("Must be a whole number")
            .min(1, "Rule of Three limit must be between 1 and 3")
            .max(3, "Rule of Three limit must be between 1 and 3")
            .optional(),
    })
    .strict()
    .refine(
        (data) => Object.keys(data).length > 0,
        "Provide at least one profile field to update"
    );

// ============================================================================
// ADMIN USER UPDATE
// ============================================================================

/**
 * Admins can update permitted account fields.
 *
 * The owner role cannot be assigned through this schema.
 *
 * Account status, email verification and password changes should also
 * trigger their appropriate service-level workflows.
 */
export const updateAdminUserSchema = z
    .object({
        fullName: fullNameField.optional(),

        email: emailField.optional(),

        password: passwordField.optional(),

        role: z
            .enum(["member", "admin"])
            .optional(),

        isActive: z
            .boolean()
            .optional(),

        emailVerified: z
            .boolean()
            .optional(),

        maxConcurrentSessions: z
            .number({
                invalid_type_error: "Maximum sessions must be a number",
            })
            .int("Must be a whole number")
            .min(1, "At least 1 session is required")
            .max(10, "Cannot exceed 10 sessions")
            .optional(),

        timezone: timezoneField.optional(),

        preferredCurrency: currencyField.optional(),

        defaultPomodoroMinutes: z
            .number()
            .int()
            .min(5)
            .max(180)
            .optional(),

        defaultBreakMinutes: z
            .number()
            .int()
            .min(1)
            .max(60)
            .optional(),

        dailyRuleOfThreeLimit: z
            .number()
            .int()
            .min(1)
            .max(3)
            .optional(),
    })
    .strict()
    .refine(
        (data) => Object.keys(data).length > 0,
        "Provide at least one user field to update"
    );

// ============================================================================
// EXPORTED TYPES
// ============================================================================

export type TRegisterUser = z.infer<
    typeof registerUserValidator
>;

export type TDeviceInfo = z.infer<
    typeof deviceInfoValidator
>;

export type TUserLogIn = z.infer<
    typeof userLogInValidator
>;

export type TPasswordResetRequest = z.infer<
    typeof passwordResetRequestValidator
>;

export type TUpdatePassword = z.infer<
    typeof updatePasswordValidator
>;

export type TVerifyOtp = z.infer<
    typeof verifyOtpValidator
>;

export type TRefreshToken = z.infer<
    typeof refreshTokenValidator
>;

export type TInsertUserInput = z.infer<
    typeof insertUserSchema
>;

export type TUpdateProfile = z.infer<
    typeof updateProfileSchema
>;

export type TUpdateAdminUser = z.infer<
    typeof updateAdminUserSchema
>;