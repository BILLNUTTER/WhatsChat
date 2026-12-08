
import { Router, type IRouter, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { getMongoDb } from "../lib/mongo";
import {
  readSessionUserId,
  requireActiveUser,
} from "../lib/session";
import { verifyAdminToken } from "./admin";

const router: IRouter = Router();

const MAX_REASON_LENGTH = 2000;
const MAX_ADMIN_NOTE_LENGTH = 2000;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const MAX_MESSAGE_EVIDENCE = 100;
const MAX_STATUS_EVIDENCE = 50;

const reportStatuses = [
  "pending",
  "reviewing",
  "resolved",
  "dismissed",
] as const;

type ReportStatus = (typeof reportStatuses)[number];

function isReportStatus(value: unknown): value is ReportStatus {
  return (
    typeof value === "string" &&
    reportStatuses.includes(value as ReportStatus)
  );
}

function getPositiveInteger(
  value: unknown,
  fallback: number,
  maximum: number,
): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 1) {
    return fallback;
  }

  return Math.min(parsed, maximum);
}

function getRouteParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function getAdminUsername(req: Request): string | null {
  return verifyAdminToken(req);
}

function sendSignInRequired(res: Response): void {
  res.status(401).json({
    error: "Sign-in required.",
  });
}

function sendAdminSignInRequired(res: Response): void {
  res.status(401).json({
    error: "Admin sign-in required.",
  });
}

async function writeReportAuditLog(
  db: Awaited<ReturnType<typeof getMongoDb>>,
  details: {
    admin_username: string;
    action: string;
    report_id: string;
    target_user_id?: string | null;
    details?: Record<string, unknown>;
  },
): Promise<void> {
  if (!db) return;

  await db.collection("admin_audit_logs").insertOne({
    id: randomUUID(),
    admin_username: details.admin_username,
    action: details.action,
    target_user_id: details.target_user_id ?? null,
    details: {
      report_id: details.report_id,
      ...(details.details ?? {}),
    },
    created_at: new Date(),
  });
}

/**
 * Submit a report.
 *
 * The reporter identity is always taken from the signed-in session.
 * A user cannot submit a report on behalf of another account.
 */
router.post(
  "/reports",
  requireActiveUser,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const reporterId = readSessionUserId(req);

      if (!reporterId) {
        sendSignInRequired(res);
        return;
      }

      const reportedUserId =
        typeof req.body?.reported_user_id === "string"
          ? req.body.reported_user_id.trim()
          : "";

      const reason =
        typeof req.body?.reason === "string"
          ? req.body.reason.trim()
          : "";

      if (!reportedUserId) {
        res.status(400).json({
          error: "Select a user to report.",
        });
        return;
      }

      if (!reason) {
        res.status(400).json({
          error: "Please explain why you are reporting this user.",
        });
        return;
      }

      if (reason.length > MAX_REASON_LENGTH) {
        res.status(400).json({
          error: `Your explanation must be ${MAX_REASON_LENGTH} characters or fewer.`,
        });
        return;
      }

      if (reportedUserId === reporterId) {
        res.status(400).json({
          error: "You cannot report your own account.",
        });
        return;
      }

      const db = await getMongoDb();

      if (!db) {
        res.status(503).json({
          error: "Unable to submit your report right now.",
        });
        return;
      }

      const [reporter, reportedUser] = await Promise.all([
        db.collection("users").findOne(
          { id: reporterId },
          {
            projection: {
              id: 1,
              name: 1,
              username: 1,
            },
          },
        ),
        db.collection("users").findOne(
          { id: reportedUserId },
          {
            projection: {
              id: 1,
              name: 1,
              username: 1,
            },
          },
        ),
      ]);

      if (!reporter) {
        sendSignInRequired(res);
        return;
      }

      if (!reportedUser) {
        res.status(404).json({
          error: "That user could not be found.",
        });
        return;
      }

      const now = new Date();
      const reportId = randomUUID();

      const report = {
        id: reportId,
        reporter_id: reporterId,
        reported_user_id: reportedUserId,
        reason,
        status: "pending" as ReportStatus,
        admin_note: null as string | null,
        reviewed_by: null as string | null,
        reviewed_at: null as Date | null,
        created_at: now,
        updated_at: now,
      };

      await db.collection("user_reports").insertOne(report);

      res.status(201).json({
        message: "Your report has been submitted.",
        report: {
          id: report.id,
          reported_user_id: report.reported_user_id,
          reason: report.reason,
          status: report.status,
          created_at: report.created_at,
        },
      });
    } catch (error) {
      console.error("REPORT_CREATE_FAILED", error);

      res.status(500).json({
        error: "Unable to submit your report right now.",
      });
    }
  },
);

