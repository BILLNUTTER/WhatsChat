
import express, { Router, type IRouter } from "express";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { GridFSBucket, ObjectId } from "mongodb";
import { getMongoDb } from "../lib/mongo";
import { readSessionUserId } from "../lib/session";

const router: IRouter = Router();

const MAX_FILE_SIZE = 25 * 1024 * 1024;
const CHUNK_SIZE = 1024 * 1024;
const UPLOAD_LIFETIME_MS = 30 * 60 * 1000;

type Database = NonNullable<Awaited<ReturnType<typeof getMongoDb>>>;

function mediaType(
  mimeType: string,
): "image" | "video" | "audio" | "document" {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  return "document";
}

function safeFileName(value: unknown): string {
  const name = String(value ?? "attachment")
    .replace(/[\\/\r\n\0"]/g, "_")
    .trim()
    .slice(0, 200);

  return name || "attachment";
}

function toBuffer(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);

  if (
    value &&
    typeof value === "object" &&
    "value" in value &&
    typeof value.value === "function"
  ) {
    return Buffer.from(value.value(true));
  }

  throw new Error("Invalid stored upload chunk");
}

function isExpired(value: unknown): boolean {
  if (!value) return false;

  const timestamp = new Date(value as string | Date).getTime();

  return Number.isFinite(timestamp) && timestamp <= Date.now();
}

function getMediaBucket(db: Database): GridFSBucket {
  return new GridFSBucket(db, {
    bucketName: "media",
  });
}

async function removeUpload(
  db: Database,
  uploadId: string,
): Promise<void> {
  await db.collection("media_upload_chunks").deleteMany({
    upload_id: uploadId,
  });

  await db.collection("media_uploads").deleteOne({
    upload_id: uploadId,
  });
}

async function cleanExpiredUploads(db: Database): Promise<void> {
  const now = new Date();

  const expired = await db
    .collection("media_uploads")
    .find({ expires_at: { $lte: now } })
    .project({ upload_id: 1 })
    .toArray();

  const uploadIds = expired.map(item => String(item.upload_id));

  if (uploadIds.length > 0) {
    await db.collection("media_upload_chunks").deleteMany({
      upload_id: { $in: uploadIds },
    });

    await db.collection("media_uploads").deleteMany({
      upload_id: { $in: uploadIds },
    });
  }

  const activeUploadIds = await db
    .collection("media_uploads")
    .distinct("upload_id");

  await db.collection("media_upload_chunks").deleteMany({
    created_at: {
      $lte: new Date(Date.now() - UPLOAD_LIFETIME_MS),
    },
    upload_id: { $nin: activeUploadIds },
  });
}

async function cleanExpiredMedia(db: Database): Promise<void> {
  const expiredFiles = await db
    .collection("media.files")
    .find({
      "metadata.expires_at": {
        $lte: new Date(),
      },
    })
    .project({ _id: 1 })
    .toArray();

  if (expiredFiles.length === 0) return;

  const bucket = getMediaBucket(db);

  for (const file of expiredFiles) {
    try {
      await bucket.delete(new ObjectId(String(file._id)));
    } catch {
      // The file may already have been deleted.
    }
  }
}

async function cleanExpiredMediaAndUploads(db: Database): Promise<void> {
  await cleanExpiredUploads(db);
  await cleanExpiredMedia(db);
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

router.post("/media/uploads", async (req, res): Promise<void> => {
  const userId = readSessionUserId(req);

  if (!userId) {
    res.status(401).json({ error: "Sign-in required." });
    return;
  }

  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({ error: "Media upload unavailable." });
    return;
  }

  await cleanExpiredMediaAndUploads(db);

  const input = req.body as Record<string, unknown>;
  const conversationId = String(input.conversationId ?? "");
  const fileName = safeFileName(input.fileName);
  const mimeType = String(input.mimeType ?? "application/octet-stream");
  const size = Number(input.size);
  const chunkCount = Number(input.chunkCount);

  if (
    !conversationId ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > MAX_FILE_SIZE ||
    !Number.isSafeInteger(chunkCount) ||
    chunkCount !== Math.ceil(size / CHUNK_SIZE)
  ) {
    res.status(400).json({ error: "Invalid attachment." });
    return;
  }

  const conversation = await getAuthorizedConversation(
    db,
    conversationId,
    userId,
  );

  if (!conversation) {
    res.status(403).json({ error: "Chat access denied." });
    return;
  }

  const uploadId = randomUUID();

  await db.collection("media_uploads").insertOne({
    upload_id: uploadId,
    conversation_id: conversationId,
    owner_id: userId,
    file_name: fileName,
    mime_type: mimeType,
    size,
    chunk_count: chunkCount,
    created_at: new Date(),
    expires_at: new Date(Date.now() + UPLOAD_LIFETIME_MS),
  });

  res.status(201).json({
    uploadId,
    chunkSize: CHUNK_SIZE,
    chunkCount,
  });
});

router.put(
  "/media/uploads/:uploadId/chunks/:index",
  express.raw({
    type: "application/octet-stream",
    limit: CHUNK_SIZE,
  }),
  async (req, res): Promise<void> => {
    const userId = readSessionUserId(req);

    if (!userId) {
      res.status(401).json({ error: "Sign-in required." });
      return;
    }

    const db = await getMongoDb();

    if (!db) {
      res.status(503).json({ error: "Media upload unavailable." });
      return;
    }

    const uploadId = String(req.params.uploadId);
    const index = Number(req.params.index);
    const body = req.body;

    if (
      !Buffer.isBuffer(body) ||
      body.length === 0 ||
      body.length > CHUNK_SIZE
    ) {
      res.status(400).json({ error: "Invalid upload chunk." });
      return;
    }

    const upload = await db.collection("media_uploads").findOne({
      upload_id: uploadId,
      owner_id: userId,
      expires_at: { $gt: new Date() },
    });

    if (!upload) {
      res.status(404).json({ error: "Upload not found or expired." });
      return;
    }

    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= Number(upload.chunk_count)
    ) {
      res.status(400).json({ error: "Invalid upload chunk." });
      return;
    }

    const expectedSize =
      index === Number(upload.chunk_count) - 1
        ? Number(upload.size) - index * CHUNK_SIZE
        : CHUNK_SIZE;

    if (body.length !== expectedSize) {
      res.status(400).json({ error: "Invalid upload chunk size." });
      return;
    }

    await db.collection("media_upload_chunks").updateOne(
      { upload_id: uploadId, index },
      {
        $set: {
          upload_id: uploadId,
          index,
          owner_id: userId,
          data: body,
          created_at: new Date(),
        },
      },
      { upsert: true },
    );

    res.json({ uploaded: true });
  },
);

