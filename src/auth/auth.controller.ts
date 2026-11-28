import { RequestHandler } from "express";
import {
  getUserByEmailService,
  getUserById,
  registerUserService,
  updateUserPasswordService,
  updateVerificationStatusService,
  savePasswordResetTokenService,
  getUserByResetTokenService,
} from "./auth.service";
import {
  registerUserValidator,
  userLogInValidator,
  passwordResetRequestValidator,
  updatePasswordValidator,
  verifyOtpValidator,
} from "../validators/user.validator";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { sendNotificationEmail } from "../middleware/googleMailer";
import { eq } from "drizzle-orm";
import { organizationMembers, users } from "../drizzle/schema"; // CLERK: added `users`
import db from "../drizzle/db";
import { getAuth, clerkClient } from "@clerk/express"; // CLERK: added import

// Generate 6-digit code
const generateConfirmationCode = () => Math.floor(100000 + Math.random() * 900000);

// ===================== REGISTER =====================
export const registerUser: RequestHandler = async (req, res) => {
  try {
    const parseResult = registerUserValidator.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: parseResult.error.issues });
      return;
    }

    const user = parseResult.data;

    const existingUser = await getUserByEmailService(user.email);
    if (existingUser) {
      res.status(400).json({ error: "User with this email already exists" });
      return;
    }

    const hashedPassword = bcrypt.hashSync(user.password, bcrypt.genSaltSync(10));
    const confirmationCode = generateConfirmationCode().toString();

    const newUserPayload = {
      ...user,
      password: hashedPassword,
      confirmationCode,
      digitalId: Math.floor(100000000 + Math.random() * 900000000),
      emailVerified: false,
      profileImageUrl: null,
      address: user.address ?? "",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const newUser = await registerUserService(newUserPayload);

    const subject = "Welcome to Ticket Stream Events - Account Verification";
    const html = `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; background-color: #ffffff; padding: 30px; border-radius: 10px; border: 1px solid #e1e8ed;">
        <div style="text-align: center; margin-bottom: 25px;">
          <h2 style="color: #093FB4; margin: 0;">Ticket Stream Events</h2>
          <p style="color: #657786; font-size: 14px; margin-top: 5px;">Your Gateway to Unforgettable Experiences</p>
        </div>
        <h3 style="color: #14171A;">Hello, ${user.firstName} ${user.lastName}!</h3>
        <p style="color: #657786; line-height: 1.6;">Thank you for creating an account with us. To activate your account and start booking tickets, please use the verification code below:</p>
        <div style="background-color: #f8f9fa; border: 2px dashed #093FB4; padding: 15px; border-radius: 8px; text-align: center; font-size: 28px; font-weight: bold; color: #093FB4; letter-spacing: 4px; margin: 25px 0;">
          ${confirmationCode}
        </div>
        <p style="color: #657786; line-height: 1.6;">Enter this code in the verification screen to complete your registration.</p>
        <hr style="border: none; border-top: 1px solid #e1e8ed; margin: 25px 0;" />
        <p style="color: #aab8c2; font-size: 12px; text-align: center;">If you did not request this registration, please safely ignore this email.<br>© ${new Date().getFullYear()} Ticket Stream Events ICT Team.</p>
      </div>
    `;

    try {
      const emailSent = await sendNotificationEmail(user.email, subject, user.firstName, html);
      if (!emailSent) {
        console.warn(`[EMAIL WARNING] Email service returned false for ${user.email}`);
      }
    } catch (mailError: any) {
      console.error(`[MAILER FAILURE] Failed to send registration email to ${user.email}:`, mailError.message || mailError);
    }

    res.status(201).json({
      message: "User registered successfully. Please verify your email.",
      user: newUser,
    });
  } catch (error: any) {
    console.error("[REGISTER ERROR]", error);
    res.status(500).json({ error: error.message || "Failed to register user" });
  }
};

// ===================== LOGIN =====================
export const loginUser: RequestHandler = async (req, res) => {
  try {
    const parseResult = userLogInValidator.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: "Invalid input", details: parseResult.error.issues });
      return;
    }
 
    const { email, password } = parseResult.data;
    const userExists = await getUserByEmailService(email);
 
    if (!userExists) {
      res.status(404).json({ error: "User does not exist" });
      return;
    }
 
    if (!userExists.emailVerified) {
      res.status(403).json({ error: "Please verify your email." });
      return;
    }
 
    const isMatch = bcrypt.compareSync(password, userExists.password!);
    if (!isMatch) {
      res.status(401).json({ error: "Invalid password" });
      return;
    }
 
    // Query the organizationMembers table to find the orgId linked to this user's digitalId
    const membership = await db.query.organizationMembers.findFirst({
      where: eq(organizationMembers.digitalId, userExists.digitalId),
    });
 
    // If they must belong to an organization to log in as an organizer:
    const orgId = membership ? membership.orgId : null;
 
    // JWT payload: identity only. The profile image is NOT stored here because
    // a token never changes after login, so the image would go stale after an upload.
    const payload = {
      userId: userExists.digitalId,
      digitalId: userExists.digitalId,
      orgId: orgId, // Attached to JWT token payload
      email: userExists.email,
      role: userExists.role,
      firstName: userExists.firstName,
    };
 
    const token = jwt.sign(payload, process.env.JWT_SECRET!, {
      expiresIn: "60d",
    });
 
    res.cookie("auth_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      maxAge: 60 * 60 * 24 * 60 * 1000,
    });
 
    res.status(200).json({
      digitalId: userExists.digitalId,
      orgId: orgId, // Passed to frontend Redux state
      email: userExists.email,
      role: userExists.role,
      firstName: userExists.firstName,
      lastName: userExists.lastName, // new: used for avatar initials
      profileImageUrl: userExists.profileImageUrl, // new: shown in the navbar on first render
      message: "Login successful 😎",
    });
  } catch (error: any) {
    console.error("[LOGIN ERROR]", error);
    res.status(500).json({ error: error.message || "Failed to login user" });
  }
};

