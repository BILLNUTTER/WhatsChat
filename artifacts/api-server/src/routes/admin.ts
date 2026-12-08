
import { Router, type IRouter } from "express";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  AdminLoginBody,
  AdminLoginResponse,
  GetAdminUsersResponse,
  SendAdminNotificationBody,
} from "@workspace/api-zod";
import { getMongoDb } from "../lib/mongo";

const router: IRouter = Router();

const adminTokenLifetimeSeconds = 60 * 60 * 8;
const loginWindowMs = 15 * 60 * 1000;
const maxLoginAttempts = 5;

const loginAttempts = new Map<
  string,
  { startedAt: number; count: number }
>();

type AccountStatus = "active" | "suspended" | "banned";

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function issueAdminToken(
  username: string,
): { token: string; expiresAt: Date } | null {
  const secret = process.env.SESSION_SECRET;

  if (!secret) return null;

  const expiresAt = new Date(
    Date.now() + adminTokenLifetimeSeconds * 1000,
  );

  const payload = Buffer.from(
    JSON.stringify({
      sub: "whatschat-admin",
      role: "admin",
      username,
      exp: Math.floor(expiresAt.getTime() / 1000),
    }),
  ).toString("base64url");

  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");

  return {
    token: `${payload}.${signature}`,
    expiresAt,
  };
}

export function verifyAdminToken(request: {
  headers: { authorization?: string | string[] };
}): string | null {
  const secret = process.env.SESSION_SECRET;

  if (!secret) return null;

  const authorization = Array.isArray(request.headers.authorization)
    ? request.headers.authorization[0]
    : request.headers.authorization;

  const token = authorization?.replace(/^Bearer\s+/i, "");

  if (!token) return null;

  const parts = token.split(".");

  if (parts.length !== 2) return null;

  const [payload, signature] = parts;

  if (!payload || !signature) return null;

  const expected = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");

  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(payload, "base64url").toString(),
    ) as {
      sub?: string;
      role?: string;
      username?: string;
      exp?: number;
    };

    if (
      decoded.sub !== "whatschat-admin" ||
      decoded.role !== "admin" ||
      !decoded.username ||
      !decoded.exp ||
      decoded.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return decoded.username;
  } catch {
    return null;
  }
}

