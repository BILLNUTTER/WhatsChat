
import { Router, type IRouter, type Response } from "express";
import type { Collection } from "mongodb";
import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import nodemailer from "nodemailer";
import { getMongoDb, isMongoConfigured, privateUser } from "../lib/mongo";
import { readSessionUserId } from "../lib/session";

const router: IRouter = Router();

const APP_NAME = "ChatWeaver";

const sessionSecret = process.env.SESSION_SECRET;
const sessionLifetimeSeconds = 60 * 60 * 24 * 30;

const CODE_LENGTH = 6;
const CODE_EXPIRY_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const DELETION_AUTHORIZATION_MS = 5 * 60 * 1000;

const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;

const SMTP_FROM =
  process.env.SMTP_FROM ||
  (SMTP_USER ? `${APP_NAME} <${SMTP_USER}>` : undefined);

const SMTP_SECURE =
  process.env.SMTP_SECURE === "true" || SMTP_PORT === 465;

const transporter =
  SMTP_HOST && SMTP_USER && SMTP_PASS
    ? nodemailer.createTransport({
        host: SMTP_HOST,
        port: SMTP_PORT,
        secure: SMTP_SECURE,
        pool: true,
        maxConnections: 2,
        maxMessages: 100,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 10000,
        auth: {
          user: SMTP_USER,
          pass: SMTP_PASS,
        },
      })
    : null;

type ChallengeType = "register" | "verify" | "reset" | "delete";

type EmailPurpose =
  | "registration"
  | "verification"
  | "password"
  | "deletion";

type AuthChallenge = {
  _id: string;
  type?: ChallengeType;
  email?: string;
  code_hash?: string;
  expires_at?: Date;
  attempts?: number;
  last_sent_at?: Date;
  payload?: Record<string, unknown>;
  [key: string]: any;
};

type AccountDeletionAuthorization = {
  user_id: string;
  expires_at: Date;
  created_at: Date;
  [key: string]: any;
};

type Database = NonNullable<Awaited<ReturnType<typeof getMongoDb>>>;

function getChallenges(db: Database): Collection<AuthChallenge> {
  return db.collection<AuthChallenge>("auth_challenges");
}

function getDeletionAuthorizations(
  db: Database,
): Collection<AccountDeletionAuthorization> {
  return db.collection<AccountDeletionAuthorization>(
    "account_deletion_authorizations",
  );
}

function logEmailError(error: unknown) {
  const details =
    typeof error === "object" && error !== null
      ? (error as Record<string, unknown>)
      : {};

  console.error("[CHATWEAVER_EMAIL_SEND_ERROR]", {
    message:
      error instanceof Error
        ? error.message
        : String(error ?? "Unknown email error"),
    code: details.code,
    command: details.command,
    response: details.response,
    responseCode: details.responseCode,
  });
}

// Use asynchronous scrypt so password operations do not block Node.js.
function hashPassword(
  password: string,
  salt = randomBytes(16).toString("hex"),
): Promise<string> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }

      resolve(`${salt}:${derivedKey.toString("hex")}`);
    });
  });
}

function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const [salt, expected] = stored.split(":");

    if (
      !salt ||
      !expected ||
      !/^[a-f0-9]{128}$/i.test(expected)
    ) {
      resolve(false);
      return;
    }

    scrypt(password, salt, 64, (error, actual) => {
      if (error) {
        reject(error);
        return;
      }

      const expectedBuffer = Buffer.from(expected, "hex");

      resolve(
        actual.length === expectedBuffer.length &&
          timingSafeEqual(actual, expectedBuffer),
      );
    });
  });
}

function createToken(userId: string) {
  if (!sessionSecret) {
    throw new Error("SESSION_SECRET is not configured");
  }

  const payload = Buffer.from(
    JSON.stringify({
      sub: userId,
      exp: Math.floor(Date.now() / 1000) + sessionLifetimeSeconds,
    }),
  ).toString("base64url");

  const signature = createHmac("sha256", sessionSecret)
    .update(payload)
    .digest("base64url");

  return `${payload}.${signature}`;
}