router.post(
  "/media/uploads/:uploadId/complete",
  async (req, res): Promise<void> => {
    const userId = readSessionUserId(req);

    if (!userId) {
      res.status(401).json({ error: "Sign-in required." });
      return;
    }

    const db = await getMongoDb();

    if (!db) {
      res.status(503).json({ error: "Media upload unavailable." });
      return;
    }

    await cleanExpiredMediaAndUploads(db);

    const uploadId = String(req.params.uploadId);

    const upload = await db.collection("media_uploads").findOne({
      upload_id: uploadId,
      owner_id: userId,
      expires_at: { $gt: new Date() },
    });

    if (!upload) {
      res.status(404).json({ error: "Upload not found or expired." });
      return;
    }

    const conversation = await getAuthorizedConversation(
      db,
      String(upload.conversation_id),
      userId,
    );

    if (!conversation) {
      await removeUpload(db, uploadId);
      res.status(403).json({ error: "Chat access denied." });
      return;
    }

    const chunks = await db
      .collection("media_upload_chunks")
      .find({ upload_id: uploadId, owner_id: userId })
      .sort({ index: 1 })
      .toArray();

    if (chunks.length !== Number(upload.chunk_count)) {
      res.status(400).json({
        error: "Attachment upload is incomplete.",
      });
      return;
    }

    let receivedSize = 0;

    for (let index = 0; index < chunks.length; index += 1) {
      if (Number(chunks[index].index) !== index) {
        res.status(400).json({
          error: "Attachment upload is incomplete.",
        });
        return;
      }

      receivedSize += toBuffer(chunks[index].data).length;
    }

    if (receivedSize !== Number(upload.size)) {
      res.status(400).json({
        error: "Attachment upload is incomplete.",
      });
      return;
    }

    const bucket = getMediaBucket(db);
    const fileId = new ObjectId();

    const source = Readable.from(
      (async function* () {
        for (const chunk of chunks) {
          yield toBuffer(chunk.data);
        }
      })(),
    );

    const destination = bucket.openUploadStreamWithId(
      fileId,
      String(upload.file_name),
      {
        metadata: {
          owner_id: userId,
          conversation_id: String(upload.conversation_id),
          upload_id: uploadId,
          media_type: mediaType(String(upload.mime_type)),
          mime_type: String(upload.mime_type),
          size: Number(upload.size),
          created_at: new Date(),

          // If no message is created, remove this file after 30 minutes.
          // Creating a message replaces this with the message expiry.
          expires_at: new Date(Date.now() + UPLOAD_LIFETIME_MS),
        },
      },
    );

    try {
      await pipeline(source, destination);

      await removeUpload(db, uploadId);

      res.status(201).json({
        media_id: fileId.toHexString(),
        media_type: mediaType(String(upload.mime_type)),
        media_name: String(upload.file_name),
        media_mime_type: String(upload.mime_type),
        media_size: Number(upload.size),
      });
    } catch (error) {
      await bucket.delete(fileId).catch(() => undefined);
      throw error;
    }
  },
);