function requestIsRateLimited(key: string): boolean {
  const current = Date.now();
  const existing = loginAttempts.get(key);

  if (!existing || current - existing.startedAt >= loginWindowMs) {
    loginAttempts.set(key, {
      startedAt: current,
      count: 1,
    });

    return false;
  }

  existing.count += 1;

  return existing.count > maxLoginAttempts;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isAccountStatus(value: unknown): value is AccountStatus {
  return (
    value === "active" ||
    value === "suspended" ||
    value === "banned"
  );
}

async function writeAdminAuditLog(
  db: NonNullable<Awaited<ReturnType<typeof getMongoDb>>>,
  details: {
    admin_username: string;
    action: string;
    target_user_id?: string;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  await db.collection("admin_audit_logs").insertOne({
    id: randomUUID(),
    admin_username: details.admin_username,
    action: details.action,
    target_user_id: details.target_user_id ?? null,
    details: details.details ?? {},
    created_at: new Date(),
  });
}

// -----------------------------------------------------------------------------
// Admin authentication
// -----------------------------------------------------------------------------

router.post("/admin/auth/login", async (req, res): Promise<void> => {
  const input = AdminLoginBody.safeParse(req.body);

  if (!input.success) {
    res.status(400).json({
      error: "Enter an admin username and password.",
    });
    return;
  }

  const configuredUsername = process.env.ADMIN_USERNAME;
  const configuredPassword = process.env.ADMIN_PASSWORD;

  if (
    !configuredUsername ||
    !configuredPassword ||
    !process.env.SESSION_SECRET
  ) {
    res.status(503).json({
      error: "Admin access is not configured yet.",
    });
    return;
  }

  const rateLimitKey = req.ip || "unknown";

  if (requestIsRateLimited(rateLimitKey)) {
    res.status(429).json({
      error: "Too many sign-in attempts. Please wait and try again.",
    });
    return;
  }

  const valid =
    safeEqual(input.data.username, configuredUsername) &&
    safeEqual(input.data.password, configuredPassword);

  if (!valid) {
    res.status(401).json({
      error: "Invalid admin username or password.",
    });
    return;
  }

  loginAttempts.delete(rateLimitKey);

  const session = issueAdminToken(configuredUsername);

  if (!session) {
    res.status(503).json({
      error: "Admin access is not configured yet.",
    });
    return;
  }

  res.json(
    AdminLoginResponse.parse({
      token: session.token,
      username: configuredUsername,
      expires_at: session.expiresAt,
    }),
  );
});

// -----------------------------------------------------------------------------
// User management
// -----------------------------------------------------------------------------

/**
 * GET /admin/users
 *
 * Optional query parameters:
 * - q: Search by name, username, email, or phone.
 * - account_status: active, suspended, or banned.
 */
router.get("/admin/users", async (req, res): Promise<void> => {
  const adminUsername = verifyAdminToken(req);

  if (!adminUsername) {
    res.status(401).json({
      error: "Admin sign-in required.",
    });
    return;
  }

  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({
      error: "Service temporarily unavailable.",
    });
    return;
  }

  const search =
    typeof req.query.q === "string"
      ? req.query.q.trim().slice(0, 100)
      : "";

  const requestedStatus =
    typeof req.query.account_status === "string"
      ? req.query.account_status
      : "";

  const filter: Record<string, unknown> = {};

  if (search) {
    const expression = new RegExp(escapeRegex(search), "i");

    filter.$or = [
      { name: expression },
      { username: expression },
      { email: expression },
      { phone: expression },
      { phone_number: expression },
    ];
  }

  if (isAccountStatus(requestedStatus)) {
    filter.account_status = requestedStatus;
  }

  const users = await db
    .collection("users")
    .find(filter)
    .project({
      id: 1,
      name: 1,
      username: 1,
      profile_picture: 1,
      status: 1,
      last_seen: 1,
      created_at: 1,
      is_admin: 1,
    })
    .sort({ created_at: -1 })
    .toArray();

  res.json(
    GetAdminUsersResponse.parse(
      users.map((user) => ({
        id: String(user.id),
        name: String(user.name ?? ""),
        username: String(user.username ?? ""),
        profile_picture:
          (user.profile_picture as string | null) ?? null,
        status: (user.status as string | null) ?? null,
        last_seen: user.last_seen ?? new Date(0),
        created_at: user.created_at ?? new Date(0),
        is_admin: Boolean(user.is_admin),
      })),
    ),
  );
});

/**
 * GET /admin/users/:id
 *
 * Returns an individual user's administrative profile.
 * Sensitive authentication fields are never returned.
 */
router.get("/admin/users/:id", async (req, res): Promise<void> => {
  const adminUsername = verifyAdminToken(req);

  if (!adminUsername) {
    res.status(401).json({
      error: "Admin sign-in required.",
    });
    return;
  }

  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({
      error: "Service temporarily unavailable.",
    });
    return;
  }

  const user = await db.collection("users").findOne(
    { id: req.params.id },
    {
      projection: {
        id: 1,
        name: 1,
        username: 1,
        email: 1,
        phone: 1,
        phone_number: 1,
        profile_picture: 1,
        bio: 1,
        about: 1,
        status: 1,
        last_seen: 1,
        created_at: 1,
        updated_at: 1,
        is_admin: 1,
        account_status: 1,
        suspended_until: 1,
        suspension_reason: 1,
      },
    },
  );

  if (!user) {
    res.status(404).json({
      error: "User not found.",
    });
    return;
  }

  res.json({
    id: String(user.id),
    name: String(user.name ?? ""),
    username: String(user.username ?? ""),
    email: String(user.email ?? ""),
    phone: user.phone ?? user.phone_number ?? null,
    profile_picture: user.profile_picture ?? null,
    bio: user.bio ?? user.about ?? null,
    status: user.status ?? null,
    last_seen: user.last_seen ?? null,
    created_at: user.created_at ?? null,
    updated_at: user.updated_at ?? null,
    is_admin: Boolean(user.is_admin),
    account_status: user.account_status ?? "active",
    suspended_until: user.suspended_until ?? null,
    suspension_reason: user.suspension_reason ?? null,
  });
});