/**
 * List submitted reports.
 * Admin access only.
 */
router.get(
  "/admin/reports",
  async (req: Request, res: Response): Promise<void> => {
    const adminUsername = getAdminUsername(req);

    if (!adminUsername) {
      sendAdminSignInRequired(res);
      return;
    }

    try {
      const db = await getMongoDb();

      if (!db) {
        res.status(503).json({
          error: "Unable to load reports right now.",
        });
        return;
      }

      const page = getPositiveInteger(req.query.page, 1, 1000000);
      const limit = getPositiveInteger(
        req.query.limit,
        DEFAULT_PAGE_SIZE,
        MAX_PAGE_SIZE,
      );

      const status =
        typeof req.query.status === "string"
          ? req.query.status
          : undefined;

      if (status && !isReportStatus(status)) {
        res.status(400).json({
          error: "Invalid report status.",
        });
        return;
      }

      const filter = status ? { status } : {};

      const [reports, total] = await Promise.all([
        db
          .collection("user_reports")
          .find(filter)
          .sort({ created_at: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .toArray(),
        db.collection("user_reports").countDocuments(filter),
      ]);

      const userIds = [
        ...new Set(
          reports.flatMap((report) => [
            String(report.reporter_id),
            String(report.reported_user_id),
          ]),
        ),
      ];

      const users = userIds.length
        ? await db
            .collection("users")
            .find(
              { id: { $in: userIds } },
              {
                projection: {
                  id: 1,
                  name: 1,
                  username: 1,
                  profile_picture: 1,
                  account_status: 1,
                },
              },
            )
            .toArray()
        : [];

      const usersById = new Map(
        users.map((user) => [String(user.id), user]),
      );

      const items = reports.map((report) => {
        const reporter = usersById.get(String(report.reporter_id));
        const reportedUser = usersById.get(
          String(report.reported_user_id),
        );

        return {
          id: report.id,
          reporter: reporter
            ? {
                id: reporter.id,
                name: reporter.name ?? null,
                username: reporter.username ?? null,
                profile_picture: reporter.profile_picture ?? null,
              }
            : null,
          reported_user: reportedUser
            ? {
                id: reportedUser.id,
                name: reportedUser.name ?? null,
                username: reportedUser.username ?? null,
                profile_picture: reportedUser.profile_picture ?? null,
                account_status: reportedUser.account_status ?? "active",
              }
            : null,
          reason: report.reason,
          status: report.status,
          admin_note: report.admin_note ?? null,
          reviewed_by: report.reviewed_by ?? null,
          reviewed_at: report.reviewed_at ?? null,
          created_at: report.created_at,
          updated_at: report.updated_at,
        };
      });

      res.json({
        items,
        pagination: {
          page,
          limit,
          total,
          total_pages: Math.ceil(total / limit),
        },
      });
    } catch (error) {
      console.error("ADMIN_REPORTS_LIST_FAILED", error);

      res.status(500).json({
        error: "Unable to load reports right now.",
      });
    }
  },
);

/**
 * View one report and its related evidence.
 * Admin access only.
 */
router.get(
  "/admin/reports/:id",
  async (req: Request, res: Response): Promise<void> => {
    const adminUsername = getAdminUsername(req);

    if (!adminUsername) {
      sendAdminSignInRequired(res);
      return;
    }

    try {
      const db = await getMongoDb();

      if (!db) {
        res.status(503).json({
          error: "Unable to load this report right now.",
        });
        return;
      }

      const reportId = getRouteParam(req.params.id);

      if (!reportId) {
        res.status(400).json({
          error: "Invalid report ID.",
        });
        return;
      }

      const report = await db.collection("user_reports").findOne({
        id: reportId,
      });

      if (!report) {
        res.status(404).json({
          error: "Report not found.",
        });
        return;
      }

      const reporterId = String(report.reporter_id);
      const reportedUserId = String(report.reported_user_id);

      const [reporter, reportedUser] = await Promise.all([
        db.collection("users").findOne(
          { id: reporterId },
          {
            projection: {
              id: 1,
              name: 1,
              username: 1,
              profile_picture: 1,
              email: 1,
              phone: 1,
              phone_number: 1,
              account_status: 1,
              created_at: 1,
              last_seen: 1,
            },
          },
        ),
        db.collection("users").findOne(
          { id: reportedUserId },
          {
            projection: {
              id: 1,
              name: 1,
              username: 1,
              profile_picture: 1,
              email: 1,
              phone: 1,
              phone_number: 1,
              account_status: 1,
              created_at: 1,
              last_seen: 1,
              bio: 1,
              about: 1,
            },
          },
        ),
      ]);

      // Only inspect conversations shared by the reporter and
      // reported user. This avoids exposing unrelated conversations.
      const conversations = await db
        .collection("conversations")
        .find(
          {
            participants: {
              $all: [reporterId, reportedUserId],
            },
          },
          {
            projection: {
              id: 1,
              participants: 1,
              is_group: 1,
              group_name: 1,
            },
          },
        )
        .toArray();

      const conversationIds = conversations
        .map((conversation) => conversation.id)
        .filter(
          (id): id is string =>
            typeof id === "string" && id.length > 0,
        );

      const evidenceSince = new Date(
        Date.now() - 72 * 60 * 60 * 1000,
      );

      const messages = conversationIds.length
        ? await db
            .collection("messages")
            .find({
              conversation_id: { $in: conversationIds },
              created_at: { $gte: evidenceSince },
              $or: [
                { expires_at: { $gt: new Date() } },
                { expires_at: { $exists: false } },
              ],
            })
            .sort({ created_at: -1 })
            .limit(MAX_MESSAGE_EVIDENCE)
            .toArray()
        : [];

      const messageSenderIds = [
        ...new Set(
          messages
            .map((message) => message.sender_id)
            .filter(
              (id): id is string =>
                typeof id === "string" && id.length > 0,
            ),
        ),
      ];

      const messageSenders = messageSenderIds.length
        ? await db
            .collection("users")
            .find(
              { id: { $in: messageSenderIds } },
              {
                projection: {
                  id: 1,
                  name: 1,
                  username: 1,
                },
              },
            )
            .toArray()
        : [];

      const senderNames = new Map(
        messageSenders.map((user) => [
          String(user.id),
          user.name ?? user.username ?? "Unknown user",
        ]),
      );

      const recentMessages = messages
        .slice()
        .reverse()
        .map((message) => ({
          id: message.id,
          conversation_id: message.conversation_id,
          sender_id: message.sender_id,
          sender_name:
            senderNames.get(String(message.sender_id)) ??
            "Unknown user",
          content: message.content ?? null,
          is_system: Boolean(message.is_system),
          is_edited: Boolean(message.is_edited),
          media_type: message.media_type ?? null,
          media_name: message.media_name ?? null,
          created_at: message.created_at,
          expires_at: message.expires_at ?? null,
        }));

      // Status evidence is restricted to the reported user's
      // currently active statuses.
      const now = new Date();

      const statuses = await db
        .collection("statuses")
        .find({
          user_id: reportedUserId,
          expires_at: { $gt: now },
        })
        .sort({ created_at: -1 })
        .limit(MAX_STATUS_EVIDENCE)
        .toArray();

      const recentStatuses = statuses.map((status) => ({
        id: status.id,
        user_id: status.user_id,
        type: status.type,
        text: status.text ?? null,
        media_id: status.media_id ?? null,
        created_at: status.created_at,
        expires_at: status.expires_at,
      }));

      res.json({
        report: {
          id: report.id,
          reporter_id: report.reporter_id,
          reported_user_id: report.reported_user_id,
          reason: report.reason,
          status: report.status,
          admin_note: report.admin_note ?? null,
          reviewed_by: report.reviewed_by ?? null,
          reviewed_at: report.reviewed_at ?? null,
          created_at: report.created_at,
          updated_at: report.updated_at,
        },
        reporter: reporter
          ? {
              id: reporter.id,
              name: reporter.name ?? null,
              username: reporter.username ?? null,
              profile_picture: reporter.profile_picture ?? null,
              email: reporter.email ?? null,
              phone:
                reporter.phone ??
                reporter.phone_number ??
                null,
              account_status:
                reporter.account_status ?? "active",
              created_at: reporter.created_at ?? null,
              last_seen: reporter.last_seen ?? null,
            }
          : null,
        reported_user: reportedUser
          ? {
              id: reportedUser.id,
              name: reportedUser.name ?? null,
              username: reportedUser.username ?? null,
              profile_picture:
                reportedUser.profile_picture ?? null,
              email: reportedUser.email ?? null,
              phone:
                reportedUser.phone ??
                reportedUser.phone_number ??
                null,
              account_status:
                reportedUser.account_status ?? "active",
              created_at: reportedUser.created_at ?? null,
              last_seen: reportedUser.last_seen ?? null,
              bio:
                reportedUser.bio ??
                reportedUser.about ??
                null,
            }
          : null,
        conversations: conversations.map((conversation) => ({
          id: conversation.id,
          is_group: Boolean(conversation.is_group),
          group_name: conversation.group_name ?? null,
        })),
        recent_messages: recentMessages,
        recent_statuses: recentStatuses,
      });
    } catch (error) {
      console.error("ADMIN_REPORT_DETAIL_FAILED", error);

      res.status(500).json({
        error: "Unable to load this report right now.",
      });
    }
  },
);

/**
 * Update a report's review status or admin note.
 * Admin access only.
 */
router.patch(
  "/admin/reports/:id",
  async (req: Request, res: Response): Promise<void> => {
    const adminUsername = getAdminUsername(req);

    if (!adminUsername) {
      sendAdminSignInRequired(res);
      return;
    }

    try {
      const db = await getMongoDb();

      if (!db) {
        res.status(503).json({
          error: "Unable to update this report right now.",
        });
        return;
      }

      const reportId = getRouteParam(req.params.id);

      if (!reportId) {
        res.status(400).json({
          error: "Invalid report ID.",
        });
        return;
      }

      const status = req.body?.status;
      const hasAdminNote = Object.prototype.hasOwnProperty.call(
        req.body ?? {},
        "admin_note",
      );

      const adminNote =
        typeof req.body?.admin_note === "string"
          ? req.body.admin_note.trim()
          : "";

      if (!isReportStatus(status)) {
        res.status(400).json({
          error: "Choose a valid report status.",
        });
        return;
      }

      if (
        hasAdminNote &&
        (typeof req.body.admin_note !== "string" ||
          adminNote.length > MAX_ADMIN_NOTE_LENGTH)
      ) {
        res.status(400).json({
          error: `The review note must be ${MAX_ADMIN_NOTE_LENGTH} characters or fewer.`,
        });
        return;
      }

      const existingReport = await db
        .collection("user_reports")
        .findOne({ id: reportId });

      if (!existingReport) {
        res.status(404).json({
          error: "Report not found.",
        });
        return;
      }

      const now = new Date();

      const update: Record<string, unknown> = {
        status,
        updated_at: now,
        reviewed_by: adminUsername,
        reviewed_at: now,
      };

      if (hasAdminNote) {
        update.admin_note = adminNote || null;
      }

      await db.collection("user_reports").updateOne(
        { id: reportId },
        {
          $set: update,
        },
      );

      await writeReportAuditLog(db, {
        admin_username: adminUsername,
        action: "REPORT_STATUS_UPDATED",
        report_id: reportId,
        target_user_id: String(existingReport.reported_user_id),
        details: {
          previous_status: existingReport.status ?? "pending",
          new_status: status,
          admin_note_updated: hasAdminNote,
        },
      });

      res.json({
        message: "Report updated.",
        report: {
          id: reportId,
          status,
          admin_note: hasAdminNote
            ? adminNote || null
            : existingReport.admin_note ?? null,
          reviewed_by: adminUsername,
          reviewed_at: now,
          updated_at: now,
        },
      });
    } catch (error) {
      console.error("ADMIN_REPORT_UPDATE_FAILED", error);

      res.status(500).json({
        error: "Unable to update this report right now.",
      });
    }
  },
);

export default router;
