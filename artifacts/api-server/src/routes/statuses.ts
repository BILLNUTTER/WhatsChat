import express, { Router, type IRouter } from "express";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { GridFSBucket, ObjectId } from "mongodb";
import { getMongoDb } from "../lib/mongo";
import { readSessionUserId } from "../lib/session";
import {
  buildImageKitImageUrl,
  deleteImageFromImageKit,
  isImageKitConfigured,
  uploadImageToImageKit,
} from "../lib/imagekit";

const router: IRouter = Router();

const MAX_FILE_SIZE = 25 * 1024 * 1024;
const CHUNK_SIZE = 1024 * 1024;
const UPLOAD_LIFETIME_MS = 30 * 60 * 1000;
const STATUS_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MAX_TEXT_LENGTH = 2000;

type Database = NonNullable<Awaited<ReturnType<typeof getMongoDb>>>;

type StatusType = "text" | "image" | "audio";

function getMediaBucket(db: Database): GridFSBucket {
  return new GridFSBucket(db, { bucketName: "media" });
}

function safeFileName(value: unknown): string {
  const name = String(value ?? "status-media")
    .replace(/[\\/\r\n\0"]/g, "_")
    .trim()
    .slice(0, 255);

  return name || "status-media";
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

function getStatusMediaUrl(statusId: string): string | null {
  return `/api/statuses/${encodeURIComponent(statusId)}/media`;
}

function getStatusType(value: unknown): StatusType | null {
  if (value === "text" || value === "image" || value === "audio") {
    return value;
  }

  return null;
}

async function removeStatusUpload(
  db: Database,
  uploadId: string,
): Promise<void> {
  await db.collection("status_upload_chunks").deleteMany({
    upload_id: uploadId,
  });

  await db.collection("status_uploads").deleteOne({
    upload_id: uploadId,
  });
}

async function cleanExpiredUploads(db: Database): Promise<void> {
  const now = new Date();

  const expired = await db
    .collection("status_uploads")
    .find({ expires_at: { $lte: now } })
    .project({ upload_id: 1 })
    .toArray();

  const uploadIds = expired.map(item => String(item.upload_id));

  if (uploadIds.length > 0) {
    await db.collection("status_upload_chunks").deleteMany({
      upload_id: { $in: uploadIds },
    });

    await db.collection("status_uploads").deleteMany({
      upload_id: { $in: uploadIds },
    });
  }

  const activeUploadIds = await db
    .collection("status_uploads")
    .distinct("upload_id");

  await db.collection("status_upload_chunks").deleteMany({
    created_at: {
      $lte: new Date(Date.now() - UPLOAD_LIFETIME_MS),
    },
    upload_id: { $nin: activeUploadIds },
  });
}

async function deleteStatusMedia(
  db: Database,
  status: Record<string, any>,
): Promise<void> {
  const mediaId = String(status.media_id ?? "");

  if (!mediaId) return;

  if (status.type === "image") {
    const asset = await db.collection("status_media_assets").findOne({
      media_id: mediaId,
    });

    if (asset) {
      try {
        await deleteImageFromImageKit(String(asset.file_id));
      } catch (error) {
        console.error("Failed to delete status image:", error);
      }

      await db.collection("status_media_assets").deleteOne({
        media_id: mediaId,
      });
    }

    return;
  }

  if (status.type === "audio" && ObjectId.isValid(mediaId)) {
    const bucket = getMediaBucket(db);

    try {
      await bucket.delete(new ObjectId(mediaId));
    } catch {
      // The file may already have been deleted.
    }
  }
}

async function cleanExpiredStatuses(db: Database): Promise<void> {
  const now = new Date();

  const expiredStatuses = await db
    .collection("statuses")
    .find({ expires_at: { $lte: now } })
    .limit(100)
    .toArray();

  for (const status of expiredStatuses) {
    await deleteStatusMedia(db, status);

    await db.collection("statuses").deleteOne({
      id: status.id,
      expires_at: { $lte: now },
    });

    await db.collection("status_views").deleteMany({
      status_id: status.id,
    });
  }
}

async function cleanStatusData(db: Database): Promise<void> {
  await cleanExpiredUploads(db);
  await cleanExpiredStatuses(db);
}

async function getStatusById(
  db: Database,
  statusId: string,
) {
  return db.collection("statuses").findOne({
    id: statusId,
    expires_at: { $gt: new Date() },
  });
}

async function getStatusViewState(
  db: Database,
  statusId: string,
  viewerId: string,
): Promise<boolean> {
  const view = await db.collection("status_views").findOne({
    status_id: statusId,
    viewer_id: viewerId,
  });

  return Boolean(view);
}

function publicStatus(
  status: Record<string, any>,
  viewed: boolean,
) {
  return {
    id: String(status.id),
    user_id: String(status.user_id),
    type: status.type as StatusType,
    text: status.type === "text" ? String(status.text ?? "") : null,
    media_url:
      status.type === "text"
        ? null
        : getStatusMediaUrl(String(status.id)),
    created_at: new Date(status.created_at),
    expires_at: new Date(status.expires_at),
    viewed,
  };
}

function publicStatusUser(user: Record<string, any>) {
  return {
    id: String(user.id),
    name: String(user.name ?? ""),
    username: String(user.username ?? ""),
    profile_picture: user.profile_picture ?? null,
    cover_photo: user.cover_photo ?? null,
    status: user.status ?? null,
    last_seen: user.last_seen ? new Date(user.last_seen) : new Date(0),
    is_verified: Boolean(user.is_verified),
    created_at: user.created_at
      ? new Date(user.created_at)
      : new Date(0),
  };
}

/**
 * GET /statuses
 *
 * Returns the signed-in user's active statuses and active statuses
 * belonging to every other signed-in user, regardless of contacts.
 */
router.get("/statuses", async (req, res): Promise<void> => {
  const userId = readSessionUserId(req);

  if (!userId) {
    res.status(401).json({ error: "Sign-in required." });
    return;
  }

  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({ error: "Statuses unavailable." });
    return;
  }

  await cleanStatusData(db);

  const now = new Date();

  const myStatuses = await db
    .collection("statuses")
    .find({
      user_id: userId,
      expires_at: { $gt: now },
    })
    .sort({ created_at: -1 })
    .toArray();

  const otherStatuses = await db
    .collection("statuses")
    .find({
      user_id: { $ne: userId },
      expires_at: { $gt: now },
    })
    .sort({ created_at: -1 })
    .toArray();

  const groupedStatuses = new Map<string, Record<string, any>[]>();

  for (const status of otherStatuses) {
    const ownerId = String(status.user_id);

    const existing = groupedStatuses.get(ownerId) ?? [];
    existing.push(status);

    groupedStatuses.set(ownerId, existing);
  }

  const ownerIds = Array.from(groupedStatuses.keys());

  const users = ownerIds.length > 0
    ? await db.collection("users").find({
        id: { $in: ownerIds },
      }).toArray()
    : [];

  const usersById = new Map(
    users.map(user => [String(user.id), user]),
  );

  const feedUsers = [];

  for (const ownerId of ownerIds) {
    const owner = usersById.get(ownerId);

    if (!owner) continue;

    const statuses = groupedStatuses.get(ownerId) ?? [];
    const formattedStatuses = [];

    for (const status of statuses) {
      const viewed = await getStatusViewState(
        db,
        String(status.id),
        userId,
      );

      formattedStatuses.push(publicStatus(status, viewed));
    }

    feedUsers.push({
      user: publicStatusUser(owner),
      statuses: formattedStatuses,
      has_unviewed: formattedStatuses.some(status => !status.viewed),
    });
  }

  feedUsers.sort((a, b) => {
    const aRecent = a.statuses[0]?.created_at?.getTime() ?? 0;
    const bRecent = b.statuses[0]?.created_at?.getTime() ?? 0;

    return bRecent - aRecent;
  });

  res.json({
    my_statuses: myStatuses.map(status => publicStatus(status, false)),
    users: feedUsers,
  });
});

/**
 * POST /statuses
 *
 * Creates text statuses or attaches a previously completed media upload.
 */
router.post("/statuses", async (req, res): Promise<void> => {
  const userId = readSessionUserId(req);

  if (!userId) {
    res.status(401).json({ error: "Sign-in required." });
    return;
  }

  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({ error: "Status creation unavailable." });
    return;
  }

  await cleanStatusData(db);

  const input = req.body as Record<string, unknown>;
  const type = getStatusType(input.type);
  const text = String(input.text ?? "").trim();
  const mediaId = String(input.media_id ?? "").trim();

  if (!type) {
    res.status(400).json({ error: "Invalid status type." });
    return;
  }

  if (type === "text") {
    if (!text || text.length > MAX_TEXT_LENGTH || mediaId) {
      res.status(400).json({ error: "Invalid text status." });
      return;
    }
  } else if (!mediaId || text) {
    res.status(400).json({ error: "Invalid status media." });
    return;
  }

  // Text statuses can be posted multiple times.
  // Image and audio statuses each have one independent active slot.
  if (type === "image" || type === "audio") {
    const existing = await db.collection("statuses").findOne({
      user_id: userId,
      type,
      expires_at: { $gt: new Date() },
    });

    if (existing) {
      res.status(409).json({
        error: `You already have an active ${type} status.`,
      });
      return;
    }

    if (type === "image") {
      const asset = await db.collection("status_media_assets").findOne({
        media_id: mediaId,
        owner_id: userId,
        expires_at: { $gt: new Date() },
      });

      if (!asset) {
        res.status(400).json({ error: "Status image not found." });
        return;
      }
    } else {
      if (!ObjectId.isValid(mediaId)) {
        res.status(400).json({ error: "Status audio not found." });
        return;
      }

      const audio = await db.collection("media.files").findOne({
        _id: new ObjectId(mediaId),
        "metadata.owner_id": userId,
        "metadata.status_media": true,
        "metadata.expires_at": { $gt: new Date() },
      });

      if (!audio) {
        res.status(400).json({ error: "Status audio not found." });
        return;
      }
    }
  }

  const now = new Date();
  const statusId = randomUUID();
  const expiresAt = new Date(now.getTime() + STATUS_LIFETIME_MS);

  await db.collection("statuses").insertOne({
    id: statusId,
    user_id: userId,
    type,
    text: type === "text" ? text : null,
    media_id: type === "text" ? null : mediaId,
    created_at: now,
    expires_at: expiresAt,
  });

  if (type === "image") {
    await db.collection("status_media_assets").updateOne(
      { media_id: mediaId, owner_id: userId },
      {
        $set: {
          status_id: statusId,
          expires_at: expiresAt,
        },
      },
    );
  }

  if (type === "audio") {
    await db.collection("media.files").updateOne(
      { _id: new ObjectId(mediaId) },
      {
        $set: {
          "metadata.status_id": statusId,
          "metadata.expires_at": expiresAt,
        },
      },
    );
  }

  res.status(201).json({
    id: statusId,
    user_id: userId,
    type,
    text: type === "text" ? text : null,
    media_url: type === "text" ? null : getStatusMediaUrl(statusId),
    created_at: now,
    expires_at: expiresAt,
    viewed: false,
  });
});

/**
 * POST /statuses/uploads
 *
 * Starts an independent chunked upload for an image or audio status.
 */
router.post("/statuses/uploads", async (req, res): Promise<void> => {
  const userId = readSessionUserId(req);

  if (!userId) {
    res.status(401).json({ error: "Sign-in required." });
    return;
  }

  const db = await getMongoDb();

  if (!db) {
    res.status(503).json({ error: "Status upload unavailable." });
    return;
  }

  await cleanStatusData(db);

  const input = req.body as Record<string, unknown>;
  const type = input.type;
  const fileName = safeFileName(input.file_name);
  const mimeType = String(input.mime_type ?? "");
  const size = Number(input.size);

  if (
    (type !== "image" && type !== "audio") ||
    !mimeType ||
    mimeType.length > 120 ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > MAX_FILE_SIZE
  ) {
    res.status(400).json({ error: "Invalid status upload." });
    return;
  }

  if (type === "image" && !mimeType.startsWith("image/")) {
    res.status(400).json({ error: "Invalid image file." });
    return;
  }

  if (type === "audio" && !mimeType.startsWith("audio/")) {
    res.status(400).json({ error: "Invalid audio file." });
    return;
  }

  if (type === "image" && !isImageKitConfigured()) {
    res.status(503).json({ error: "Image uploads are unavailable." });
    return;
  }

  const uploadId = randomUUID();
  const chunkCount = Math.ceil(size / CHUNK_SIZE);

  await db.collection("status_uploads").insertOne({
    upload_id: uploadId,
    owner_id: userId,
    type,
    file_name: fileName,
    mime_type: mimeType,
    size,
    chunk_count: chunkCount,
    created_at: new Date(),
    expires_at: new Date(Date.now() + UPLOAD_LIFETIME_MS),
  });

  res.status(201).json({
    upload_id: uploadId,
    chunk_size: CHUNK_SIZE,
    total_chunks: chunkCount,
  });
});

/**
 * PUT /statuses/uploads/:uploadId/chunks/:index
 */
router.put(
  "/statuses/uploads/:uploadId/chunks/:index",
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
      res.status(503).json({ error: "Status upload unavailable." });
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

    const upload = await db.collection("status_uploads").findOne({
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

    await db.collection("status_upload_chunks").updateOne(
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

    res.json({
      ok: true,
      index,
    });
  },
);

/**
 * POST /statuses/uploads/:uploadId/complete
 */
router.post(
  "/statuses/uploads/:uploadId/complete",
  async (req, res): Promise<void> => {
    const userId = readSessionUserId(req);

    if (!userId) {
      res.status(401).json({ error: "Sign-in required." });
      return;
    }

    const db = await getMongoDb();

    if (!db) {
      res.status(503).json({ error: "Status upload unavailable." });
      return;
    }

    await cleanStatusData(db);

    const uploadId = String(req.params.uploadId);

    const upload = await db.collection("status_uploads").findOne({
      upload_id: uploadId,
      owner_id: userId,
      expires_at: { $gt: new Date() },
    });

    if (!upload) {
      res.status(404).json({ error: "Upload not found or expired." });
      return;
    }

    const chunks = await db
      .collection("status_upload_chunks")
      .find({
        upload_id: uploadId,
        owner_id: userId,
      })
      .sort({ index: 1 })
      .toArray();

    if (chunks.length !== Number(upload.chunk_count)) {
      res.status(400).json({
        error: "Status upload is incomplete.",
      });
      return;
    }

    const buffers: Buffer[] = [];
    let receivedSize = 0;

    for (let index = 0; index < chunks.length; index += 1) {
      if (Number(chunks[index].index) !== index) {
        res.status(400).json({
          error: "Status upload is incomplete.",
        });
        return;
      }

      const buffer = toBuffer(chunks[index].data);
      buffers.push(buffer);
      receivedSize += buffer.length;
    }

    if (receivedSize !== Number(upload.size)) {
      res.status(400).json({
        error: "Status upload is incomplete.",
      });
      return;
    }

    const type = String(upload.type) as "image" | "audio";
    const fileName = String(upload.file_name);
    const mimeType = String(upload.mime_type);
    const size = Number(upload.size);
    const mediaId = randomUUID();

    if (type === "image") {
      let uploadedFileId: string | null = null;

      try {
        if (!isImageKitConfigured()) {
          throw new Error("ImageKit is not configured.");
        }

        const uploaded = await uploadImageToImageKit(
          Buffer.concat(buffers),
          fileName,
          mimeType,
        );

        uploadedFileId = uploaded.fileId;

        await db.collection("status_media_assets").insertOne({
          media_id: mediaId,
          provider: "imagekit",
          file_id: uploaded.fileId,
          file_path: uploaded.filePath,
          file_name: fileName,
          mime_type: mimeType,
          type: "image",
          size,
          owner_id: userId,
          created_at: new Date(),
          expires_at: new Date(Date.now() + UPLOAD_LIFETIME_MS),
          status_id: null,
        });

        await removeStatusUpload(db, uploadId);

        res.status(201).json({
          media_id: mediaId,
          type: "image",
          size,
        });

        return;
      } catch (error) {
        if (uploadedFileId) {
          await deleteImageFromImageKit(uploadedFileId).catch(
            cleanupError => {
              console.error(
                "Failed to clean up uploaded status image:",
                cleanupError,
              );
            },
          );
        }

        throw error;
      }
    }

    const bucket = getMediaBucket(db);
    const fileId = new ObjectId();

    const source = Readable.from(
      (async function* () {
        for (const buffer of buffers) {
          yield buffer;
        }
      })(),
    );

    const destination = bucket.openUploadStreamWithId(
      fileId,
      fileName,
      {
        metadata: {
          owner_id: userId,
          status_media: true,
          upload_id: uploadId,
          media_type: "audio",
          mime_type: mimeType,
          size,
          created_at: new Date(),
          expires_at: new Date(Date.now() + UPLOAD_LIFETIME_MS),
          status_id: null,
        },
      },
    );

    try {
      await pipeline(source, destination);

      await removeStatusUpload(db, uploadId);

      res.status(201).json({
        media_id: fileId.toHexString(),
        type: "audio",
        size,
      });
    } catch (error) {
      await bucket.delete(fileId).catch(() => undefined);
      throw error;
    }
  },
);

/**
 * POST /statuses/:id/views
 *
 * Records a view for the signed-in user.
 */
router.post(
  "/statuses/:id/views",
  async (req, res): Promise<void> => {
    const userId = readSessionUserId(req);

    if (!userId) {
      res.status(401).json({ error: "Sign-in required." });
      return;
    }

    const db = await getMongoDb();

    if (!db) {
      res.status(503).json({ error: "Status unavailable." });
      return;
    }

    const statusId = String(req.params.id);
    const status = await getStatusById(db, statusId);

    if (!status) {
      res.status(404).json({ error: "Status not found or expired." });
      return;
    }

    if (String(status.user_id) === userId) {
      res.json({ ok: true });
      return;
    }

    await db.collection("status_views").updateOne(
      {
        status_id: statusId,
        viewer_id: userId,
      },
      {
        $setOnInsert: {
          status_id: statusId,
          viewer_id: userId,
          viewed_at: new Date(),
        },
      },
      { upsert: true },
    );

    res.json({ ok: true });
  },
);

/**
 * GET /statuses/:id/media
 *
 * Status media is available to all signed-in users while the
 * associated status remains active.
 */
router.get(
  "/statuses/:id/media",
  async (req, res): Promise<void> => {
    const userId = readSessionUserId(req);

    if (!userId) {
      res.status(401).json({ error: "Sign-in required." });
      return;
    }

    const db = await getMongoDb();

    if (!db) {
      res.status(503).json({ error: "Status media unavailable." });
      return;
    }

    const statusId = String(req.params.id);
    const status = await getStatusById(db, statusId);

    if (!status || (status.type !== "image" && status.type !== "audio")) {
      res.status(404).json({ error: "Status media not found." });
      return;
    }

    const mediaId = String(status.media_id ?? "");

    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (status.type === "image") {
      const asset = await db.collection("status_media_assets").findOne({
        media_id: mediaId,
        status_id: statusId,
      });

      if (!asset) {
        res.status(404).json({ error: "Status media not found." });
        return;
      }

      try {
        const imageUrl = buildImageKitImageUrl(
          String(asset.file_path),
          60,
        );

        const imageResponse = await fetch(imageUrl, {
          method: "GET",
          redirect: "error",
          signal: AbortSignal.timeout(30_000),
        });

        if (!imageResponse.ok || !imageResponse.body) {
          res.status(502).json({
            error: "Unable to retrieve status media.",
          });
          return;
        }

        const imageBuffer = Buffer.from(
          await imageResponse.arrayBuffer(),
        );

        res.setHeader(
          "Content-Type",
          imageResponse.headers.get("content-type") ??
            String(asset.mime_type ?? "application/octet-stream"),
        );

        res.setHeader("Content-Length", String(imageBuffer.length));

        res.setHeader(
          "Content-Disposition",
          `inline; filename="${safeFileName(asset.file_name)}"`,
        );

        res.status(200).end(imageBuffer);
      } catch (error) {
        console.error("Status image delivery failed:", error);

        if (!res.headersSent) {
          res.status(502).json({
            error: "Unable to retrieve status media.",
          });
        }
      }

      return;
    }

    if (!ObjectId.isValid(mediaId)) {
      res.status(404).json({ error: "Status media not found." });
      return;
    }

    const fileId = new ObjectId(mediaId);
    const file = await db.collection("media.files").findOne({
      _id: fileId,
      "metadata.status_id": statusId,
      "metadata.status_media": true,
    });

    if (!file || isExpired(file.metadata?.expires_at)) {
      res.status(404).json({ error: "Status media not found." });
      return;
    }

    res.setHeader(
      "Content-Type",
      String(file.metadata?.mime_type ?? "audio/mpeg"),
    );

    res.setHeader("Content-Length", String(file.length));

    res.setHeader(
      "Content-Disposition",
      `inline; filename="${safeFileName(file.filename)}"`,
    );

    const stream = getMediaBucket(db).openDownloadStream(fileId);

    stream.on("error", () => {
      if (!res.headersSent) {
        res.status(404).end();
      } else {
        res.destroy();
      }
    });

    stream.pipe(res);
  },
);

/**
 * DELETE /statuses/:id
 *
 * Users can delete only their own statuses.
 */
router.delete(
  "/statuses/:id",
  async (req, res): Promise<void> => {
    const userId = readSessionUserId(req);

    if (!userId) {
      res.status(401).json({ error: "Sign-in required." });
      return;
    }

    const db = await getMongoDb();

    if (!db) {
      res.status(503).json({ error: "Status deletion unavailable." });
      return;
    }

    const statusId = String(req.params.id);

    const status = await db.collection("statuses").findOne({
      id: statusId,
      user_id: userId,
    });

    if (!status) {
      res.status(404).json({ error: "Status not found." });
      return;
    }

    await deleteStatusMedia(db, status);

    await db.collection("statuses").deleteOne({
      id: statusId,
      user_id: userId,
    });

    await db.collection("status_views").deleteMany({
      status_id: statusId,
    });

    res.json({ ok: true });
  },
);

export default router;