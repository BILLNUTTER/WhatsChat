
import { Router, type IRouter } from "express";
import { randomUUID } from "node:crypto";
import { GridFSBucket, ObjectId, type Document } from "mongodb";
import {
  GetPublicProfileByUsernameResponse,
  GetUnreadMessageCountsResponse,
} from "@workspace/api-zod";
import {
  asDate,
  cleanDocument,
  getMongoDb,
  getStorageMode,
  publicUser,
} from "../lib/mongo";
import {
  readSessionUserId,
  requireActiveUser,
} from "../lib/session";
import { deleteImageFromImageKit } from "../lib/imagekit";

const router: IRouter = Router();

/*
 * Enforce account moderation on protected routes.
 *
 * Public profile routes remain accessible.
 * Account deletion remains accessible after email verification.
 * Unauthenticated requests continue to the existing route handlers.
 */
router.use((req, res, next) => {
  const method = req.method.toUpperCase();
  const path = req.path;

  const isPublicRoute =
    method === "GET" &&
    (
      path === "/storage-health" ||
      path === "/users" ||
      /^\/users\/[^/]+$/.test(path) ||
      /^\/users\/by-username\/[^/]+$/.test(path)
    );

  const isAccountDeletion =
    method === "DELETE" &&
    /^\/users\/[^/]+$/.test(path);

  if (isPublicRoute || isAccountDeletion) {
    next();
    return;
  }

  return requireActiveUser(req, res, next);
});

const MESSAGE_LIFETIME_MS = 72 * 60 * 60 * 1000;
const MEDIA_READ_LIFETIME_MS = 12 * 60 * 60 * 1000;
const MAX_MEDIA_SIZE = 25 * 1024 * 1024;

type Database = NonNullable<Awaited<ReturnType<typeof getMongoDb>>>;

const now = () => new Date();
const iso = (value: unknown) => asDate(value).toISOString();

const phoneNumberPattern = /(?:\+?\d[\d\s().-]{5,}\d)/g;

function containsPhoneNumber(content: string) {
  return [...content.matchAll(phoneNumberPattern)].some(
    (match) => match[0].replace(/\D/g, "").length >= 7,
  );
}

function userShape(input: Record<string, unknown>, id: string) {
  const timestamp = iso(input.created_at ?? now());

  return {
    id,
    name: String(input.name ?? ""),
    username: String(input.username ?? ""),
    email: String(input.email ?? "").toLowerCase(),
    phone: String(input.phone ?? ""),
    profile_picture: (input.profile_picture as string | null) ?? null,
    cover_photo: (input.cover_photo as string | null) ?? null,
    is_admin: Boolean(input.is_admin ?? false),
    status: (input.status as string | null) ?? null,
    last_seen: iso(input.last_seen ?? now()),
    friends: Array.isArray(input.friends) ? input.friends.map(String) : [],
    friend_requests: Array.isArray(input.friend_requests)
      ? input.friend_requests.map(String)
      : [],
    sent_requests: Array.isArray(input.sent_requests)
      ? input.sent_requests.map(String)
      : [],
    created_at: timestamp,
    updated_at: iso(input.updated_at ?? timestamp),
    is_verified: Boolean(input.is_verified ?? false),
  };
}

function getMediaBucket(db: Database) {
  return new GridFSBucket(db, { bucketName: "media" });
}

async function deleteGridFsMedia(
  db: Database,
  mediaId: unknown,
): Promise<void> {
  const id = String(mediaId ?? "");

  if (!ObjectId.isValid(id)) return;

  const bucket = getMediaBucket(db);

  try {
    await bucket.delete(new ObjectId(id));
  } catch (error) {
    console.warn("Could not remove attachment", error);
  }
}

async function deleteImageKitMedia(
  db: Database,
  mediaId: unknown,
): Promise<void> {
  const id = String(mediaId ?? "");

  if (!id) return;

  const asset = await db.collection("media_assets").findOne({
    media_id: id,
    provider: "imagekit",
  });

  if (!asset) return;

  try {
    await deleteImageFromImageKit(String(asset.file_id));

    await db.collection("media_assets").deleteOne({
      media_id: id,
      file_id: asset.file_id,
    });
  } catch (error) {
    console.error("Could not remove ImageKit attachment:", error);
  }
}