function profileFromInput(
  input: Record<string, unknown>,
  id: string,
  passwordHash: string,
) {
  const timestamp = new Date().toISOString();

  return {
    id,
    name: String(input.name ?? ""),
    username: String(input.username ?? "")
      .replace(/^@/, "")
      .toLowerCase(),
    email: String(input.email ?? "").toLowerCase(),
    phone: String(input.phone ?? ""),
    password_hash: passwordHash,
    profile_picture: null,
    cover_photo: null,
    is_admin: false,
    account_status: "active",
    status: "Hey there! I am using ChatWeaver.",
    last_seen: timestamp,
    friends: [],
    accepted_friends: [],
    friend_requests: [],
    sent_requests: [],
    created_at: timestamp,
    updated_at: timestamp,
    is_verified: true,
  };
}

function normalizeEmail(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

function normalizeUsername(value: unknown) {
  return String(value ?? "").trim().replace(/^@/, "").toLowerCase();
}

function generateCode() {
  return randomInt(0, 1_000_000)
    .toString()
    .padStart(CODE_LENGTH, "0");
}

function hashCode(code: string) {
  if (!sessionSecret) {
    throw new Error("SESSION_SECRET is not configured");
  }

  return createHmac("sha256", sessionSecret)
    .update(code)
    .digest("hex");
}

function safeHashCompare(actual: string, expected: string) {
  const actualBuffer = Buffer.from(actual, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");

  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

function getChallengeId(type: ChallengeType, email: string) {
  return `${type}:${email}`;
}

function getCooldownSeconds(lastSentAt: unknown) {
  if (!lastSentAt) return 0;

  const lastSent = new Date(lastSentAt as string | Date).getTime();

  if (!Number.isFinite(lastSent)) return 0;

  const remaining = RESEND_COOLDOWN_MS - (Date.now() - lastSent);

  return Math.max(0, Math.ceil(remaining / 1000));
}

async function sendCodeEmail(
  email: string,
  code: string,
  purpose: EmailPurpose,
) {
  if (!transporter || !SMTP_FROM) {
    throw new Error("Email service is not configured.");
  }

  const isPassword = purpose === "password";
  const isRegistration = purpose === "registration";
  const isDeletion = purpose === "deletion";

  const subject = isPassword
    ? `Reset your ${APP_NAME} password`
    : isRegistration
      ? `Welcome to ${APP_NAME} - Verify your email`
      : isDeletion
        ? `Confirm your ${APP_NAME} account deletion`
        : `Your ${APP_NAME} email verification code`;

  const heading = isPassword
    ? "Password reset"
    : isRegistration
      ? `Welcome to ${APP_NAME}!`
      : isDeletion
        ? "Account deletion"
        : "Verify your email address";

  const introduction = isPassword
    ? `We received a request to reset the password for your ${APP_NAME} account.`
    : isRegistration
      ? `Thank you for choosing ${APP_NAME}. We're glad you're here. Please verify your email address to complete your registration.`
      : isDeletion
        ? `We received a request to permanently delete your ${APP_NAME} account.`
        : `We received a request to verify the email address associated with your ${APP_NAME} account.`;

  const instruction = isPassword
    ? "Enter this code to reset your password:"
    : isDeletion
      ? "Enter this code to confirm account deletion:"
      : "Enter this code to continue:";

  const requestDescription = isPassword
    ? "password reset"
    : isDeletion
      ? "account deletion"
      : "verification code";

  const plainText = [
    `${APP_NAME} - ${heading}`,
    "",
    "Hello,",
    "",
    introduction,
    "",
    instruction,
    "",
    `Your verification code: ${code}`,
    "",
    "This code expires in 10 minutes.",
    "",
    `If you did not request this ${requestDescription}, you can safely ignore this email. Your account will remain unchanged.`,
    "",
    "Thank you,",
    `The ${APP_NAME} Team`,
    "",
    "This is an automated message. Please do not reply to this email.",
  ].join("\n");

  const html = `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>${APP_NAME} - ${heading}</title>
      </head>

      <body style="margin:0;padding:0;background-color:#f4f7f6;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
        <div style="width:100%;padding:35px 12px;box-sizing:border-box;">
          <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;">

            <div style="padding:26px 24px;background:#087f5b;text-align:center;">
              <h1 style="margin:0;color:#ffffff;font-size:25px;font-weight:700;letter-spacing:0.2px;">
                ${APP_NAME}
              </h1>
              <p style="margin:7px 0 0;color:#e5fff5;font-size:13px;">
                Connecting people, one conversation at a time.
              </p>
            </div>

            <div style="padding:30px 25px;">
              <h2 style="margin:0 0 15px;font-size:21px;color:#172b2b;">
                ${heading}
              </h2>

              <p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#4b5563;">
                Hello,
              </p>

              <p style="margin:0 0 22px;font-size:15px;line-height:1.7;color:#4b5563;">
                ${introduction}
              </p>

              <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#4b5563;">
                ${instruction}
              </p>

              <div style="padding:20px 12px;background:#eff8f4;border:1px solid #d7eee3;border-radius:10px;text-align:center;">
                <div style="font-size:32px;font-weight:700;letter-spacing:9px;color:#087f5b;">
                  ${code}
                </div>
                <p style="margin:10px 0 0;font-size:12px;color:#64748b;">
                  Your six-digit verification code
                </p>
              </div>

              <p style="margin:20px 0 10px;font-size:14px;line-height:1.6;color:#4b5563;">
                This code expires in <strong>10 minutes</strong>.
              </p>

              <p style="margin:0;font-size:13px;line-height:1.7;color:#6b7280;">
                If you did not request this ${requestDescription}, you can safely ignore this email. Your account will remain unchanged.
              </p>
            </div>

            <div style="padding:19px 24px;background:#f9fafb;border-top:1px solid #edf0f0;text-align:center;">
              <p style="margin:0 0 6px;font-size:13px;color:#374151;font-weight:600;">
                The ${APP_NAME} Team
              </p>
              <p style="margin:0;font-size:11px;line-height:1.6;color:#9ca3af;">
                This is an automated message. Please do not reply to this email.
              </p>
            </div>

          </div>
        </div>
      </body>
    </html>
  `;

  await transporter.sendMail({
    from: SMTP_FROM,
    to: email,
    subject,
    text: plainText,
    html,
  });
}

async function issueChallenge(
  db: Database,
  type: ChallengeType,
  email: string,
  purpose: EmailPurpose,
  payload?: Record<string, unknown>,
) {
  if (!sessionSecret) {
    throw new Error("SESSION_SECRET is not configured.");
  }

  if (!transporter || !SMTP_FROM) {
    throw new Error("Email service is not configured.");
  }

  const collection = getChallenges(db);
  const id = getChallengeId(type, email);

  const existing = await collection.findOne(
    { _id: id },
    { projection: { last_sent_at: 1 } },
  );

  const cooldownSeconds = getCooldownSeconds(existing?.last_sent_at);

  if (cooldownSeconds > 0) {
    return {
      sent: false,
      cooldown: true,
      cooldownSeconds,
    };
  }

  const code = generateCode();
  const currentTime = new Date();

  await collection.updateOne(
    { _id: id },
    {
      $set: {
        type,
        email,
        code_hash: hashCode(code),
        expires_at: new Date(Date.now() + CODE_EXPIRY_MS),
        attempts: 0,
        last_sent_at: currentTime,
        ...(payload ? { payload } : {}),
      },
    },
    { upsert: true },
  );

  try {
    await sendCodeEmail(email, code, purpose);
  } catch (error) {
    logEmailError(error);

    // Expire the failed challenge and clear its cooldown.
    // This allows the user to retry immediately.
    try {
      await collection.updateOne(
        { _id: id, last_sent_at: currentTime },
        {
          $set: {
            expires_at: new Date(0),
          },
          $unset: {
            last_sent_at: "",
          },
        },
      );
    } catch (cleanupError) {
      console.error("[CHATWEAVER_CHALLENGE_CLEANUP_ERROR]", {
        message:
          cleanupError instanceof Error
            ? cleanupError.message
            : String(cleanupError),
      });
    }

    throw new Error("Unable to send the email. Please try again.");
  }

  return {
    sent: true,
    cooldown: false,
    cooldownSeconds: 0,
  };
}

async function validateChallenge(
  db: Database,
  type: ChallengeType,
  email: string,
  code: string,
) {
  const collection = getChallenges(db);
  const id = getChallengeId(type, email);
  const challenge = await collection.findOne({ _id: id });

  if (!challenge) {
    return {
      valid: false,
      error: "Invalid or expired code.",
      challenge: null,
    };
  }

  if (
    !challenge.expires_at ||
    new Date(challenge.expires_at).getTime() <= Date.now()
  ) {
    await collection.deleteOne({ _id: id });

    return {
      valid: false,
      error: "This code has expired. Request a new one.",
      challenge: null,
    };
  }

  if (Number(challenge.attempts || 0) >= MAX_CODE_ATTEMPTS) {
    await collection.deleteOne({ _id: id });

    return {
      valid: false,
      error: "Too many attempts. Request a new code.",
      challenge: null,
    };
  }

  const valid =
    typeof challenge.code_hash === "string" &&
    safeHashCompare(hashCode(code), challenge.code_hash);

  if (!valid) {
    await collection.updateOne(
      { _id: id },
      { $inc: { attempts: 1 } },
    );

    return {
      valid: false,
      error: "Invalid or expired code.",
      challenge: null,
    };
  }

  return {
    valid: true,
    error: null,
    challenge,
  };
}

function unavailableResponse(res: Response) {
  return res.status(503).json({
    error: isMongoConfigured()
      ? "Service temporarily unavailable. Please try again."
      : "The service is not configured yet.",
  });
}

function validateCodeInput(value: unknown) {
  return /^\d{6}$/.test(String(value ?? "").trim());
}

function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Register: send a code without creating an account or issuing a session.
router.post("/auth/register", async (req, res) => {
  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  if (!sessionSecret) {
    return res.status(503).json({
      error: "Authentication is temporarily unavailable.",
    });
  }

  const input = req.body as Record<string, unknown>;

  const email = normalizeEmail(input.email);
  const username = normalizeUsername(input.username);
  const phone = String(input.phone ?? "").trim();
  const name = String(input.name ?? "").trim();
  const password = String(input.password ?? "");

  if (name.length < 2) {
    return res.status(400).json({
      error: "Name must be at least 2 characters.",
    });
  }

  if (!/^[a-z0-9_]{3,}$/.test(username)) {
    return res.status(400).json({
      error: "Username must be at least 3 characters and use lowercase letters, numbers, or underscores.",
    });
  }

  if (!validEmail(email)) {
    return res.status(400).json({
      error: "Please enter a valid email address.",
    });
  }

  if (phone.length < 7) {
    return res.status(400).json({
      error: "Please enter a valid phone number.",
    });
  }

  if (password.length < 6) {
    return res.status(400).json({
      error: "Password must be at least 6 characters.",
    });
  }

  const users = db.collection("users");

  const duplicate = await users.findOne({
    $or: [{ email }, { username }, { phone }],
  });

  if (duplicate) {
    if (duplicate.email === email && duplicate.is_verified !== true) {
      return res.status(409).json({
        code: "EMAIL_NOT_VERIFIED",
        error: "This email already has an account awaiting verification. Sign in to verify it.",
      });
    }

    return res.status(409).json({
      error: "Email, phone, or username already taken.",
    });
  }

  const pendingCollection = getChallenges(db);

  const pendingDuplicate = await pendingCollection.findOne({
    type: "register",
    $or: [
      { "payload.username": username },
      { "payload.phone": phone },
    ],
    expires_at: { $gt: new Date() },
  });

  if (pendingDuplicate && pendingDuplicate.email !== email) {
    return res.status(409).json({
      error: "Username or phone number already in use.",
    });
  }

  try {
    const passwordHash = await hashPassword(password);

    const payload = {
      id: randomUUID(),
      name,
      username,
      phone,
      password_hash: passwordHash,
    };

    const result = await issueChallenge(
      db,
      "register",
      email,
      "registration",
      payload,
    );

    return res.status(201).json({
      verificationRequired: true,
      email,
      message: result.cooldown
        ? "A verification code was recently sent. Check your email."
        : "A verification code has been sent to your email.",
      cooldownSeconds: result.cooldownSeconds,
    });
  } catch {
    return res.status(503).json({
      error: "Unable to send the verification email. Please try again.",
    });
  }
});

// Complete registration only after the email code has been verified.
router.post("/auth/register/verify", async (req, res) => {
  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  if (!sessionSecret) {
    return res.status(503).json({
      error: "Authentication is temporarily unavailable.",
    });
  }

  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code ?? "").trim();

  if (!validEmail(email) || !validateCodeInput(code)) {
    return res.status(400).json({
      error: "Enter your email and the six-digit verification code.",
    });
  }

  const result = await validateChallenge(db, "register", email, code);

  if (!result.valid || !result.challenge) {
    return res.status(400).json({
      error: result.error || "Invalid or expired code.",
    });
  }

  const payload = result.challenge.payload as
    | Record<string, unknown>
    | undefined;

  if (
    !payload ||
    typeof payload.id !== "string" ||
    typeof payload.password_hash !== "string"
  ) {
    await getChallenges(db).deleteOne({
      _id: getChallengeId("register", email),
    });

    return res.status(400).json({
      error: "Registration could not be completed. Please register again.",
    });
  }

  const user = profileFromInput(
    {
      name: payload.name,
      username: payload.username,
      email,
      phone: payload.phone,
    },
    payload.id,
    payload.password_hash,
  );

  try {
    await db.collection("users").insertOne(user);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      await getChallenges(db).deleteOne({
        _id: getChallengeId("register", email),
      });

      return res.status(409).json({
        error: "Email, phone, or username already taken.",
      });
    }

    throw error;
  }

  await getChallenges(db).deleteOne({
    _id: getChallengeId("register", email),
  });

  return res.status(201).json({
    token: createToken(user.id),
    user: privateUser(user),
  });
});

// Resend a pending registration code.
router.post("/auth/register/resend", async (req, res) => {
  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  const email = normalizeEmail(req.body?.email);

  if (!validEmail(email)) {
    return res.status(400).json({
      error: "Please enter a valid email address.",
    });
  }

  const existing = await getChallenges(db).findOne({
    _id: getChallengeId("register", email),
    type: "register",
    expires_at: { $gt: new Date() },
  });

  if (!existing) {
    return res.status(400).json({
      error: "Registration has expired. Please register again.",
    });
  }

  try {
    const result = await issueChallenge(
      db,
      "register",
      email,
      "registration",
      existing.payload as Record<string, unknown>,
    );

    return res.json({
      message: result.cooldown
        ? "A code was recently sent. Check your email."
        : "A new verification code has been sent.",
      cooldownSeconds: result.cooldownSeconds,
    });
  } catch {
    return res.status(503).json({
      error: "Unable to send the verification email. Please try again.",
    });
  }
});

// Login: verify credentials, check account status, and issue a session.
router.post("/auth/login", async (req, res) => {
  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  if (!sessionSecret) {
    return res.status(503).json({
      error: "Authentication is temporarily unavailable.",
    });
  }

  const input = req.body as Record<string, unknown>;
  const email = normalizeEmail(input.email);
  const password = String(input.password ?? "");

  if (!validEmail(email) || !password) {
    return res.status(400).json({
      error: "Enter your email and password.",
    });
  }

  const user = await db.collection("users").findOne(
    { email },
    {
      projection: {
        id: 1,
        email: 1,
        password_hash: 1,
        is_verified: 1,
        last_seen: 1,
        account_status: 1,
        suspended_until: 1,
        suspension_reason: 1,
      },
    },
  );

  if (
    !user ||
    typeof user.password_hash !== "string" ||
    !(await verifyPassword(password, user.password_hash))
  ) {
    return res.status(401).json({
      error: "Invalid email or password.",
    });
  }

  const accountStatus = String(user.account_status ?? "active").toLowerCase();

  if (accountStatus === "banned") {
    return res.status(403).json({
      code: "ACCOUNT_BANNED",
      error: "This account has been banned.",
      reason: user.suspension_reason || undefined,
    });
  }

  if (accountStatus === "suspended") {
    const suspendedUntil = user.suspended_until
      ? new Date(user.suspended_until).getTime()
      : Number.NaN;

    const suspensionIsActive =
      !Number.isFinite(suspendedUntil) || suspendedUntil > Date.now();

    if (suspensionIsActive) {
      return res.status(403).json({
        code: "ACCOUNT_SUSPENDED",
        error: "This account is temporarily suspended.",
        suspendedUntil: Number.isFinite(suspendedUntil)
          ? new Date(suspendedUntil).toISOString()
          : null,
        reason: user.suspension_reason || undefined,
      });
    }

    // The suspension has expired. Restore the account automatically.
    await db.collection("users").updateOne(
      { id: user.id, account_status: "suspended" },
      {
        $set: {
          account_status: "active",
          updated_at: new Date().toISOString(),
        },
        $unset: {
          suspended_until: "",
          suspension_reason: "",
        },
      },
    );
  } else if (accountStatus !== "active") {
    return res.status(403).json({
      code: "ACCOUNT_UNAVAILABLE",
      error: "This account is currently unavailable.",
    });
  }

  if (user.is_verified !== true) {
    return res.status(403).json({
      code: "EMAIL_NOT_VERIFIED",
      error: "Please verify your email before signing in.",
    });
  }

  void db.collection("users").updateOne(
    { id: user.id },
    { $set: { last_seen: new Date().toISOString() } },
  ).catch(() => {
    // Login remains successful if last_seen cannot be updated.
  });

  const fullUser = await db.collection("users").findOne({
    id: user.id,
  });

  return res.json({
    token: createToken(String(user.id)),
    user: privateUser({
      ...(fullUser || user),
      is_verified: true,
    }),
  });
});

// Request verification for an existing unverified account.
router.post("/auth/email/verification/request", async (req, res) => {
  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password ?? "");

  if (!validEmail(email) || !password) {
    return res.status(400).json({
      error: "Enter your email and password.",
    });
  }

  const user = await db.collection("users").findOne(
    { email },
    {
      projection: {
        id: 1,
        email: 1,
        password_hash: 1,
        is_verified: 1,
      },
    },
  );

  if (
    !user ||
    typeof user.password_hash !== "string" ||
    !(await verifyPassword(password, user.password_hash))
  ) {
    return res.status(401).json({
      error: "Invalid email or password.",
    });
  }

  if (user.is_verified === true) {
    return res.json({
      message: "Your email is already verified.",
      alreadyVerified: true,
    });
  }

  try {
    const result = await issueChallenge(
      db,
      "verify",
      email,
      "verification",
    );

    return res.json({
      verificationRequired: true,
      email,
      message: result.cooldown
        ? "A verification code was recently sent. Check your email."
        : "A verification code has been sent to your email.",
      cooldownSeconds: result.cooldownSeconds,
    });
  } catch {
    return res.status(503).json({
      error: "Unable to send the verification email. Please try again.",
    });
  }
});