/**
 * PATCH /admin/users/:id/status
 *
 * Body:
 * {
 *   "status": "active" | "suspended" | "banned",
 *   "reason": "Optional explanation",
 *   "suspended_until": "Optional ISO date"
 * }
 *
 * A suspension without suspended_until remains active until restored.
 */
router.patch(
  "/admin/users/:id/status",
  async (req, res): Promise<void> => {
    const adminUsername = verifyAdminToken(req);

    if (!adminUsername) {
      res.status(401).json({
        error: "Admin sign-in required.",
      });
      return;
    }

    const body = req.body as {
      status?: unknown;
      reason?: unknown;
      suspended_until?: unknown;
    };

    if (!body || !isAccountStatus(body.status)) {
      res.status(400).json({
        error: "Choose a valid account status.",
      });
      return;
    }

    const status = body.status;

    const reason =
      typeof body.reason === "string"
        ? body.reason.trim().slice(0, 500)
        : "";

    let suspendedUntil: Date | null = null;

    if (status === "suspended" && body.suspended_until != null) {
      if (typeof body.suspended_until !== "string") {
        res.status(400).json({
          error: "Enter a valid suspension expiry date.",
        });
        return;
      }

      const parsedDate = new Date(body.suspended_until);

      if (
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.getTime() <= Date.now()
      ) {
        res.status(400).json({
          error: "Suspension expiry must be a future date.",
        });
        return;
      }

      suspendedUntil = parsedDate;
    }

    const db = await getMongoDb();

    if (!db) {
      res.status(503).json({
        error: "Service temporarily unavailable.",
      });
      return;
    }

    const userId = req.params.id;

    const existingUser = await db.collection("users").findOne(
      { id: userId },
      {
        projection: {
          id: 1,
          account_status: 1,
          username: 1,
          is_admin: 1,
        },
      },
    );

    if (!existingUser) {
      res.status(404).json({
        error: "User not found.",
      });
      return;
    }

    if (existingUser.is_admin) {
      res.status(403).json({
        error: "Administrator accounts cannot be moderated here.",
      });
      return;
    }

    const previousStatus = existingUser.account_status ?? "active";
    const timestamp = new Date();

    const updateFields: Record<string, unknown> = {
      account_status: status,
      updated_at: timestamp,
    };

    if (status === "suspended") {
      updateFields.suspended_until = suspendedUntil;
      updateFields.suspension_reason = reason || null;
    } else {
      updateFields.suspended_until = null;
      updateFields.suspension_reason = null;
    }

    await db.collection("users").updateOne(
      { id: userId },
      {
        $set: updateFields,
      },
    );

    const action =
      status === "active"
        ? "account_restored"
        : status === "suspended"
          ? "account_suspended"
          : "account_banned";

    await writeAdminAuditLog(db, {
      admin_username: adminUsername,
      action,
      target_user_id: userId,
      details: {
        previous_status: previousStatus,
        new_status: status,
        reason: reason || null,
        suspended_until: suspendedUntil,
      },
    });

    res.json({
      success: true,
      user_id: userId,
      account_status: status,
      suspended_until: suspendedUntil,
      suspension_reason: status === "suspended" ? reason || null : null,
    });
  },
);

// -----------------------------------------------------------------------------
// Admin audit logs
// -----------------------------------------------------------------------------

/**
 * GET /admin/audit-logs
 *
 * Optional query parameters:
 * - page: Page number (defaults to 1).
 * - limit: Results per page (defaults to 20, maximum 100).
 * - action: Filter by audit action.
 * - target_user_id: Filter by affected user.
 *
 * Results are returned newest first.
 */
