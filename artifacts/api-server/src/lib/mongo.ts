
import {
  GridFSBucket,
  MongoClient,
  ObjectId,
  type Db,
  type Document,
} from "mongodb";
import { logger } from "./logger";
import { deleteImageFromImageKit } from "./imagekit";

const uri = process.env.MONGODB_URI;
const databaseName = process.env.MONGODB_DATABASE ?? "chatweaver";

const CLEANUP_BATCH_SIZE = 100;

let client: MongoClient | null = null;
let databasePromise: Promise<Db | null> | null = null;

export function isMongoConfigured(): boolean {
  return Boolean(uri);
}

export async function getMongoDb(): Promise<Db | null> {
  if (!uri) return null;
  if (databasePromise) return databasePromise;

  databasePromise = (async () => {
    try {
      client = new MongoClient(uri, {
        serverSelectionTimeoutMS: 1200,
        connectTimeoutMS: 1200,
        maxPoolSize: 20,
      });

      await client.connect();

      const db = client.db(databaseName);
      await db.command({ ping: 1 });

      await Promise.all([
        db.collection("messages").createIndex(
          { expires_at: 1 },
          { expireAfterSeconds: 0 },
        ),
        db.collection("messages").createIndex({
          conversation_id: 1,
          created_at: 1,
        }),
        db.collection("messages").createIndex({
          conversation_id: 1,
          sender_id: 1,
          expires_at: 1,
        }),
        db.collection("conversations").createIndex({ id: 1 }),
        db.collection("conversations").createIndex({
          participants: 1,
          last_message_at: -1,
          updated_at: -1,
        }),
        db.collection("users").createIndex({ id: 1 }),
        db.collection("users").createIndex(
          { email: 1 },
          { unique: true, sparse: true },
        ),
        db.collection("users").createIndex(
          { username: 1 },
          { unique: true, sparse: true },
        ),
        db.collection("notifications").createIndex({
          recipient_id: 1,
          created_at: -1,
        }),
        db.collection("notifications").createIndex({
          recipient_id: 1,
          read: 1,
          read_at: -1,
        }),
        db.collection("admin_chat_threads").createIndex(
          { id: 1 },
          { unique: true },
        ),
        db.collection("admin_chat_threads").createIndex({
          recipient_id: 1,
          last_message_at: -1,
        }),
        db.collection("admin_chat_threads").createIndex({
          last_message_at: -1,
        }),
        db.collection("admin_chat_messages").createIndex(
          { id: 1 },
          { unique: true },
        ),
        db.collection("admin_chat_messages").createIndex({
          thread_id: 1,
          created_at: 1,
        }),
        db.collection("notification_replies").createIndex(
          { id: 1 },
          { unique: true },
        ),
        db.collection("notification_replies").createIndex({
          recipient_id: 1,
          notification_id: 1,
          created_at: 1,
        }),
        db.collection("notification_replies").createIndex({
          created_at: -1,
        }),
        db.collection("media.files").createIndex({
          "metadata.expires_at": 1,
        }),

        // ImageKit metadata and cleanup indexes.
        db.collection("media_assets").createIndex(
          { media_id: 1 },
          { unique: true },
        ),
        db.collection("media_assets").createIndex({
          provider: 1,
          expires_at: 1,
        }),
        db.collection("media_assets").createIndex({
          owner_id: 1,
          conversation_id: 1,
        }),
        db.collection("media_assets").createIndex({
          message_id: 1,
        }),
      ]);

      logger.info(
        { database: databaseName },
        "MongoDB is available",
      );

      return db;
    } catch (error) {
      logger.warn(
        { err: error },
        "MongoDB is unavailable; keeping the existing database path active",
      );

      if (client) {
        await client.close().catch(() => undefined);
      }

      client = null;
      databasePromise = null;

      return null;
    }
  })();

  return databasePromise;
}

export async function getStorageMode(): Promise<"mongodb"> {
  await getMongoDb();
  return "mongodb";
}

async function cleanupExpiredImageKitMedia(db: Db): Promise<number> {
  const expiredAssets = await db.collection("media_assets")
    .find({
      provider: "imagekit",
      expires_at: { $lte: new Date() },
    })
    .sort({ expires_at: 1 })
    .limit(CLEANUP_BATCH_SIZE)
    .toArray();

  let deletedCount = 0;

  for (const asset of expiredAssets) {
    const mediaId = String(asset.media_id ?? "");
    const fileId = String(asset.file_id ?? "");

    if (!mediaId || !fileId) {
      logger.warn(
        { mediaId },
        "Expired ImageKit media is missing its file information",
      );
      continue;
    }

    try {
      await deleteImageFromImageKit(fileId);

      await db.collection("media_assets").deleteOne({
        media_id: mediaId,
        file_id: fileId,
        provider: "imagekit",
      });

      deletedCount += 1;
    } catch (error) {
      // Keep the metadata so a later cleanup run can retry.
      logger.warn(
        {
          err: error,
          mediaId,
          fileId,
        },
        "Could not remove expired ImageKit media",
      );
    }
  }

  return deletedCount;
}

async function cleanupExpiredGridFsMedia(db: Db): Promise<number> {
  const expiredFiles = await db
    .collection("media.files")
    .find({
      "metadata.expires_at": {
        $lte: new Date(),
      },
    })
    .project({ _id: 1 })
    .limit(CLEANUP_BATCH_SIZE)
    .toArray();

  if (expiredFiles.length === 0) {
    return 0;
  }

  const bucket = new GridFSBucket(db, {
    bucketName: "media",
  });

  let deletedCount = 0;

  for (const file of expiredFiles) {
    try {
      await bucket.delete(new ObjectId(String(file._id)));
      deletedCount += 1;
    } catch (error) {
      logger.warn(
        {
          err: error,
          mediaId: String(file._id),
        },
        "Could not remove expired media",
      );
    }
  }

  return deletedCount;
}

