
import type { DBConversation, DBMessage, DBUser } from "./database.types";
import { getUnreadMessageCounts as fetchUnreadMessageCounts } from "@workspace/api-client-react";
import type { UnreadMessageCount } from "@workspace/api-client-react";

export type StorageMode = "mongodb";

export const MAX_MEDIA_SIZE = 25 * 1024 * 1024;
const MEDIA_CHUNK_SIZE = 1024 * 1024;

let modeCache: { expiresAt: number } | null = null;
const MONGO_TOKEN_KEY = "chatweaver_mongo_token";

export interface UploadedMedia {
  media_id: string;
  media_type: "image" | "video" | "audio" | "document";
  media_name: string;
  media_mime_type: string;
  media_size: number;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  let response: Response;

  try {
    const token = getMongoToken();

    response = await fetch(`/api${path}`, {
      ...init,
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } finally {
    window.clearTimeout(timeout);
  }

  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as {
      error?: string;
    };

    if (body.error) throw new Error(body.error);

    if (response.status === 404) {
      throw new Error(
        "MongoDB API is not deployed. Redeploy Vercel after adding the /api serverless function.",
      );
    }

    throw new Error(
      `MongoDB API request failed (${response.status}). Check Vercel function logs and production environment variables.`,
    );
  }

  if (response.status === 204) return undefined as T;

  return response.json() as Promise<T>;
}

async function mediaRequest(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const token = getMongoToken();

  const response = await fetch(`/api${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as {
      error?: string;
    };

    throw new Error(body.error || `Media request failed (${response.status}).`);
  }

  return response;
}

export async function uploadMedia(
  file: File,
  conversationId: string,
): Promise<UploadedMedia> {
  if (!file.size || file.size > MAX_MEDIA_SIZE) {
    throw new Error("Attachments must be between 1 byte and 25 MB.");
  }

  const chunkCount = Math.ceil(file.size / MEDIA_CHUNK_SIZE);

  const startResponse = await api<{
    uploadId: string;
    chunkSize: number;
    chunkCount: number;
  }>("/media/uploads", {
    method: "POST",
    body: JSON.stringify({
      conversationId,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      chunkCount,
    }),
  });

  try {
    for (let index = 0; index < chunkCount; index += 1) {
      const start = index * startResponse.chunkSize;
      const end = Math.min(start + startResponse.chunkSize, file.size);
      const chunk = file.slice(start, end);

      await mediaRequest(
        `/media/uploads/${encodeURIComponent(startResponse.uploadId)}/chunks/${index}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/octet-stream",
          },
          body: chunk,
        },
      );
    }

    return await api<UploadedMedia>(
      `/media/uploads/${encodeURIComponent(startResponse.uploadId)}/complete`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
  } catch (error) {
    // The unfinished upload is automatically cleaned up after its expiry.
    throw error;
  }
}

export async function getMediaBlob(mediaId: string): Promise<Blob> {
  const response = await mediaRequest(
    `/media/${encodeURIComponent(mediaId)}`,
  );

  return response.blob();
}

export async function getStorageMode(force = false): Promise<StorageMode> {
  if (!force && modeCache && modeCache.expiresAt > Date.now()) {
    return "mongodb";
  }

  await api<{ mode: "mongodb"; available: boolean }>("/storage-health");

  modeCache = { expiresAt: Date.now() + 10_000 };

  return "mongodb";
}

export type AuthResult = { token: string; user: DBUser };

export function getMongoToken() {
  return window.localStorage.getItem(MONGO_TOKEN_KEY);
}

export function setMongoToken(token: string) {
  window.localStorage.setItem(MONGO_TOKEN_KEY, token);
}

export function clearMongoToken() {
  window.localStorage.removeItem(MONGO_TOKEN_KEY);
}

export function mongoLogin(email: string, password: string): Promise<AuthResult> {
  return api<AuthResult>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function mongoRegister(input: {
  name: string;
  username: string;
  email: string;
  phone: string;
  password: string;
}): Promise<AuthResult> {
  return api<AuthResult>("/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function mongoMe(token: string): Promise<DBUser> {
  return api<DBUser>("/auth/me", {
    headers: { Authorization: `Bearer ${token}` },
  });
}

export function getUser(id: string): Promise<DBUser | null> {
  return api<DBUser | null>(`/users/${encodeURIComponent(id)}`);
}

export function getUsers(
  options: { ids?: string[]; query?: string; exclude?: string[] } = {},
): Promise<DBUser[]> {
  const params = new URLSearchParams();

  if (options.ids?.length) params.set("ids", options.ids.join(","));
  if (options.query) params.set("q", options.query);
  if (options.exclude?.length) {
    params.set("exclude", options.exclude.join(","));
  }

  return api<DBUser[]>(`/users?${params.toString()}`);
}

export function createUser(
  user: Partial<DBUser> &
    Pick<DBUser, "id" | "name" | "username" | "email" | "phone">,
): Promise<DBUser> {
  return api<DBUser>("/users", {
    method: "POST",
    body: JSON.stringify(user),
  });
}

export function updateUser(
  id: string,
  update: Partial<DBUser>,
): Promise<DBUser | null> {
  return api<DBUser | null>(`/users/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(update),
  });
}

export function deleteUser(id: string): Promise<void> {
  return api<void>(`/users/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function getConversations(userId: string): Promise<DBConversation[]> {
  return api<DBConversation[]>(
    `/conversations?userId=${encodeURIComponent(userId)}`,
  );
}

export function createConversation(
  input: Partial<DBConversation> & Pick<DBConversation, "participants">,
): Promise<DBConversation> {
  return api<DBConversation>("/conversations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateConversation(
  id: string,
  update: Partial<DBConversation>,
): Promise<DBConversation | null> {
  return api<DBConversation | null>(
    `/conversations/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(update),
    },
  );
}

export function getMessages(conversationId: string): Promise<DBMessage[]> {
  return api<DBMessage[]>(
    `/messages?conversationId=${encodeURIComponent(conversationId)}`,
  );
}

export function createMessage(
  input: Partial<DBMessage> &
    Pick<DBMessage, "conversation_id" | "sender_id">,
): Promise<DBMessage> {
  return api<DBMessage>("/messages", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateMessage(
  id: string,
  update: Partial<DBMessage>,
): Promise<DBMessage | null> {
  return api<DBMessage | null>(
    `/messages/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(update),
    },
  );
}

export function getUnreadMessageCounts(): Promise<UnreadMessageCount[]> {
  return fetchUnreadMessageCounts();
}