// Verify an existing account's email and issue its session.
router.post("/auth/email/verification/confirm", async (req, res) => {
  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  if (!sessionSecret) {
    return res.status(503).json({
      error: "Authentication is temporarily unavailable.",
    });
  }

  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code ?? "").trim();

  if (!validEmail(email) || !validateCodeInput(code)) {
    return res.status(400).json({
      error: "Enter your email and the six-digit verification code.",
    });
  }

  const result = await validateChallenge(db, "verify", email, code);

  if (!result.valid) {
    return res.status(400).json({
      error: result.error || "Invalid or expired code.",
    });
  }

  const user = await db.collection("users").findOne({ email });

  if (!user) {
    return res.status(404).json({
      error: "Account not found.",
    });
  }

  await db.collection("users").updateOne(
    { id: user.id },
    {
      $set: {
        is_verified: true,
        updated_at: new Date().toISOString(),
      },
    },
  );

  await getChallenges(db).deleteOne({
    _id: getChallengeId("verify", email),
  });

  const verifiedUser = {
    ...user,
    is_verified: true,
  };

  return res.json({
    token: createToken(String(user.id)),
    user: privateUser(verifiedUser),
  });
});

// Password recovery: always return a generic response.
router.post("/auth/password/forgot", async (req, res) => {
  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  const email = normalizeEmail(req.body?.email);

  if (!validEmail(email)) {
    return res.status(400).json({
      error: "Please enter a valid email address.",
    });
  }

  const genericResponse = {
    message: "If an account exists for that email, a reset code will be sent.",
  };

  const user = await db.collection("users").findOne(
    { email },
    { projection: { email: 1 } },
  );

  if (!user) {
    return res.json(genericResponse);
  }

  try {
    await issueChallenge(db, "reset", email, "password");
  } catch {
    // Keep the response generic to avoid revealing account details.
  }

  return res.json(genericResponse);
});