async function deleteMedia(
  db: Database,
  mediaId: unknown,
): Promise<void> {
  const id = String(mediaId ?? "");

  if (!id) return;

  const asset = await db.collection("media_assets").findOne({
    media_id: id,
    provider: "imagekit",
  });

  if (asset) {
    await deleteImageKitMedia(db, id);
    return;
  }

  await deleteGridFsMedia(db, id);
}

async function deleteMessagesAndMedia(
  db: Database,
  filter: Document,
): Promise<void> {
  const messages = await db
    .collection("messages")
    .find(filter)
    .project({ id: 1, media_id: 1 })
    .toArray();

  for (const message of messages) {
    if (message.media_id) {
      await deleteMedia(db, message.media_id);
    }
  }

  if (messages.length > 0) {
    const messageIds = messages.map((message) => String(message.id));

    await db.collection("messages").deleteMany({
      id: { $in: messageIds },
    });

    await db.collection("user_deleted_messages").deleteMany({
      message_id: { $in: messageIds },
    });
  }
}

async function getAuthorizedConversation(
  db: Database,
  conversationId: string,
  userId: string,
) {
  return db.collection("conversations").findOne({
    id: conversationId,
    participants: userId,
  });
}

/*
 * Save a per-user hidden-message record.
 * This does not delete the actual message.
 */
async function hideMessageForUser(
  db: Database,
  userId: string,
  messageId: string,
  conversationId: string,
) {
  await db.collection("user_deleted_messages").updateOne(
    {
      user_id: userId,
      message_id: messageId,
    },
    {
      $setOnInsert: {
        user_id: userId,
        message_id: messageId,
        conversation_id: conversationId,
        deleted_at: now(),
      },
    },
    { upsert: true },
  );
}

/*
 * Storage health.
 */
router.get("/storage-health", async (_req, res) => {
  const mode = await getStorageMode();

  res.json({
    mode,
    available: Boolean(await getMongoDb()),
  });
});

/*
 * User routes.
 */
router.get("/users/:id", async (req, res) => {
  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const user = await db.collection("users").findOne({
    id: req.params.id,
  });

  return res.json(publicUser(user));
});

router.get("/users/by-username/:username", async (req, res): Promise<void> => {
  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({ error: "MongoDB unavailable" });
    return;
  }

  const username = String(req.params.username ?? "").trim().toLowerCase();

  const user = await db.collection("users").findOne({ username });

  if (!user) {
    res.status(404).json({ error: "Profile not found." });
    return;
  }

  const safe = publicUser(user);

  res.json(
    GetPublicProfileByUsernameResponse.parse({
      ...safe,
      last_seen: safe?.last_seen ?? user.created_at ?? now(),
      created_at: user.created_at ?? now(),
    }),
  );
});

router.get("/users", async (req, res) => {
  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const ids =
    typeof req.query.ids === "string"
      ? req.query.ids.split(",").filter(Boolean)
      : [];

  const query =
    typeof req.query.q === "string" ? req.query.q.trim() : "";

  const exclude =
    typeof req.query.exclude === "string"
      ? req.query.exclude.split(",").filter(Boolean)
      : [];

  const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const filter: Document = {};

  if (ids.length) {
    filter.id = { $in: ids };
  }

  if (exclude.length) {
    filter.id = {
      ...(filter.id ?? {}),
      $nin: exclude,
    };
  }

  if (query.length > 0) {
    filter.$or = [
      { name: { $regex: escapedQuery, $options: "i" } },
      { username: { $regex: escapedQuery, $options: "i" } },
    ];
  }

  const users = await db
    .collection("users")
    .find(filter)
    .sort({ name: 1 })
    .limit(query ? 200 : 60)
    .toArray();

  return res.json(users.map(publicUser));
});

