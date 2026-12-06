const crypto = require("crypto");
const authService = require("../services/auth.service");
const parentsService = require("../services/parents.service");
const fs = require("fs");

const PRIVILEGED_ROLES = ["Admin", "Principal"];

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  // The SPA is served by this same Express app (single origin), so "lax" is
  // sufficient and avoids sending the session cookie on cross-site requests.
  sameSite: "lax",
  maxAge: 7 * 24 * 60 * 60 * 1000,
  path: "/",
};

// Trusted devices have no DB expiry, so this outlives the 7-day JWT.
const DEVICE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: COOKIE_OPTIONS.secure,
  sameSite: COOKIE_OPTIONS.sameSite,
  maxAge: 365 * 24 * 60 * 60 * 1000,
  path: "/",
};

// One trusted-device cookie per account so several accounts can share a browser
// without overwriting each other's token. Falls back to the legacy shared cookie.
const deviceCookieName = (email) =>
  `deviceToken_${crypto
    .createHash("sha256")
    .update(String(email ?? "").trim().toLowerCase())
    .digest("hex")
    .slice(0, 16)}`;

const readDeviceCookie = (req, email) =>
  req.cookies?.[deviceCookieName(email)] || req.cookies?.deviceToken;

// Expected validation failures thrown as plain Errors by the service layer.
function isBadRequestMessage(message = "") {
  return (
    message.startsWith("Password must be at least") ||
    message === "Parents must upload at least two supporting documents" ||
    message === "Faculty must have at least one valid role"
  );
}

// Best-effort removal of multer temp files (idempotent if already removed).
function removeTempFiles(files = []) {
  for (const f of files) {
    try {
      if (f?.path) fs.unlinkSync(f.path);
    } catch (_) {}
  }
}