router.get("/admin/audit-logs", async (req, res): Promise<void> => {
  const adminUsername = verifyAdminToken(req);

  if (!adminUsername) {
    res.status(401).json({
      error: "Admin sign-in required.",
    });
    return;
  }

  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({
      error: "Service temporarily unavailable.",
    });
    return;
  }

  const parsePositiveInteger = (
    value: unknown,
    fallback: number,
    maximum?: number,
  ): number => {
    if (typeof value !== "string" || !/^\d+$/.test(value)) {
      return fallback;
    }

    const parsed = Number(value);

    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      return fallback;
    }

    return maximum ? Math.min(parsed, maximum) : parsed;
  };

  const page = parsePositiveInteger(req.query.page, 1);
  const limit = parsePositiveInteger(req.query.limit, 20, 100);
  const skip = (page - 1) * limit;

  const action =
    typeof req.query.action === "string"
      ? req.query.action.trim().slice(0, 100)
      : "";

  const targetUserId =
    typeof req.query.target_user_id === "string"
      ? req.query.target_user_id.trim().slice(0, 200)
      : "";

  const filter: Record<string, unknown> = {};

  if (action) {
    filter.action = action;
  }

  if (targetUserId) {
    filter.target_user_id = targetUserId;
  }

  const collection = db.collection("admin_audit_logs");

  const [logs, total] = await Promise.all([
    collection
      .find(filter)
      .sort({ created_at: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .project({
        _id: 0,
        id: 1,
        admin_username: 1,
        action: 1,
        target_user_id: 1,
        details: 1,
        created_at: 1,
      })
      .toArray(),
    collection.countDocuments(filter),
  ]);

  res.json({
    items: logs.map((log) => ({
      id: String(log.id ?? ""),
      admin_username: String(log.admin_username ?? ""),
      action: String(log.action ?? ""),
      target_user_id: log.target_user_id ?? null,
      details:
        log.details &&
        typeof log.details === "object" &&
        !Array.isArray(log.details)
          ? log.details
          : {},
      created_at: log.created_at ?? null,
    })),
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.ceil(total / limit),
    },
  });
});

// -----------------------------------------------------------------------------
// Admin notifications
// -----------------------------------------------------------------------------

router.post(
  "/admin/notifications",
  async (req, res): Promise<void> => {
    const adminUsername = verifyAdminToken(req);

    if (!adminUsername) {
      res.status(401).json({
        error: "Admin sign-in required.",
      });
      return;
    }

    const input = SendAdminNotificationBody.safeParse(req.body);

    if (!input.success) {
      res.status(400).json({
        error: input.error.message,
      });
      return;
    }

    const db = await getMongoDb();

    if (!db) {
      res.status(503).json({
        error: "Service temporarily unavailable.",
      });
      return;
    }

    const recipients =
      input.data.audience === "all"
        ? await db
            .collection("users")
            .find({}, { projection: { id: 1 } })
            .toArray()
        : input.data.recipient_id
          ? [
              await db.collection("users").findOne(
                { id: input.data.recipient_id },
                { projection: { id: 1 } },
              ),
            ].filter(Boolean)
          : [];

    if (
      input.data.audience === "user" &&
      recipients.length === 0
    ) {
      res.status(input.data.recipient_id ? 404 : 400).json({
        error: input.data.recipient_id
          ? "User not found."
          : "Choose a recipient.",
      });
      return;
    }

    const timestamp = new Date();

    const notifications = recipients.map((recipient) => ({
      id: randomUUID(),
      recipient_id: String(recipient!.id),
      type: input.data.type,
      title: input.data.title.trim(),
      content: input.data.content.trim(),
      allow_replies: input.data.allow_replies,
      read: false,
      created_at: timestamp,
      updated_at: timestamp,
    }));

    if (notifications.length) {
      await db.collection("notifications").insertMany(notifications);
    }

    await writeAdminAuditLog(db, {
      admin_username: adminUsername,
      action: "notifications_sent",
      details: {
        audience: input.data.audience,
        recipient_id: input.data.recipient_id ?? null,
        recipient_count: notifications.length,
        notification_type: input.data.type,
        title: input.data.title.trim(),
      },
    });

    res.status(201).json({
      sent: notifications.length,
    });
  },
);

export default router;
