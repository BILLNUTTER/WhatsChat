
import {
  GridFSBucket,
  MongoClient,
  ObjectId,
  type Db,
  type Document,
} from "mongodb";
import { logger } from "./logger";

const uri = process.env.MONGODB_URI;
const databaseName = process.env.MONGODB_DATABASE ?? "chatweaver";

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

async function cleanupExpiredMedia(db: Db): Promise<number> {
  const expiredFiles = await db
    .collection("media.files")
    .find({
      "metadata.expires_at": {
        $lte: new Date(),
      },
    })
    .project({ _id: 1 })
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

export async function cleanupExpiredMessages(): Promise<void> {
  const db = await getMongoDb();

  if (!db) return;

  const cutoff = new Date(
    Date.now() - 72 * 60 * 60 * 1000,
  );

  const cutoffIso = cutoff.toISOString();

  const messageResult = await db.collection("messages").deleteMany({
    $or: [
      { expires_at: { $lte: cutoff } },
      { expires_at: { $lte: cutoffIso } },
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

  const conversationResult = conversationIds.length
    ? await db.collection("conversations").deleteMany({
        id: { $in: conversationIds },
      })
    : { deletedCount: 0 };

  if (conversationIds.length > 0) {
    await db.collection("messages").deleteMany({
      conversation_id: { $in: conversationIds },
    });
  }

  const deletedMediaCount = await cleanupExpiredMedia(db);

  const deletedCount =
    messageResult.deletedCount +
    conversationResult.deletedCount;

  if (deletedCount > 0 || deletedMediaCount > 0) {
    logger.info(
      {
        deletedMessages: messageResult.deletedCount,
        deletedConversations: conversationResult.deletedCount,
        deletedMedia: deletedMediaCount,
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