router.post("/users", async (req, res) => {
  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const input = req.body as Record<string, unknown>;
  const id = String(input.id ?? randomUUID());

  const duplicate = await db.collection("users").findOne({
    $or: [
      { id },
      { email: String(input.email ?? "").toLowerCase() },
      { username: String(input.username ?? "").toLowerCase() },
      { phone: String(input.phone ?? "") },
    ],
  });

  if (duplicate && duplicate.id !== id) {
    return res.status(409).json({
      error: "Email, phone, or username already taken.",
    });
  }

  const user = userShape(input, id);

  await db.collection("users").replaceOne(
    { id },
    user,
    { upsert: true },
  );

  return res.status(201).json(publicUser(user));
});

router.patch("/users/:id", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId || userId !== req.params.id) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const input = req.body as Record<string, unknown>;
  const update: Record<string, unknown> = {};

  for (const field of [
    "name",
    "username",
    "status",
    "profile_picture",
    "cover_photo",
    "last_seen",
  ]) {
    if (field in input) {
      update[field] = input[field];
    }
  }

  if ("username" in update) {
    const username = String(update.username ?? "").trim().toLowerCase();

    if (!/^[a-z0-9_]{3,}$/.test(username)) {
      return res.status(400).json({
        error:
          "Username must be at least 3 characters and use lowercase letters, numbers, or underscores.",
      });
    }

    const duplicate = await db.collection("users").findOne({
      username,
      id: { $ne: req.params.id },
    });

    if (duplicate) {
      return res.status(409).json({
        error: "That username is already taken.",
      });
    }

    update.username = username;
  }

  if ("status" in update && String(update.status ?? "").length > 140) {
    return res.status(400).json({
      error: "Status must be 140 characters or fewer.",
    });
  }

  update.updated_at = now();

  await db.collection("users").updateOne(
    { id: req.params.id },
    { $set: update },
    { upsert: false },
  );

  return res.json(
    publicUser(
      await db.collection("users").findOne({ id: req.params.id }),
    ),
  );
});

/*
 * Permanently delete the signed-in user's account.
 * A successful email verification must first create an authorization
 * document in account_deletion_authorizations.
 */
router.delete("/users/:id", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId || userId !== req.params.id) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const authorization = await db
    .collection("account_deletion_authorizations")
    .deleteOne({
      user_id: userId,
      expires_at: { $gt: now() },
    });

  if (authorization.deletedCount !== 1) {
    return res.status(403).json({
      error: "Please verify your email before deleting your account.",
    });
  }

  const conversations = await db
    .collection("conversations")
    .find({ participants: userId })
    .toArray();

  const deletedConversationIds: string[] = [];

  for (const conversation of conversations) {
    const participants = (conversation.participants as string[]).filter(
      (id) => id !== userId,
    );

    if (participants.length === 0) {
      deletedConversationIds.push(String(conversation.id));

      await db.collection("conversations").deleteOne({
        id: conversation.id,
      });
    } else {
      await db.collection("conversations").updateOne(
        { id: conversation.id },
        {
          $set: {
            participants,
            updated_at: now(),
          },
        },
      );
    }
  }

  await deleteMessagesAndMedia(db, {
    $or: [
      { sender_id: userId },
      ...(deletedConversationIds.length > 0
        ? [{ conversation_id: { $in: deletedConversationIds } }]
        : []),
    ],
  });

  await db.collection("user_deleted_messages").deleteMany({
    user_id: userId,
  });

  await db.collection("users").deleteOne({ id: userId });

  return res.status(204).send();
});

/*
 * Get conversations belonging to the signed-in user.
 * ?archived=true returns archived conversations.
 * The default returns active conversations.
 */
