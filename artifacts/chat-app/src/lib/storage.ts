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

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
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
      code?: string;
    };

    if (body.error) {
      throw new ApiError(body.error, response.status, body.code);
    }

    if (response.status === 404) {
      throw new ApiError(
        "MongoDB API is not deployed. Redeploy Vercel after adding the /api serverless function.",
        response.status,
      );
    }

    throw new ApiError(
      `MongoDB API request failed (${response.status}). Check Vercel function logs and production environment variables.`,
      response.status,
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
      code?: string;
    };

    throw new ApiError(
      body.error || `Media request failed (${response.status}).`,
      response.status,
      body.code,
    );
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

export type AuthResult = {
  token: string;
  user: DBUser;
};

export type RegistrationResult = {
  verificationRequired: true;
  email: string;
  message: string;
};

export type VerificationRequestResult = {
  verificationRequired?: boolean;
  alreadyVerified?: boolean;
  email?: string;
  message: string;
};

export type MessageResult = {
  message: string;
};

export type AccountDeletionRequestResult = {
  message: string;
  cooldownSeconds?: number;
};

export type ConversationActionResult = {
  success: true;
};

export type ConversationReadStatusResult = {
  success: true;
  read: boolean;
};

export function getMongoToken() {
  return window.localStorage.getItem(MONGO_TOKEN_KEY);
}

export function setMongoToken(token: string) {
  window.localStorage.setItem(MONGO_TOKEN_KEY, token);
}

export function clearMongoToken() {
  window.localStorage.removeItem(MONGO_TOKEN_KEY);
}

export function mongoLogin(
  email: string,
  password: string,
): Promise<AuthResult> {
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
}): Promise<RegistrationResult> {
  return api<RegistrationResult>("/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function mongoVerifyRegistration(
  email: string,
  code: string,
): Promise<AuthResult> {
  return api<AuthResult>("/auth/register/verify", {
    method: "POST",
    body: JSON.stringify({ email, code }),
  });
}

export function mongoResendRegistrationCode(
  email: string,
): Promise<MessageResult> {
  return api<MessageResult>("/auth/register/resend", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function mongoRequestEmailVerification(
  email: string,
  password: string,
): Promise<VerificationRequestResult> {
  return api<VerificationRequestResult>(
    "/auth/email/verification/request",
    {
      method: "POST",
      body: JSON.stringify({ email, password }),
    },
  );
}

export function mongoConfirmEmailVerification(
  email: string,
  code: string,
): Promise<AuthResult> {
  return api<AuthResult>("/auth/email/verification/confirm", {
    method: "POST",
    body: JSON.stringify({ email, code }),
  });
}

export function mongoForgotPassword(
  email: string,
): Promise<MessageResult> {
  return api<MessageResult>("/auth/password/forgot", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function mongoResetPassword(
  email: string,
  code: string,
  password: string,
): Promise<MessageResult> {
  return api<MessageResult>("/auth/password/reset", {
    method: "POST",
    body: JSON.stringify({ email, code, password }),
  });
}

export function mongoRequestAccountDeletionCode(): Promise<AccountDeletionRequestResult> {
  return api<AccountDeletionRequestResult>(
    "/auth/account-deletion/request",
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export function mongoConfirmAccountDeletionCode(
  code: string,
): Promise<MessageResult> {
  return api<MessageResult>("/auth/account-deletion/confirm", {
    method: "POST",
    body: JSON.stringify({ code }),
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

/**
 * Get the signed-in user's conversations.
 * archived=false returns active chats.
 * archived=true returns archived chats.
 */
export function getConversations(
  userId: string,
  archived = false,
): Promise<DBConversation[]> {
  const params = new URLSearchParams({
    userId,
  });

  if (archived) {
    params.set("archived", "true");
  }

  return api<DBConversation[]>(`/conversations?${params.toString()}`);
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

/**
 * Archive a conversation for the current user.
 * Other participants will still see the conversation.
 */
export function archiveConversation(
  conversationId: string,
): Promise<ConversationActionResult> {
  return api<ConversationActionResult>(
    `/conversations/${encodeURIComponent(conversationId)}/archive`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

/**
 * Restore an archived conversation to the current user's main chat list.
 */
export function unarchiveConversation(
  conversationId: string,
): Promise<ConversationActionResult> {
  return api<ConversationActionResult>(
    `/conversations/${encodeURIComponent(conversationId)}/unarchive`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

/**
 * Delete a conversation only from the current user's chat list.
 * Other participants' conversations are not deleted.
 */
export function deleteConversation(
  conversationId: string,
): Promise<void> {
  return api<void>(
    `/conversations/${encodeURIComponent(conversationId)}`,
    {
      method: "DELETE",
    },
  );
}

/**
 * Set the current user's read status for a conversation.
 */
export function setConversationReadStatus(
  conversationId: string,
  read: boolean,
): Promise<ConversationReadStatusResult> {
  return api<ConversationReadStatusResult>(
    `/conversations/${encodeURIComponent(conversationId)}/read-status`,
    {
      method: "POST",
      body: JSON.stringify({ read }),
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