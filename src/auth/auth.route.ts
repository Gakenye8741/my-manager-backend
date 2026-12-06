import { Router } from "express";

import {
    registerUser,
    loginUser,
    clerkSync,
    refreshSession,
    logoutUser,
    passwordReset,
    updatePassword,
    emailVerfication,
} from "./auth.controller";

export const authRouter = Router();

// ==========================================
// REGISTRATION
// ==========================================

// Register a new user.
//   - First registrant  -> owner (auto-detected server-side)
//   - Subsequent ones   -> member (default)
// The database enforces a single-owner invariant.
authRouter.post("/register", registerUser);

// ==========================================
// LOGIN & AUTHENTICATION
// ==========================================

// Email and password login
authRouter.post("/login", loginUser);

// Clerk authentication (Google / Microsoft / Apple)
authRouter.post("/clerk-sync", clerkSync);

// ==========================================
// SESSION MANAGEMENT
// ==========================================

// Refresh access token and rotate refresh token
authRouter.post("/refresh", refreshSession);

// Logout current device session
authRouter.post("/logout", logoutUser);

// ==========================================
// EMAIL VERIFICATION
// ==========================================

// Verify email using the 6-digit OTP
authRouter.put("/verify-email", emailVerfication);

// ==========================================
// PASSWORD RECOVERY
// ==========================================

// Request password reset email
authRouter.post("/password-reset", passwordReset);

// Submit new password using reset token
authRouter.put("/reset-password/:token", updatePassword);

export default authRouter;