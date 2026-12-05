
import { Router } from "express";

import {
    getLoginChallenge,
    approveLoginChallenge,
    denyLoginChallenge,
    verifyLoginChallengeOtp,
    registerDevicePushToken,
    listActiveDevicePushTokens,
    deactivateDevicePushToken,
} from "./login-challenge.controller";

// ============================================================================
// LOGIN CHALLENGE ROUTER
// ============================================================================

export const loginChallengeRouter = Router();

// ============================================================================
// LOGIN CHALLENGE ENDPOINTS
// ============================================================================

// Retrieve a login challenge.
loginChallengeRouter.get(
    "/:challengeId",
    getLoginChallenge
);

// Approve a login request from a trusted device.
loginChallengeRouter.post(
    "/:challengeId/approve",
    approveLoginChallenge
);

// Deny a login request from a trusted device.
loginChallengeRouter.post(
    "/:challengeId/deny",
    denyLoginChallenge
);

// Verify OTP from the new device.
loginChallengeRouter.post(
    "/verify-otp",
    verifyLoginChallengeOtp
);

// ============================================================================
// DEVICE PUSH TOKEN ENDPOINTS
// ============================================================================

// Register or update a device push token.
loginChallengeRouter.post(
    "/push-tokens",
    registerDevicePushToken
);

// Retrieve active device push tokens.
loginChallengeRouter.get(
    "/push-tokens",
    listActiveDevicePushTokens
);

// Deactivate a device push token.
loginChallengeRouter.patch(
    "/push-tokens/deactivate",
    deactivateDevicePushToken
);

export default loginChallengeRouter;