router.get("/conversations", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  if (
    typeof req.query.userId === "string" &&
    req.query.userId !== userId
  ) {
    return res.status(403).json({ error: "Chat access denied." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const archivedOnly = req.query.archived === "true";
  const cutoff = new Date(Date.now() - MESSAGE_LIFETIME_MS);
  const cutoffIso = cutoff.toISOString();

  const conversations = await db
    .collection("conversations")
    .find({
      participants: userId,
      deleted_by: { $nin: [userId] },
      ...(archivedOnly
        ? { archived_by: userId }
        : { archived_by: { $nin: [userId] } }),
      $or: [
        { updated_at: { $gt: cutoff } },
        { updated_at: { $gt: cutoffIso } },
        { last_message_at: { $gt: cutoff } },
        { last_message_at: { $gt: cutoffIso } },
      ],
    })
    .sort({ last_message_at: -1, updated_at: -1 })
    .toArray();

  return res.json(conversations.map(cleanDocument));
});

/*
 * Create a conversation.
 */
router.post("/conversations", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const input = req.body as Record<string, unknown>;

  const participants = Array.isArray(input.participants)
    ? [...new Set(input.participants.map(String))]
    : [];

  if (!participants.includes(userId)) {
    return res.status(403).json({ error: "Chat access denied." });
  }

  const conversation = {
    id: String(input.id ?? randomUUID()),
    participants,
    last_message: (input.last_message as string | null) ?? null,
    last_message_at: iso(input.last_message_at ?? now()),
    unread_by: Array.isArray(input.unread_by)
      ? input.unread_by.map(String)
      : [],
    archived_by: [] as string[],
    deleted_by: [] as string[],
    is_admin_chat: Boolean(input.is_admin_chat ?? false),
    is_group: Boolean(input.is_group ?? false),
    group_name: (input.group_name as string | null) ?? null,
    group_photo: (input.group_photo as string | null) ?? null,
    admin_id: (input.admin_id as string | null) ?? null,
    invite_token: (input.invite_token as string | null) ?? null,
    created_at: iso(input.created_at ?? now()),
    updated_at: iso(input.updated_at ?? now()),
    disappearing_messages: input.disappearing_messages ?? null,
  };

  await db.collection("conversations").insertOne(conversation);

  return res.status(201).json(conversation);
});

/*
 * Update a conversation only when the signed-in user participates.
 * Per-user archive and deletion fields cannot be changed here.
 */
router.patch("/conversations/:id", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const conversation = await getAuthorizedConversation(
    db,
    req.params.id,
    userId,
  );

  if (!conversation) {
    return res.status(403).json({ error: "Chat access denied." });
  }

  const input = req.body as Record<string, unknown>;
  const update: Record<string, unknown> = {};

  for (const field of [
    "last_message",
    "last_message_at",
    "unread_by",
    "is_group",
    "group_name",
    "group_photo",
    "invite_token",
    "disappearing_messages",
  ]) {
    if (field in input) {
      update[field] = input[field];
    }
  }

  if ("unread_by" in update) {
    if (!Array.isArray(update.unread_by)) {
      return res.status(400).json({
        error: "Invalid conversation update.",
      });
    }

    update.unread_by = [
      ...new Set((update.unread_by as unknown[]).map(String)),
    ];
  }

  update.updated_at = now();

  await db.collection("conversations").updateOne(
    {
      id: req.params.id,
      participants: userId,
    },
    { $set: update },
  );

  return res.json(
    cleanDocument(
      await db.collection("conversations").findOne({
        id: req.params.id,
        participants: userId,
      }),
    ),
  );
});

/*
 * Archive a conversation for the signed-in user only.
 */
router.post("/conversations/:id/archive", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const result = await db.collection("conversations").updateOne(
    {
      id: req.params.id,
      participants: userId,
      deleted_by: { $nin: [userId] },
    },
    {
      $addToSet: { archived_by: userId },
      $set: { updated_at: now() },
    },
  );

  if (result.matchedCount === 0) {
    return res.status(404).json({ error: "Chat not found." });
  }

  return res.json({ success: true });
});

/*
 * Restore an archived conversation for the signed-in user only.
 */
router.post("/conversations/:id/unarchive", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const result = await db.collection("conversations").updateOne(
    {
      id: req.params.id,
      participants: userId,
      deleted_by: { $nin: [userId] },
    },
    {
      $pull: { archived_by: userId } as any,
      $set: { updated_at: now() },
    },
  );

  if (result.matchedCount === 0) {
    return res.status(404).json({ error: "Chat not found." });
  }

  return res.json({ success: true });
});