async function deleteMediaForMessage(
  db: Db,
  mediaId: unknown,
): Promise<void> {
  const id = String(mediaId ?? "");

  if (!id) return;

  const imageKitAsset = await db.collection("media_assets").findOne({
    media_id: id,
    provider: "imagekit",
  });

  if (imageKitAsset) {
    const fileId = String(imageKitAsset.file_id ?? "");

    if (!fileId) {
      logger.warn(
        { mediaId: id },
        "ImageKit attachment is missing its file ID",
      );
      return;
    }

    try {
      await deleteImageFromImageKit(fileId);

      await db.collection("media_assets").deleteOne({
        media_id: id,
        file_id: fileId,
        provider: "imagekit",
      });
    } catch (error) {
      // Keep the record for the next cleanup attempt.
      logger.warn(
        {
          err: error,
          mediaId: id,
          fileId,
        },
        "Could not remove ImageKit attachment",
      );
    }

    return;
  }

  if (!ObjectId.isValid(id)) return;

  const bucket = new GridFSBucket(db, {
    bucketName: "media",
  });

  try {
    await bucket.delete(new ObjectId(id));
  } catch (error) {
    logger.warn(
      { err: error, mediaId: id },
      "Could not remove GridFS attachment",
    );
  }
}

async function deleteMessagesAndAttachments(
  db: Db,
  filter: Document,
): Promise<number> {
  const messages = await db.collection("messages")
    .find(filter)
    .project({ id: 1, media_id: 1 })
    .limit(CLEANUP_BATCH_SIZE)
    .toArray();

  for (const message of messages) {
    if (message.media_id) {
      await deleteMediaForMessage(db, message.media_id);
    }
  }

  if (messages.length === 0) return 0;

  const result = await db.collection("messages").deleteMany({
    id: { $in: messages.map(message => message.id) },
  });

  return result.deletedCount;
}

export async function cleanupExpiredMessages(): Promise<void> {
  const db = await getMongoDb();

  if (!db) return;

  const currentTime = new Date();
  const cutoff = new Date(
    currentTime.getTime() - 72 * 60 * 60 * 1000,
  );

  const cutoffIso = cutoff.toISOString();
  const currentIso = currentTime.toISOString();

  // Remove expired messages and their attachments before deleting
  // message records. The MongoDB TTL index remains a fallback.
  const expiredMessageCount = await deleteMessagesAndAttachments(db, {
    $or: [
      { expires_at: { $lte: currentTime } },
      { expires_at: { $lte: currentIso } },
      {
        created_at: { $lte: cutoff },
        is_personal_chat: true,
      },
      {
        created_at: { $lte: cutoffIso },
        is_personal_chat: true,
      },
    ],
  });

  const staleConversations = await db
    .collection("conversations")
    .find({
      is_group: false,
      $or: [
        { last_message_at: { $lte: cutoff } },
        { last_message_at: { $lte: cutoffIso } },
        {
          last_message_at: null,
          created_at: { $lte: cutoff },
        },
        {
          last_message_at: null,
          created_at: { $lte: cutoffIso },
        },
      ],
    })
    .project({ id: 1 })
    .toArray();

  const conversationIds = staleConversations.map(
    conversation => conversation.id,
  );

  let deletedConversationMessages = 0;

  if (conversationIds.length > 0) {
    deletedConversationMessages = await deleteMessagesAndAttachments(
      db,
      { conversation_id: { $in: conversationIds } },
    );

    await db.collection("conversations").deleteMany({
      id: { $in: conversationIds },
    });
  }

  // Independent cleanup also catches expired media whose message
  // record was already removed by MongoDB's TTL index.
  const deletedImageKitCount = await cleanupExpiredImageKitMedia(db);
  const deletedGridFsCount = await cleanupExpiredGridFsMedia(db);

  const deletedMediaCount =
    deletedImageKitCount + deletedGridFsCount;

  if (
    expiredMessageCount > 0 ||
    deletedConversationMessages > 0 ||
    conversationIds.length > 0 ||
    deletedMediaCount > 0
  ) {
    logger.info(
      {
        deletedMessages:
          expiredMessageCount + deletedConversationMessages,
        deletedConversations: conversationIds.length,
        deletedImageKitMedia: deletedImageKitCount,
        deletedGridFsMedia: deletedGridFsCount,
      },
      "Removed expired chat data",
    );
  }
}

export function asDate(value: unknown): Date {
  if (value instanceof Date) return value;

  const parsed = new Date(String(value ?? ""));

  return Number.isNaN(parsed.getTime())
    ? new Date()
    : parsed;
}

export function cleanDocument<T extends Document>(
  document: T | null,
): Omit<T, "_id"> | null {
  if (!document) return null;

  const { _id: _, ...rest } = document;

  return rest as Omit<T, "_id">;
}

export function publicUser(document: Document | null) {
  const safe = cleanDocument(document);

  if (!safe) return null;

  const user = safe as Record<string, unknown>;

  return {
    id: user.id,
    name: user.name,
    username: user.username,
    profile_picture: user.profile_picture ?? null,
    cover_photo: user.cover_photo ?? null,
    status: user.status ?? null,
    last_seen: user.last_seen ?? null,
    is_verified: Boolean(user.is_verified ?? false),
  };
}

export function privateUser(document: Document | null) {
  const safe = cleanDocument(document);

  if (!safe) return null;

  const result = { ...(safe as Record<string, unknown>) };

  delete result.password;
  delete result.password_hash;

  return result;
}