const authController = {
  //http://localhost:5000/api/auth/register/parent
  async registerParent(req, res, next) {
    try {
      const files = req.files || [];
      const userData = req.body;

      const result = await authService.initiateParentRegistration(userData, files);
      res.status(200).json({ message: result.message });
    } catch (error) {
      if (isBadRequestMessage(error.message)) {
        return res.status(400).json({ message: error.message });
      }
      if (error.message === "User with this email already exists") {
        return res.status(409).json({ message: error.message });
      }
      if (error.message.startsWith("A verification email was already sent")) {
        return res.status(409).json({ message: error.message });
      }
      if (error.message === "Failed to send OTP email") {
        return res.status(502).json({ message: error.message });
      }
      next(error);
    }
  },

  //http://localhost:5000/api/auth/register/employee
  async registerEmployee(req, res, next) {
    try {
      const files = req.files || [];
      const userData = req.body;

      const requestedRoles = [].concat(userData.roles || []);
      const callerRoles = (req.user?.roles || []).map((r) => r.role);
      if (
        requestedRoles.some((r) => PRIVILEGED_ROLES.includes(r)) &&
        !callerRoles.includes("Admin")
      ) {
        for (const f of files) {
          try {
            fs.unlinkSync(f.path);
          } catch (_) {}
        }
        return res
          .status(403)
          .json({ message: "Only an Admin can register Admin or Principal accounts" });
      }

      const result = await authService.initiateEmployeeRegistration(userData, files);
      res.status(200).json({ message: result.message });
    } catch (error) {
      removeTempFiles(req.files);
      if (isBadRequestMessage(error.message)) {
        return res.status(400).json({ message: error.message });
      }
      if (error.message === "User with this email already exists") {
        return res.status(409).json({ message: error.message });
      }
      if (error.message.startsWith("A verification email was already sent")) {
        return res.status(409).json({ message: error.message });
      }
      if (error.message === "Failed to send OTP email") {
        return res.status(502).json({ message: error.message });
      }
      next(error);
    }
  },

  //http://localhost:5000/api/auth/verify-registration-otp
  async verifyRegistrationOTP(req, res, next) {
    try {
      const { email, otpCode } = req.body;
      const result = await authService.verifyRegistrationOTP(
        email,
        otpCode,
        parentsService,
      );

      res.cookie(deviceCookieName(email), result.deviceToken, DEVICE_COOKIE_OPTIONS);
      res.status(201).json({
        message: result.message,
        data: {
          user: result.user,
        },
      });
    } catch (error) {
      if (error.message.startsWith("No pending registration found")) {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Invalid or expired OTP") {
        return res.status(401).json({ message: error.message });
      }
      if (error.message === "One or more students not found") {
        return res.status(404).json({ message: error.message });
      }
      if (
        error.message === "One or more students already have an active or pending registration under your account"
      ) {
        return res.status(409).json({ message: error.message });
      }
      if (
        error.message === "Email already registered. Please log in instead."
      ) {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  },

  //http://localhost:5000/api/auth/resend-registration-otp
  async resendRegistrationOTP(req, res, next) {
    try {
      const { email } = req.body;
      await authService.resendRegistrationOTP(email);
      res
        .status(200)
        .json({ message: "Verification code resent successfully" });
    } catch (error) {
      if (error.message.startsWith("No pending registration found")) {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Failed to send OTP email") {
        return res.status(502).json({ message: error.message });
      }
      next(error);
    }
  },

  //http://localhost:5000/api/auth/login
  async login(req, res, next) {
    try {
      const { email, password, deviceToken: bodyToken } = req.body;
      const cookieToken = readDeviceCookie(req, email);
      const deviceToken = cookieToken || bodyToken;
      const result = await authService.login(email, password, deviceToken);

      // Set JWT as an httpOnly cookie (for browser clients)
      res.cookie("token", result.token, COOKIE_OPTIONS);
      // Legacy clients still send the token in the body. Promote it to the cookie.
      if (!cookieToken && bodyToken) {
        res.cookie(deviceCookieName(email), bodyToken, DEVICE_COOKIE_OPTIONS);
      }

      // Also return it in the body so Postman / mobile clients can use it
      res.status(200).json({
        message: "Login successful",
        data: {
          token: result.token,
          user: result.user,
        },
      });
    } catch (error) {
      if (error.message === "Invalid email or password") {
        return res.status(401).json({ message: error.message });
      }
      if (error.message.startsWith("Account is inactive")) {
        return res.status(403).json({ message: error.message });
      }
      if (error.message.startsWith("Unrecognized device")) {
        return res.status(401).json({ message: error.message });
      }
      next(error);
    }
  },

  //http://localhost:5000/api/auth/send-otp
  async sendOTP(req, res, next) {
    try {
      const { email } = req.body;
      await authService.sendOTP(email);
      res.status(200).json({ message: "OTP sent successfully" });
    } catch (error) {
      if (error.message === "User not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Failed to send OTP email") {
        return res.status(502).json({ message: error.message });
      }
      next(error);
    }
  },

  //http://localhost:5000/api/auth/verify-otp
  async verifyOTP(req, res, next) {
    try {
      const { email, otpCode } = req.body;
      const result = await authService.verifyOTP(email, otpCode);

      res.cookie("token", result.token, COOKIE_OPTIONS);
      res.cookie(deviceCookieName(email), result.deviceToken, DEVICE_COOKIE_OPTIONS);
      res.status(200).json({
        message: "OTP verified successfully",
        data: {
          token: result.token,
          user: result.user,
        },
      });
    } catch (error) {
      if (error.message === "User not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Invalid or expired OTP") {
        return res.status(401).json({ message: error.message });
      }
      if (error.message.startsWith("Account is inactive")) {
        return res.status(403).json({ message: error.message });
      }
      next(error);
    }
  },
  //http://localhost:5000/api/auth/logout
  //http://localhost:5000/api/auth/me
  async me(req, res, next) {
    try {
      const user = await authService.getCurrentUser(req.user.user_id);
      res.status(200).json({ data: { user } });
    } catch (error) {
      next(error);
    }
  },

  async logout(req, res, next) {
    try {
      res.clearCookie("token", COOKIE_OPTIONS);
      res.status(200).json({ message: "Logout successful" });
    } catch (error) {
      next(error);
    }
  },

  //http://localhost:5000/api/auth/forgot-password
  async forgotPassword(req, res, next) {
    try {
      const { email } = req.body;
      await authService.forgotPassword(email);
      res.status(200).json({
        message:
          "If that email is registered, a password reset link has been sent. The link expires in 10 minutes.",
      });
    } catch (error) {
      if (error.message === "Failed to send password reset email") {
        return res.status(502).json({ message: error.message });
      }
      next(error);
    }
  },

  //http://localhost:5000/api/auth/reset-password
  async resetPassword(req, res, next) {
    try {
      const { token, newPassword } = req.body;
      await authService.resetPassword(token, newPassword);
      res.status(200).json({
        message: "Password has been reset successfully. Please log in.",
      });
    } catch (error) {
      if (isBadRequestMessage(error.message)) {
        return res.status(400).json({ message: error.message });
      }
      if (error.message === "Invalid or expired reset token") {
        return res.status(401).json({ message: error.message });
      }
      if (error.message === "User not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  //http://localhost:5000/api/auth/reset-password-info?token=
  async getResetPasswordInfo(req, res, next) {
    try {
      const { token } = req.query;
      const result = await authService.getResetPasswordInfo(token);
      res.status(200).json({ data: result });
    } catch (error) {
      if (error.message === "Invalid or expired reset token") {
        return res.status(401).json({ message: error.message });
      }
      next(error);
    }
  },
};

module.exports = authController;