router.get("/media/:mediaId", async (req, res): Promise<void> => {
  const userId = readSessionUserId(req);

  if (!userId) {
    res.status(401).json({ error: "Sign-in required." });
    return;
  }

  if (!ObjectId.isValid(req.params.mediaId)) {
    res.status(404).json({ error: "Attachment not found." });
    return;
  }

  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({ error: "Attachment unavailable." });
    return;
  }

  await cleanExpiredMedia(db);

  const fileId = new ObjectId(req.params.mediaId);
  const bucket = getMediaBucket(db);

  const file = await db.collection("media.files").findOne({
    _id: fileId,
    "metadata.owner_id": { $exists: true },
  });

  if (!file) {
    res.status(404).json({ error: "Attachment not found." });
    return;
  }

  const conversationId = String(
    file.metadata?.conversation_id ?? "",
  );

  const conversation = await getAuthorizedConversation(
    db,
    conversationId,
    userId,
  );

  if (!conversation) {
    res.status(403).json({ error: "Chat access denied." });
    return;
  }

  const message = await db.collection("messages").findOne({
    conversation_id: conversationId,
    media_id: fileId.toHexString(),
  });

  if (!message) {
    res.status(404).json({ error: "Attachment not found." });
    return;
  }

  if (
    isExpired(message.expires_at) ||
    isExpired(message.media_expires_at)
  ) {
    res.status(410).json({ error: "Attachment has expired." });
    return;
  }

  res.setHeader(
    "Content-Type",
    String(file.metadata?.mime_type ?? "application/octet-stream"),
  );

  res.setHeader("Content-Length", String(file.length));

  res.setHeader(
    "Content-Disposition",
    `inline; filename="${safeFileName(file.filename)}"`,
  );

  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const stream = bucket.openDownloadStream(fileId);

  stream.on("error", () => {
    if (!res.headersSent) {
      res.status(404).end();
    } else {
      res.destroy();
    }
  });

  stream.pipe(res);
});

export default router;