/*
 * Delete a conversation from the signed-in user's list only.
 * The conversation and messages remain available to other participants.
 */
router.delete("/conversations/:id", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const result = await db.collection("conversations").updateOne(
    {
      id: req.params.id,
      participants: userId,
      deleted_by: { $nin: [userId] },
    },
    {
      $addToSet: { deleted_by: userId },
      $pull: { archived_by: userId } as any,
      $set: { updated_at: now() },
    },
  );

  if (result.matchedCount === 0) {
    return res.status(404).json({ error: "Chat not found." });
  }

  await db.collection("user_deleted_messages").deleteMany({
    user_id: userId,
    conversation_id: req.params.id,
  });

  return res.status(204).send();
});

/*
 * Mark a conversation read or unread for the signed-in user.
 */
router.post("/conversations/:id/read-status", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const isRead = req.body?.read;

  if (typeof isRead !== "boolean") {
    return res.status(400).json({ error: "Invalid read status." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const conversation = await getAuthorizedConversation(
    db,
    req.params.id,
    userId,
  );

  if (!conversation) {
    return res.status(404).json({ error: "Chat not found." });
  }

  if (isRead) {
    await db.collection("conversations").updateOne(
      {
        id: req.params.id,
        participants: userId,
      },
      {
        $pull: { unread_by: userId } as any,
        $set: { updated_at: now() },
      },
    );

    const incomingMessages = await db
      .collection("messages")
      .find({
        conversation_id: req.params.id,
        sender_id: { $ne: userId },
        read_by: { $ne: userId },
      })
      .project({ id: 1 })
      .toArray();

    const messageIds = incomingMessages.map((message) =>
      String(message.id),
    );

    if (messageIds.length > 0) {
      await db.collection("messages").updateMany(
        { id: { $in: messageIds } },
        {
          $addToSet: { read_by: userId },
          $set: { updated_at: now().toISOString() },
        },
      );
    }
  } else {
    await db.collection("conversations").updateOne(
      {
        id: req.params.id,
        participants: userId,
      },
      {
        $addToSet: { unread_by: userId },
        $set: { updated_at: now() },
      },
    );
  }

  return res.json({
    success: true,
    read: isRead,
  });
});

/*
 * Clear chat for the signed-in user only.
 * Existing messages are hidden; future messages remain visible.
 */
router.post("/conversations/:id/clear", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const conversationId = String(req.params.id);

  const conversation = await getAuthorizedConversation(
    db,
    conversationId,
    userId,
  );

  if (!conversation) {
    return res.status(403).json({ error: "Chat access denied." });
  }

  const existingMessages = await db
    .collection("messages")
    .find({ conversation_id: conversationId })
    .project({ id: 1 })
    .toArray();

  let hiddenCount = 0;

  for (const message of existingMessages) {
    const messageId = String(message.id);

    if (!messageId) continue;

    const result = await db.collection("user_deleted_messages").updateOne(
      {
        user_id: userId,
        message_id: messageId,
      },
      {
        $setOnInsert: {
          user_id: userId,
          message_id: messageId,
          conversation_id: conversationId,
          deleted_at: now(),
        },
      },
      { upsert: true },
    );

    if (result.upsertedCount > 0) {
      hiddenCount += 1;
    }
  }

  return res.json({
    success: true,
    hidden_count: hiddenCount,
  });
});

/*
 * Unread message counts.
 */
router.get("/messages/unread-counts", async (req, res): Promise<void> => {
  const userId = readSessionUserId(req);

  if (!userId) {
    res.status(401).json({ error: "Sign-in required." });
    return;
  }

  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({ error: "MongoDB unavailable" });
    return;
  }

  const conversations = await db
    .collection("conversations")
    .find({
      participants: userId,
      deleted_by: { $nin: [userId] },
    })
    .project({ id: 1 })
    .toArray();

  const conversationIds = conversations.map((conversation) =>
    String(conversation.id),
  );

  if (conversationIds.length === 0) {
    res.json([]);
    return;
  }

  const counts = await db
    .collection("messages")
    .aggregate([
      {
        $match: {
          conversation_id: { $in: conversationIds },
          sender_id: { $ne: userId },
          read_by: { $nin: [userId] },
          $or: [
            { expires_at: { $gt: new Date() } },
            { expires_at: { $gt: new Date().toISOString() } },
            { expires_at: { $exists: false } },
            { expires_at: null },
          ],
        },
      },
      {
        $group: {
          _id: "$conversation_id",
          count: { $sum: 1 },
        },
      },
    ])
    .toArray();

  res.json(
    GetUnreadMessageCountsResponse.parse(
      counts.map((count) => ({
        conversation_id: String(count._id),
        count: Number(count.count),
      })),
    ),
  );
});

