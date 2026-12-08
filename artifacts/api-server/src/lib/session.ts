
import {
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import type {
  NextFunction,
  Request,
  Response,
} from "express";
import { getMongoDb } from "./mongo";

const sessionSecret = process.env.SESSION_SECRET;

type SessionRequest = {
  headers: {
    authorization?: string | string[];
  };
};

type AccountStatus = "active" | "suspended" | "banned";

export function readSessionUserId(
  request: SessionRequest,
): string | null {
  if (!sessionSecret) return null;

  const authorization = Array.isArray(
    request.headers.authorization,
  )
    ? request.headers.authorization[0]
    : request.headers.authorization;

  const token = authorization?.replace(/^Bearer\s+/i, "");

  if (!token) return null;

  const [payload, signature] = token.split(".");

  if (!payload || !signature) return null;

  const expected = createHmac("sha256", sessionSecret)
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
      exp?: number;
    };

    return decoded.sub &&
      decoded.exp &&
      decoded.exp > Math.floor(Date.now() / 1000)
      ? decoded.sub
      : null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a signed-in user is allowed to access
 * protected application routes.
 *
 * Existing accounts without account_status are treated as active.
 * Suspensions automatically expire when suspended_until passes.
 * Banned accounts remain blocked until an administrator changes
 * their account status.
 */
export async function requireActiveUser(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const userId = readSessionUserId(req);

  // Existing route handlers remain responsible for unauthenticated
  // requests and their normal sign-in responses.
  if (!userId) {
    next();
    return;
  }

  try {
    const db = await getMongoDb();

    if (!db) {
      res.status(503).json({
        error: "Unable to verify account access.",
      });
      return;
    }

    const user = await db.collection("users").findOne(
      { id: userId },
      {
        projection: {
          id: 1,
          account_status: 1,
          suspension_reason: 1,
          suspended_until: 1,
        },
      },
    );

    if (!user) {
      res.status(401).json({
        error: "Sign-in required.",
      });
      return;
    }

    const accountStatus = String(
      user.account_status ?? "active",
    ) as AccountStatus;

    if (accountStatus === "banned") {
      res.status(403).json({
        error: "Your account has been banned.",
        code: "ACCOUNT_BANNED",
        reason:
          typeof user.suspension_reason === "string"
            ? user.suspension_reason
            : null,
      });
      return;
    }

    if (accountStatus === "suspended") {
      const expiryValue = user.suspended_until;

      const suspendedUntil = expiryValue
        ? expiryValue instanceof Date
          ? expiryValue
          : new Date(String(expiryValue))
        : null;

      const hasValidExpiry =
        suspendedUntil !== null &&
        !Number.isNaN(suspendedUntil.getTime());

      const suspensionExpired =
        hasValidExpiry &&
        suspendedUntil.getTime() <= Date.now();

      if (!suspensionExpired) {
        res.status(403).json({
          error: "Your account is temporarily suspended.",
          code: "ACCOUNT_SUSPENDED",
          reason:
            typeof user.suspension_reason === "string"
              ? user.suspension_reason
              : null,
          suspended_until: hasValidExpiry
            ? suspendedUntil.toISOString()
            : null,
        });
        return;
      }
    }

    // Unknown account statuses are rejected rather than
    // accidentally granting access.
    if (
      accountStatus !== "active" &&
      accountStatus !== "suspended" &&
      accountStatus !== "banned"
    ) {
      res.status(403).json({
        error: "Your account access is restricted.",
        code: "ACCOUNT_RESTRICTED",
      });
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
}