// Verify the reset code and change the password.
router.post("/auth/password/reset", async (req, res) => {
  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code ?? "").trim();
  const password = String(req.body?.password ?? "");

  if (!validEmail(email)) {
    return res.status(400).json({
      error: "Please enter a valid email address.",
    });
  }

  if (!validateCodeInput(code)) {
    return res.status(400).json({
      error: "Enter the six-digit reset code.",
    });
  }

  if (password.length < 6) {
    return res.status(400).json({
      error: "Password must be at least 6 characters.",
    });
  }

  const result = await validateChallenge(db, "reset", email, code);

  if (!result.valid) {
    return res.status(400).json({
      error: result.error || "Invalid or expired code.",
    });
  }

  const passwordHash = await hashPassword(password);

  const update = await db.collection("users").updateOne(
    { email },
    {
      $set: {
        password_hash: passwordHash,
        updated_at: new Date().toISOString(),
      },
    },
  );

  await getChallenges(db).deleteOne({
    _id: getChallengeId("reset", email),
  });

  if (update.matchedCount === 0) {
    return res.status(400).json({
      error: "Unable to reset the password. Request a new code.",
    });
  }

  return res.json({
    message: "Your password has been reset. You can now sign in.",
  });
});

/*
 * Request an account-deletion verification code.
 *
 * The account is identified from the authenticated session.
 * The email address is never accepted from the frontend.
 */