/*
 * Get messages for a conversation.
 */
router.get("/messages", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const conversationId = String(req.query.conversationId ?? "");

  const conversation = await getAuthorizedConversation(
    db,
    conversationId,
    userId,
  );

  if (
    !conversation ||
    (Array.isArray(conversation.deleted_by) &&
      conversation.deleted_by.includes(userId))
  ) {
    return res.status(403).json({ error: "Chat access denied." });
  }

  const hiddenRecords = await db
    .collection("user_deleted_messages")
    .find({
      user_id: userId,
      conversation_id: conversationId,
    })
    .project({ message_id: 1 })
    .toArray();

  const hiddenMessageIds = hiddenRecords.map((record) =>
    String(record.message_id),
  );

  const nowDate = new Date();
  const nowIso = nowDate.toISOString();

  const filter: Document = {
    conversation_id: conversationId,
    $or: [
      { expires_at: { $gt: nowDate } },
      { expires_at: { $gt: nowIso } },
      { expires_at: { $exists: false } },
    ],
  };

  if (hiddenMessageIds.length > 0) {
    filter.id = { $nin: hiddenMessageIds };
  }

  const messages = await db
    .collection("messages")
    .find(filter)
    .sort({ created_at: 1 })
    .toArray();

  return res.json(messages.map(cleanDocument));
});

/*
 * Hide one message for the signed-in user only.
 */
router.post("/messages/:id/hide", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const messageId = String(req.params.id);

  const message = await db.collection("messages").findOne({
    id: messageId,
  });

  if (!message) {
    return res.status(404).json({ error: "Message not found." });
  }

  const conversation = await getAuthorizedConversation(
    db,
    String(message.conversation_id),
    userId,
  );

  if (
    !conversation ||
    (Array.isArray(conversation.deleted_by) &&
      conversation.deleted_by.includes(userId))
  ) {
    return res.status(403).json({ error: "Chat access denied." });
  }

  await hideMessageForUser(
    db,
    userId,
    messageId,
    String(message.conversation_id),
  );

  return res.json({ success: true });
});

/*
 * Send a message.
 */