// ===================== CLERK SYNC (Google / Microsoft / Apple) =====================
// CLERK: called by the frontend right after a Clerk sign-in. It finds (or creates)
// the matching row in our users table, then issues the SAME auth_token cookie and
// response shape as loginUser, so every existing route and dashboard keeps working.
export const clerkSync: RequestHandler = async (req, res) => {
  try {
    const { userId: clerkId } = getAuth(req);
    if (!clerkId) {
      res.status(401).json({ error: "Not signed in with Clerk" });
      return;
    }

    // Read the verified profile from Clerk (never trust the browser for this)
    const clerkUser = await clerkClient.users.getUser(clerkId);
    const primaryEmail =
      clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId) ??
      clerkUser.emailAddresses[0];
    const email = primaryEmail?.emailAddress?.toLowerCase();

    if (!email) {
      res.status(400).json({ error: "No email address found on this account" });
      return;
    }

    const emailIsVerified = primaryEmail?.verification?.status === "verified";

    // 1. Already linked to Clerk?
    let dbUser = await db.query.users.findFirst({
      where: eq(users.clerkId, clerkId),
    });

    if (!dbUser) {
      // 2. Same email already registered the normal way? Link the accounts.
      const existingByEmail = await getUserByEmailService(email);

      if (existingByEmail) {
        if (!emailIsVerified) {
          res.status(403).json({ error: "Your email must be verified before it can be linked." });
          return;
        }

        const [linked] = await db
          .update(users)
          .set({
            clerkId,
            emailVerified: true,
            profileImageUrl: existingByEmail.profileImageUrl || clerkUser.imageUrl || null,
            updatedAt: new Date(),
          })
          .where(eq(users.digitalId, existingByEmail.digitalId))
          .returning();

        dbUser = linked;
      } else {
        // 3. Brand new user. Only "user" or "organizer" can be chosen, never "admin".
        const requestedRole = req.body?.role;
        const role = requestedRole === "organizer" ? "organizer" : "user";

        const [created] = await db
          .insert(users)
          .values({
            digitalId: Math.floor(100000000 + Math.random() * 900000000),
            clerkId,
            firstName: clerkUser.firstName || email.split("@")[0],
            lastName: clerkUser.lastName || "",
            email,
            emailVerified: true, // the provider (Google / Microsoft / Apple) already verified it
            password: null,
            confirmationCode: "",
            contactPhone: null, // social sign-ups have no phone yet
            address: "",
            profileImageUrl: clerkUser.imageUrl || null,
            role,
          })
          .returning();

        dbUser = created;
      }
    }

    if (!dbUser) {
      res.status(500).json({ error: "Failed to create or find your account" });
      return;
    }

    if (dbUser.isActive === false) {
      res.status(403).json({ error: "This account has been deactivated." });
      return;
    }

    await db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.digitalId, dbUser.digitalId));

    // Same organization lookup as loginUser
    const membership = await db.query.organizationMembers.findFirst({
      where: eq(organizationMembers.digitalId, dbUser.digitalId),
    });
    const orgId = membership ? membership.orgId : null;

    const payload = {
      userId: dbUser.digitalId,
      digitalId: dbUser.digitalId,
      orgId: orgId,
      email: dbUser.email,
      role: dbUser.role,
      firstName: dbUser.firstName,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET!, {
      expiresIn: "60d",
    });

    res.cookie("auth_token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      maxAge: 60 * 60 * 24 * 60 * 1000,
    });

    res.status(200).json({
      digitalId: dbUser.digitalId,
      orgId: orgId,
      email: dbUser.email,
      role: dbUser.role,
      firstName: dbUser.firstName,
      lastName: dbUser.lastName,
      profileImageUrl: dbUser.profileImageUrl,
      message: "Login successful 😎",
    });
  } catch (error: any) {
    console.error("[CLERK SYNC ERROR]", error);
    res.status(500).json({ error: error.message || "Failed to sync Clerk user" });
  }
};