router.post("/auth/account-deletion/request", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({
      error: "Sign-in required.",
    });
  }

  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  if (!sessionSecret) {
    return res.status(503).json({
      error: "Authentication is temporarily unavailable.",
    });
  }

  const user = await db.collection("users").findOne(
    { id: userId },
    {
      projection: {
        id: 1,
        email: 1,
        is_verified: 1,
      },
    },
  );

  if (!user) {
    return res.status(404).json({
      error: "Account not found.",
    });
  }

  const email = normalizeEmail(user.email);

  if (user.is_verified !== true || !validEmail(email)) {
    return res.status(400).json({
      error: "Your account must have a verified email address.",
    });
  }

  try {
    // Remove any previous unused authorization.
    // A new request must be confirmed with its own code.
    await getDeletionAuthorizations(db).deleteOne({
      user_id: userId,
    });

    const result = await issueChallenge(
      db,
      "delete",
      email,
      "deletion",
      { userId },
    );

    return res.json({
      verificationRequired: true,
      message: result.cooldown
        ? "A deletion code was recently sent. Check your email."
        : "A deletion code has been sent to your registered email.",
      cooldownSeconds: result.cooldownSeconds,
    });
  } catch {
    return res.status(503).json({
      error: "Unable to send the verification email. Please try again.",
    });
  }
});