router.post("/messages", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const input = req.body as Record<string, unknown>;
  const conversationId = String(input.conversation_id ?? "");
  const content = input.content == null ? "" : String(input.content);

  if (!content.trim() && !input.media_id) {
    return res.status(400).json({ error: "Message not sent." });
  }

  if (containsPhoneNumber(content)) {
    return res.status(400).json({
      error: "Not Sent: this message data is not allowed in this app.",
    });
  }

  const conversation = await getAuthorizedConversation(
    db,
    conversationId,
    userId,
  );

  if (
    !conversation ||
    (Array.isArray(conversation.deleted_by) &&
      conversation.deleted_by.includes(userId))
  ) {
    return res.status(403).json({ error: "Chat access denied." });
  }

  const createdAt = now();
  const expiresAt = new Date(
    createdAt.getTime() + MESSAGE_LIFETIME_MS,
  );

  let mediaId: string | null = null;
  let mediaType: string | null = null;
  let mediaName: string | null = null;
  let mediaMimeType: string | null = null;
  let mediaSize: number | null = null;
  let imageKitAsset: Document | null = null;
  let gridFsFile: Document | null = null;

  if (input.media_id) {
    const candidateId = String(input.media_id);

    imageKitAsset = await db.collection("media_assets").findOne({
      media_id: candidateId,
      provider: "imagekit",
      owner_id: userId,
      conversation_id: conversationId,
    });

    if (imageKitAsset) {
      const size = Number(imageKitAsset.size);

      if (
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > MAX_MEDIA_SIZE
      ) {
        return res.status(400).json({
          error: "Invalid attachment size.",
        });
      }

      if (
        isNaN(new Date(imageKitAsset.expires_at).getTime()) ||
        new Date(imageKitAsset.expires_at).getTime() <= Date.now()
      ) {
        return res.status(400).json({
          error: "Attachment has expired.",
        });
      }

      mediaId = candidateId;
      mediaType = "image";
      mediaName = String(imageKitAsset.file_name ?? "attachment");
      mediaMimeType = String(
        imageKitAsset.mime_type ?? "image/jpeg",
      );
      mediaSize = size;
    } else {
      if (!ObjectId.isValid(candidateId)) {
        return res.status(400).json({
          error: "Invalid attachment.",
        });
      }

      const fileId = new ObjectId(candidateId);

      gridFsFile = await db.collection("media.files").findOne({
        _id: fileId,
        "metadata.owner_id": userId,
        "metadata.conversation_id": conversationId,
      });

      if (!gridFsFile) {
        return res.status(400).json({
          error: "Attachment not found.",
        });
      }

      const size = Number(gridFsFile.length);

      if (
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > MAX_MEDIA_SIZE
      ) {
        return res.status(400).json({
          error: "Invalid attachment size.",
        });
      }

      const mime = String(
        gridFsFile.metadata?.mime_type ??
          "application/octet-stream",
      );

      mediaId = candidateId;
      mediaType = String(
        gridFsFile.metadata?.media_type ?? "document",
      );
      mediaName = String(gridFsFile.filename ?? "attachment");
      mediaMimeType = mime;
      mediaSize = size;
    }
  }

  const message = {
    id: randomUUID(),
    conversation_id: conversationId,
    sender_id: userId,
    content: content.trim() || null,
    is_system: false,
    reply_to: (input.reply_to as string | null) ?? null,
    read_by: [userId],
    created_at: createdAt.toISOString(),
    updated_at: createdAt.toISOString(),
    expires_at: expiresAt.toISOString(),
    audio_url: null,
    is_edited: false,
    is_personal_chat: true,
    media_id: mediaId,
    media_type: mediaType,
    media_name: mediaName,
    media_mime_type: mediaMimeType,
    media_size: mediaSize,
    media_expires_at: null,
    both_read_at: null,
  };

  await db.collection("messages").insertOne(message);

  if (imageKitAsset) {
    await db.collection("media_assets").updateOne(
      {
        media_id: mediaId,
        owner_id: userId,
        conversation_id: conversationId,
      },
      {
        $set: {
          message_id: message.id,
          expires_at: expiresAt,
        },
      },
    );
  } else if (
    gridFsFile &&
    mediaId &&
    ObjectId.isValid(mediaId)
  ) {
    await db.collection("media.files").updateOne(
      { _id: new ObjectId(mediaId) },
      {
        $set: {
          "metadata.message_id": message.id,
          "metadata.expires_at": expiresAt,
        },
      },
    );
  }

  // A new message clears the recipient's archived state.
  const recipientIds = (conversation.participants as string[]).filter(
    (id) => id !== userId,
  );

  if (recipientIds.length > 0) {
    await db.collection("conversations").updateOne(
      { id: conversationId },
      {
        $pull: {
          archived_by: { $in: recipientIds },
        } as any,
        $addToSet: {
          unread_by: { $each: recipientIds },
        },
        $set: {
          last_message: content.trim() || "Attachment",
          last_message_at: createdAt.toISOString(),
          updated_at: createdAt.toISOString(),
        },
      },
    );
  } else {
    await db.collection("conversations").updateOne(
      { id: conversationId },
      {
        $set: {
          last_message: content.trim() || "Attachment",
          last_message_at: createdAt.toISOString(),
          updated_at: createdAt.toISOString(),
        },
      },
    );
  }

  return res.status(201).json(message);
});

