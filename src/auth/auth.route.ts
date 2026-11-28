import { Router } from "express";
import { emailVerfication, loginUser, passwordReset, registerUser, updatePassword, clerkSync } from "./auth.controller"; // CLERK: added clerkSync

export const authRouter = Router();

authRouter.post("/register", registerUser);
authRouter.post("/login", loginUser);
authRouter.post("/clerk-sync", clerkSync); // CLERK: added route
authRouter.post("/password-reset", passwordReset);
authRouter.put("/reset-password/:token", updatePassword);
authRouter.put("/verify-email", emailVerfication);