/*
 * Verify the account-deletion code and create a short-lived,
 * one-time authorization for the currently signed-in account.
 *
 * The authorization is consumed by DELETE /users/:id in chat.ts.
 */
router.post("/auth/account-deletion/confirm", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({
      error: "Sign-in required.",
    });
  }

  const db = await getMongoDb();

  if (!db) return unavailableResponse(res);

  if (!sessionSecret) {
    return res.status(503).json({
      error: "Authentication is temporarily unavailable.",
    });
  }

  const code = String(req.body?.code ?? "").trim();

  if (!validateCodeInput(code)) {
    return res.status(400).json({
      error: "Enter the six-digit verification code.",
    });
  }

  const user = await db.collection("users").findOne(
    { id: userId },
    {
      projection: {
        id: 1,
        email: 1,
        is_verified: 1,
      },
    },
  );

  if (!user) {
    return res.status(404).json({
      error: "Account not found.",
    });
  }

  const email = normalizeEmail(user.email);

  if (user.is_verified !== true || !validEmail(email)) {
    return res.status(400).json({
      error: "Your account must have a verified email address.",
    });
  }

  const challengeId = getChallengeId("delete", email);

  const result = await validateChallenge(
    db,
    "delete",
    email,
    code,
  );

  if (!result.valid || !result.challenge) {
    return res.status(400).json({
      error: result.error || "Invalid or expired code.",
    });
  }

  const payload = result.challenge.payload as
    | Record<string, unknown>
    | undefined;

  // Make sure the code was issued for this exact signed-in account.
  if (!payload || payload.userId !== userId) {
    return res.status(403).json({
      error: "This verification code does not belong to your account.",
    });
  }

  /*
   * Consume the challenge atomically so the same code cannot be
   * used more than once to create deletion authorizations.
   */
  const consumed = await getChallenges(db).deleteOne({
    _id: challengeId,
    code_hash: result.challenge.code_hash,
    expires_at: { $gt: new Date() },
    attempts: { $lt: MAX_CODE_ATTEMPTS },
  });

  if (consumed.deletedCount !== 1) {
    return res.status(400).json({
      error: "This code has expired or has already been used. Request a new code.",
    });
  }

  const authorizationExpiry = new Date(
    Date.now() + DELETION_AUTHORIZATION_MS,
  );

  try {
    await getDeletionAuthorizations(db).replaceOne(
      { user_id: userId },
      {
        user_id: userId,
        expires_at: authorizationExpiry,
        created_at: new Date(),
      },
      { upsert: true },
    );
  } catch (error) {
    console.error("[CHATWEAVER_DELETION_AUTHORIZATION_ERROR]", {
      message:
        error instanceof Error
          ? error.message
          : String(error),
    });

    return res.status(503).json({
      error: "Unable to confirm account deletion. Please try again.",
    });
  }

  return res.json({
    verified: true,
    message: "Email verified. Your account deletion is authorized.",
  });
});

router.get("/auth/me", async (req, res) => {
  const db = await getMongoDb();
  const userId = readSessionUserId(req);

  if (!db || !userId) {
    return res.status(401).json({
      error: "Invalid session.",
    });
  }

  const user = await db.collection("users").findOne({
    id: userId,
  });

  if (!user) {
    return res.status(401).json({
      error: "Invalid session.",
    });
  }

  if (user.is_verified !== true) {
    return res.status(403).json({
      error: "Please verify your email before continuing.",
    });
  }

  return res.json(privateUser(user));
});

export default router;