// ===================== PASSWORD RESET =====================
export const passwordReset: RequestHandler = async (req, res) => {
  try {
    const parseResult = passwordResetRequestValidator.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: parseResult.error.issues });
      return;
    }

    const { email } = parseResult.data;
    const user = await getUserByEmailService(email);
    if (!user) {
      // Return 200 even if user doesn't exist to prevent user enumeration attacks
      res.status(200).json({ message: "If an account with that email exists, a password reset link has been sent." });
      return;
    }

    // Generate secure random string or JWT token for database storage
    const resetToken = jwt.sign(
      { digitalId: user.digitalId },
      process.env.JWT_SECRET!,
      { expiresIn: "1h" }
    );

    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour from now

    // Save token and expiry securely in the database
    await savePasswordResetTokenService(email, resetToken, expiresAt);

    const resetLink = `${process.env.FRONTEND_URL || 'https://ticketstream-events.netlify.app/'}reset-password/${resetToken}`;
    const subject = "Password Reset Request - Ticket Stream Events";
    const html = `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; background-color: #ffffff; padding: 30px; border-radius: 10px; border: 1px solid #e1e8ed;">
        <div style="text-align: center; margin-bottom: 25px;">
          <h2 style="color: #093FB4; margin: 0;">Ticket Stream Events</h2>
          <p style="color: #657786; font-size: 14px; margin-top: 5px;">Security & Account Recovery</p>
        </div>
        <h3 style="color: #14171A;">Hello, ${user.firstName},</h3>
        <p style="color: #657786; line-height: 1.6;">We received a request to reset your password. Click the secure button below to proceed. This link is valid for <strong>1 hour</strong>.</p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="${resetLink}" style="background-color: #093FB4; color: #ffffff; padding: 12px 25px; border-radius: 6px; text-decoration: none; font-weight: bold; display: inline-block;">Reset Password</a>
        </div>
        <p style="color: #657786; line-height: 1.6;">If the button doesn't work, copy and paste this URL into your browser:</p>
        <p style="word-break: break-all; color: #093FB4; font-size: 13px;">${resetLink}</p>
        <hr style="border: none; border-top: 1px solid #e1e8ed; margin: 25px 0;" />
        <p style="color: #aab8c2; font-size: 12px; text-align: center;">If you did not request a password reset, please ignore this email or contact support if you have concerns.<br>© ${new Date().getFullYear()} Ticket Stream Events ICT Team.</p>
      </div>
    `;

    try {
      const emailSent = await sendNotificationEmail(email, subject, user.firstName, html);
      if (!emailSent) {
        res.status(500).json({ error: "Failed to send reset email due to mail service issue" });
        return;
      }
    } catch (mailError: any) {
      console.error(`[MAILER FAILURE] Failed to send password reset email to ${email}:`, mailError.message || mailError);
      res.status(500).json({ error: "Failed to send reset email due to network/server issue" });
      return;
    }

    res.status(200).json({ message: "Password reset email sent successfully" });
  } catch (error: any) {
    console.error("[PASSWORD RESET ERROR]", error);
    res.status(500).json({ error: error.message || "Failed to reset password" });
  }
};

// ===================== UPDATE PASSWORD =====================
export const updatePassword: RequestHandler = async (req, res) => {
  try {
    const token = req.params.token as string;
    
    const parseResult = updatePasswordValidator.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: parseResult.error.issues });
      return;
    }

    const { newPassword } = parseResult.data;

    if (!token) {
      res.status(400).json({ error: "Token is required" });
      return;
    }

    // Verify token against database record to prevent token reuse/tampering
    const user = await getUserByResetTokenService(token);
    if (!user) {
      res.status(400).json({ error: "Invalid or expired password reset token" });
      return;
    }

    const hashedPassword = bcrypt.hashSync(newPassword, bcrypt.genSaltSync(10));
    await updateUserPasswordService(user.email!, hashedPassword);

    res.status(200).json({ message: "Password has been reset successfully" });
  } catch (error: any) {
    console.error("[UPDATE PASSWORD ERROR]", error);
    res.status(500).json({ error: error.message || "Invalid or expired token" });
  }
};

// ===================== EMAIL VERIFICATION =====================
export const emailVerfication: RequestHandler = async (req, res) => {
  try {
    const parseResult = verifyOtpValidator.safeParse(req.body);
    if (!parseResult.success) {
      res.status(400).json({ error: parseResult.error.issues });
      return;
    }

    const { email, otp } = parseResult.data;

    const user = await getUserByEmailService(email);
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    if (user.confirmationCode !== otp) {
      res.status(400).json({ error: "Invalid Confirmation code" });
      return;
    }

    const updatedUser = await updateVerificationStatusService(user.email!, true, null);

    if (!updatedUser) {
      res.status(500).json({ error: "Failed to update verification status" });
      return;
    }

    res.status(200).json({ message: "Email verified successfully" });
  } catch (error: any) {
    console.error("[EMAIL VERIFICATION ERROR]", error);
    res.status(500).json({ error: error.message || "Email verification failed" });
  }
};