/*
 * Update a message, read receipts, or delete its content.
 */
router.patch("/messages/:id", async (req, res) => {
  const userId = readSessionUserId(req);

  if (!userId) {
    return res.status(401).json({ error: "Sign-in required." });
  }

  const db = await getMongoDb();

  if (!db) {
    return res.status(503).json({ error: "MongoDB unavailable" });
  }

  const message = await db.collection("messages").findOne({
    id: req.params.id,
  });

  if (!message) {
    return res.status(404).json({ error: "Message not found." });
  }

  const conversation = await getAuthorizedConversation(
    db,
    String(message.conversation_id),
    userId,
  );

  if (!conversation) {
    return res.status(403).json({ error: "Chat access denied." });
  }

  const input = req.body as Record<string, unknown>;

  const update: Record<string, unknown> = {
    updated_at: now().toISOString(),
  };

  if ("read_by" in input) {
    const requestedReaders = Array.isArray(input.read_by)
      ? input.read_by.map(String)
      : [];

    if (!requestedReaders.includes(userId)) {
      return res.status(400).json({
        error: "Invalid read receipt.",
      });
    }

    const existingReaders = Array.isArray(message.read_by)
      ? message.read_by.map(String)
      : [];

    const readers = [...new Set([...existingReaders, userId])];

    update.read_by = readers;

    const participants = Array.isArray(conversation.participants)
      ? conversation.participants.map(String)
      : [];

    const allParticipantsRead =
      participants.length > 0 &&
      participants.every((id) => readers.includes(id));

    if (
      allParticipantsRead &&
      message.media_id &&
      !message.both_read_at
    ) {
      const readAt = now();

      const originalExpiry = message.expires_at
        ? new Date(message.expires_at).getTime()
        : readAt.getTime() + MEDIA_READ_LIFETIME_MS;

      const mediaExpiry = new Date(
        Math.min(
          readAt.getTime() + MEDIA_READ_LIFETIME_MS,
          originalExpiry,
        ),
      );

      update.both_read_at = readAt.toISOString();
      update.media_expires_at = mediaExpiry.toISOString();

      const mediaId = String(message.media_id);

      const asset = await db.collection("media_assets").findOne({
        media_id: mediaId,
        provider: "imagekit",
      });

      if (asset) {
        await db.collection("media_assets").updateOne(
          { media_id: mediaId },
          {
            $set: {
              both_read_at: readAt,
              expires_at: mediaExpiry,
            },
          },
        );
      } else if (ObjectId.isValid(mediaId)) {
        await db.collection("media.files").updateOne(
          { _id: new ObjectId(mediaId) },
          {
            $set: {
              "metadata.expires_at": mediaExpiry,
              "metadata.both_read_at": readAt,
            },
          },
        );
      }
    }
  }

  if ("content" in input) {
    if (message.sender_id !== userId) {
      return res.status(403).json({
        error: "Only the sender can edit or delete this message.",
      });
    }

    const content =
      input.content == null ? null : String(input.content);

    if (content && containsPhoneNumber(content)) {
      return res.status(400).json({
        error: "Not Sent: this message data is not allowed in this app.",
      });
    }

    update.content = content;
    update.is_edited = Boolean(
      input.is_edited ?? message.is_edited,
    );

    if (content === null) {
      if (message.media_id) {
        await deleteMedia(db, message.media_id);
      }

      update.media_id = null;
      update.media_type = null;
      update.media_name = null;
      update.media_mime_type = null;
      update.media_size = null;
      update.media_expires_at = null;
      update.both_read_at = null;

      await db.collection("user_deleted_messages").deleteMany({
        message_id: req.params.id,
      });
    }
  }

  await db.collection("messages").updateOne(
    { id: req.params.id },
    { $set: update },
  );

  const updatedMessage = await db.collection("messages").findOne({
    id: req.params.id,
  });

  return res.json(cleanDocument(updatedMessage));
});

export default router;
