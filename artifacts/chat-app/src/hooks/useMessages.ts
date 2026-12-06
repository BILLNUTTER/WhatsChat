
import { useState, useEffect, useRef } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/contexts/AuthContext";
import type { DBMessage, DBUser } from "@/lib/database.types";
import {
  createMessage,
  getMessages,
  getStorageMode,
  getUsers,
  updateConversation,
  updateMessage,
  uploadMedia,
} from "@/lib/storage";

export interface MessageWithSender extends DBMessage {
  sender: DBUser | null;
  reply_to_message: MessageWithSender | null;
  _optimistic?: boolean;
  _localMediaUrl?: string;
  _uploading?: boolean;
  _uploadError?: boolean;
}

const typingUsers = new Map<string, Map<string, { user: DBUser; expiry: number }>>();

function getMediaType(file: File): "image" | "video" | "audio" | "document" {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  return "document";
}

function getMessagePreview(content: string, mediaType?: string): string {
  if (content) return content.slice(0, 100);
  if (mediaType === "image") return "📷 Image";
  if (mediaType === "video") return "🎬 Video";
  if (mediaType === "audio") return "🎵 Audio";
  return "📎 Attachment";
}

export function useMessages(conversationId: string | null) {
  const { user, dbUser } = useAuth();
  const [messages, setMessages] = useState<MessageWithSender[]>([]);
  const [loading, setLoading] = useState(false);
  const [typingList, setTypingList] = useState<DBUser[]>([]);

  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const senderCache = useRef(new Map<string, { user: DBUser; expiresAt: number }>());
  const fetchInFlight = useRef(false);
  const pendingFiles = useRef(new Map<string, File>());
  const localMediaUrls = useRef(new Set<string>());

  const buildWithSenders = async (
    rawMessages: DBMessage[],
  ): Promise<MessageWithSender[]> => {
    const senderIds = [...new Set(rawMessages.map(m => m.sender_id))];
    const replyIds = rawMessages
      .filter(m => m.reply_to)
      .map(m => m.reply_to as string);

    const replyMap = new Map(
      rawMessages
        .filter(message => replyIds.includes(message.id))
        .map(message => [message.id, message]),
    );

    const replySenderIds = [...replyMap.values()].map(message => message.sender_id);
    const allIds = [...new Set([...senderIds, ...replySenderIds])];
    const now = Date.now();

    const missingIds = allIds.filter(id => {
      const cached = senderCache.current.get(id);
      return !cached || cached.expiresAt <= now;
    });

    if (missingIds.length > 0) {
      const users = await getUsers({ ids: missingIds });

      for (const profile of users) {
        senderCache.current.set(profile.id, {
          user: profile,
          expiresAt: now + 30_000,
        });
      }
    }

    const userMap = new Map(
      allIds.flatMap(id => {
        const cached = senderCache.current.get(id);
        return cached ? [[id, cached.user] as const] : [];
      }),
    );

    return rawMessages.map(m => ({
      ...m,
      sender: userMap.get(m.sender_id) ?? null,
      reply_to_message: m.reply_to
        ? {
            ...(replyMap.get(m.reply_to) ?? m),
            sender: userMap.get(replyMap.get(m.reply_to)?.sender_id ?? "") ?? null,
            reply_to_message: null,
          }
        : null,
    }));
  };

  const mergeFetchedMessages = (
    fetched: MessageWithSender[],
    current: MessageWithSender[],
  ): MessageWithSender[] => {
    const pending = current.filter(message => message._optimistic);

    const merged = [
      ...fetched,
      ...pending.filter(pendingMessage =>
        !fetched.some(serverMessage =>
          serverMessage.id === pendingMessage.id ||
          (
            serverMessage.sender_id === pendingMessage.sender_id &&
            serverMessage.content === pendingMessage.content &&
            (
              serverMessage.media_id === pendingMessage.media_id ||
              (
                Boolean(pendingMessage._localMediaUrl) &&
                serverMessage.media_type === pendingMessage.media_type
              )
            ) &&
            Math.abs(
              new Date(serverMessage.created_at).getTime() -
              new Date(pendingMessage.created_at).getTime(),
            ) < 30_000
          ),
        ),
      ),
    ];

    return merged.sort(
      (a, b) =>
        new Date(a.created_at).getTime() -
        new Date(b.created_at).getTime(),
    );
  };

  const fetchMessages = async () => {
    if (!conversationId || fetchInFlight.current) return;

    fetchInFlight.current = true;
    setLoading(true);

    try {
      const data = await getMessages(conversationId);
      const withSenders = await buildWithSenders(data);

      setMessages(current => mergeFetchedMessages(withSenders, current));
      setLoading(false);
      fetchInFlight.current = false;

      if (user) {
        try {
          const unread = data.filter(
            m => m.sender_id !== user.id && !m.read_by?.includes(user.id),
          );

          if (unread.length > 0) {
            await Promise.all(
              unread.map(msg =>
                updateMessage(msg.id, {
                  read_by: [...(msg.read_by ?? []), user.id],
                }),
              ),
            );
          }
        } catch (error) {
          console.warn("Could not update message read state", error);
        }
      }
    } catch (error) {
      console.warn("Could not refresh messages", error);
      setLoading(false);
      fetchInFlight.current = false;
    }
  };

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      return;
    }

    void fetchMessages();

    let cancelled = false;
    let messageTimer: number | undefined;
    let visibilityHandler: (() => void) | undefined;
    let msgChannel: ReturnType<typeof supabase.channel> | undefined;
    let typingChannel: ReturnType<typeof supabase.channel> | undefined;

    const attachRealtime = async () => {
      const mode = await getStorageMode();

      if (cancelled) return;

      if (mode === "mongodb") {
        visibilityHandler = () => {
          if (document.visibilityState === "visible") {
            void fetchMessages();
          }
        };

        messageTimer = window.setInterval(visibilityHandler, 5000);
        document.addEventListener("visibilitychange", visibilityHandler);
        window.addEventListener("focus", visibilityHandler);
        return;
      }

      if (!supabase) return;

      const uid = crypto.randomUUID();

      msgChannel = supabase
        .channel(`msgs-${conversationId}-${uid}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "messages",
            filter: `conversation_id=eq.${conversationId}`,
          },
          async payload => {
            const newMsg = payload.new as DBMessage;
            const built = await buildWithSenders([newMsg]);

            setMessages(prev => {
              const optimisticIdx = prev.findIndex(
                m =>
                  m._optimistic &&
                  m.sender_id === newMsg.sender_id &&
                  m.content === newMsg.content &&
                  (
                    m.media_id === newMsg.media_id ||
                    (Boolean(m._localMediaUrl) && m.media_type === newMsg.media_type)
                  ) &&
                  Math.abs(
                    new Date(m.created_at).getTime() -
                    new Date(newMsg.created_at).getTime(),
                  ) < 30_000,
              );

              if (optimisticIdx !== -1) {
                const next = [...prev];
                const oldMessage = next[optimisticIdx];

                if (oldMessage._localMediaUrl) {
                  URL.revokeObjectURL(oldMessage._localMediaUrl);
                  localMediaUrls.current.delete(oldMessage._localMediaUrl);
                }

                next[optimisticIdx] = built[0];
                return next;
              }

              if (prev.some(m => m.id === newMsg.id)) return prev;

              return [...prev, ...built];
            });
          },
        )
        .on(
          "postgres_changes",
          {
            event: "UPDATE",
            schema: "public",
            table: "messages",
            filter: `conversation_id=eq.${conversationId}`,
          },
          payload => {
            const updated = payload.new as DBMessage;

            setMessages(prev =>
              prev.map(m =>
                m.id === updated.id
                  ? { ...m, ...updated, _optimistic: false }
                  : m,
              ),
            );
          },
        )
        .subscribe();

      typingChannel = supabase
        .channel(`typing-bc-${conversationId}-${uid}`)
        .on("broadcast", { event: "typing" }, async ({ payload }) => {
          if (!payload?.userId || payload.userId === user?.id) return;

          const typingUser = (await getUsers({ ids: [payload.userId] }))[0];
          if (!typingUser) return;

          if (!typingUsers.has(conversationId)) {
            typingUsers.set(conversationId, new Map());
          }

          const convTyping = typingUsers.get(conversationId)!;

          convTyping.set(payload.userId, {
            user: typingUser,
            expiry: Date.now() + 4000,
          });

          setTypingList(
            [...convTyping.values()]
              .filter(t => t.expiry > Date.now())
              .map(t => t.user),
          );

          setTimeout(() => {
            convTyping.delete(payload.userId);

            setTypingList(
              [...convTyping.values()]
                .filter(t => t.expiry > Date.now())
                .map(t => t.user),
            );
          }, 4000);
        })
        .subscribe();

      typingChannelRef.current = typingChannel;
    };

    void attachRealtime();

    return () => {
      cancelled = true;

      if (messageTimer) window.clearInterval(messageTimer);

      if (visibilityHandler) {
        document.removeEventListener("visibilitychange", visibilityHandler);
        window.removeEventListener("focus", visibilityHandler);
      }

      if (msgChannel) void supabase?.removeChannel(msgChannel);
      if (typingChannel) void supabase?.removeChannel(typingChannel);

      typingUsers.delete(conversationId);
      setTypingList([]);
    };
  }, [conversationId, user]);

  useEffect(() => {
    return () => {
      for (const url of localMediaUrls.current) {
        URL.revokeObjectURL(url);
      }

      localMediaUrls.current.clear();
      pendingFiles.current.clear();
    };
  }, []);

  const finishMediaMessage = async (
    tempId: string,
    file: File,
    content: string | null,
    replyToId: string | null,
  ): Promise<string | null> => {
    if (!conversationId || !user) return "Message not sent.";

    try {
      const uploadedMedia = await uploadMedia(file, conversationId);

      const inserted = await createMessage({
        conversation_id: conversationId,
        sender_id: user.id,
        content,
        reply_to: replyToId,
        read_by: [user.id],
        media_id: uploadedMedia.media_id,
        media_type: uploadedMedia.media_type,
        media_name: uploadedMedia.media_name,
        media_mime_type: uploadedMedia.media_mime_type,
        media_size: uploadedMedia.media_size,
      });

      setMessages(prev => {
        const existingServerMessage = prev.find(
          message => message.id === inserted.id,
        );

        if (existingServerMessage) {
          return prev.filter(message => message.id !== tempId);
        }

        return prev.map(message => {
          if (message.id !== tempId) return message;

          if (message._localMediaUrl) {
            URL.revokeObjectURL(message._localMediaUrl);
            localMediaUrls.current.delete(message._localMediaUrl);
          }

          return {
            ...message,
            ...inserted,
            sender: dbUser,
            _localMediaUrl: undefined,
            _uploading: false,
            _uploadError: false,
            _optimistic: false,
          };
        });
      });

      pendingFiles.current.delete(tempId);

      void updateConversation(conversationId, {
        last_message: getMessagePreview(
          inserted.content ?? "",
          uploadedMedia.media_type,
        ),
        last_message_at: new Date().toISOString(),
      }).catch(error =>
        console.warn("Could not update conversation preview", error),
      );

      return null;
    } catch (error) {
      setMessages(prev =>
        prev.map(message =>
          message.id === tempId
            ? {
                ...message,
                _uploading: false,
                _uploadError: true,
                _optimistic: true,
              }
            : message,
        ),
      );

      return error instanceof Error ? error.message : "Attachment upload failed.";
    }
  };

  const sendMessage = async (
    content: string,
    replyToId?: string,
    file?: File,
  ): Promise<string | null> => {
    const trimmedContent = content.trim();

    if (!conversationId || !user || (!trimmedContent && !file)) {
      return "Message not sent.";
    }

    const tempId = `temp-${Date.now()}-${Math.random()}`;
    const timestamp = new Date().toISOString();
    const localMediaUrl = file ? URL.createObjectURL(file) : undefined;
    const mediaType = file ? getMediaType(file) : undefined;

    if (localMediaUrl) {
      localMediaUrls.current.add(localMediaUrl);
    }

    const optimistic: MessageWithSender = {
      id: tempId,
      conversation_id: conversationId,
      sender_id: user.id,
      content: trimmedContent || null,
      reply_to: replyToId ?? null,
      reply_to_message: null,
      read_by: [user.id],
      is_system: false,
      is_edited: false,
      audio_url: null,
      expires_at: null,
      media_id: null,
      media_type: mediaType ?? null,
      media_name: file?.name ?? null,
      media_mime_type: file?.type || null,
      media_size: file?.size ?? null,
      media_expires_at: null,
      both_read_at: null,
      created_at: timestamp,
      updated_at: timestamp,
      sender: dbUser,
      _optimistic: true,
      _localMediaUrl: localMediaUrl,
      _uploading: Boolean(file),
      _uploadError: false,
    };

    setMessages(prev => [...prev, optimistic]);

    void updateConversation(conversationId, {
      last_message: getMessagePreview(trimmedContent, mediaType),
      last_message_at: timestamp,
    }).catch(error =>
      console.warn("Could not update conversation preview", error),
    );

    stopTyping();

    if (file) {
      pendingFiles.current.set(tempId, file);

      // Upload in the background. The message is already visible locally.
      void finishMediaMessage(
        tempId,
        file,
        trimmedContent || null,
        replyToId ?? null,
      );

      return null;
    }

    try {
      const inserted = await createMessage({
        conversation_id: conversationId,
        sender_id: user.id,
        content: trimmedContent || null,
        reply_to: replyToId ?? null,
        read_by: [user.id],
      });

      setMessages(prev =>
        prev.map(message =>
          message.id === tempId
            ? {
                ...message,
                ...inserted,
                sender: dbUser,
                _optimistic: false,
              }
            : message,
        ),
      );

      return null;
    } catch (error) {
      setMessages(prev => prev.filter(message => message.id !== tempId));

      return error instanceof Error ? error.message : "Message not sent.";
    }
  };

  const retryMessage = async (messageId: string): Promise<string | null> => {
    const file = pendingFiles.current.get(messageId);
    const message = messages.find(item => item.id === messageId);

    if (!file) return "This attachment is no longer available to retry.";

    setMessages(prev =>
      prev.map(item =>
        item.id === messageId
          ? { ...item, _uploading: true, _uploadError: false }
          : item,
      ),
    );

    return finishMediaMessage(
      messageId,
      file,
      message?.content ?? null,
      message?.reply_to ?? null,
    );
  };

  const deleteMessage = async (messageId: string) => {
    const localMessage = messages.find(message => message.id === messageId);

    if (localMessage?._localMediaUrl) {
      URL.revokeObjectURL(localMessage._localMediaUrl);
      localMediaUrls.current.delete(localMessage._localMediaUrl);
    }

    pendingFiles.current.delete(messageId);

    if (messageId.startsWith("temp-")) {
      setMessages(prev => prev.filter(message => message.id !== messageId));
      return;
    }

    await updateMessage(messageId, {
      content: null,
      is_edited: true,
    });
  };

  const startTyping = async () => {
    if (!conversationId || !user || !typingChannelRef.current) return;

    typingChannelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: { userId: user.id },
    });

    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);

    typingTimerRef.current = setTimeout(stopTyping, 3500);
  };

  const stopTyping = () => {
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
  };

  return {
    messages,
    loading,
    typingUsers: typingList,
    sendMessage,
    retryMessage,
    deleteMessage,
    startTyping,
    stopTyping,
    refetch: fetchMessages,
  };
}
