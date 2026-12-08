
import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  MoreVertical,
  Send,
  Paperclip,
  Image,
  X,
  Reply,
  Trash2,
  ChevronDown,
  ArrowLeft,
  Clock,
  FileText,
  Download,
} from "lucide-react";
import { Avatar } from "./Avatar";
import { useAuth } from "@/contexts/AuthContext";
import { useMessages, type MessageWithSender } from "@/hooks/useMessages";
import type { ConversationWithDetails } from "@/hooks/useConversations";
import { useToast } from "@/hooks/use-toast";
import {
  blockedMessageError,
  containsPhoneNumber,
} from "@/lib/contentPolicy";
import {
  getMediaBlob,
  getMongoToken,
  MAX_MEDIA_SIZE,
} from "@/lib/storage";
import { format, isToday, isYesterday } from "date-fns";

interface ChatWindowProps {
  conversationId: string;
  conversation: ConversationWithDetails | null;
  onConversationActivity?: (
    id: string,
    preview: string,
    createdAt: string,
  ) => void;
  onBack?: () => void;
}

export function ChatWindow({
  conversationId,
  conversation,
  onConversationActivity,
  onBack,
}: ChatWindowProps) {
  const { user } = useAuth();
  const { toast } = useToast();

  const {
    messages,
    loading,
    typingUsers,
    sendMessage,
    retryMessage,
    deleteMessage,
    startTyping,
    stopTyping,
  } = useMessages(conversationId);

  const [input, setInput] = useState("");
  const [replyTo, setReplyTo] = useState<MessageWithSender | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [showMenu, setShowMenu] = useState(false);
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [chatSearch, setChatSearch] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [clearingChat, setClearingChat] = useState(false);

  const [hiddenMessageIds, setHiddenMessageIds] = useState<Set<string>>(
    () => new Set(),
  );

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const chatSearchRef = useRef<HTMLInputElement>(null);

  const conv = conversation;
  const otherUser = conv?.other_user;

  const chatName = conv?.is_group
    ? (conv.group_name ?? "Group")
    : (otherUser?.name ?? "Unknown");

  const chatPic = conv?.is_group
    ? conv.group_photo
    : otherUser?.profile_picture;

  const isOnline = (lastSeen?: string | null) => {
    if (!lastSeen) return false;

    return Date.now() - new Date(lastSeen).getTime() < 5 * 60 * 1000;
  };

  const lastSeenText = (lastSeen?: string | null): string => {
    if (!lastSeen) return "";

    const date = new Date(lastSeen);

    if (isToday(date)) {
      return `last seen today at ${format(date, "HH:mm")}`;
    }

    if (isYesterday(date)) {
      return `last seen yesterday at ${format(date, "HH:mm")}`;
    }

    return `last seen ${format(date, "dd/MM/yy")} at ${format(date, "HH:mm")}`;
  };

  const statusText = conv?.is_group
    ? `${conv.participants.length} participants`
    : otherUser
      ? isOnline(otherUser.last_seen)
        ? "online"
        : lastSeenText(otherUser.last_seen)
      : "";

  useEffect(() => {
    const messagesPane = containerRef.current;

    if (!messagesPane) return;

    messagesPane.scrollTo({
      top: messagesPane.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  useEffect(() => {
    setHiddenMessageIds(new Set());
    setHoveredId(null);
    setReplyTo(null);
    setShowMenu(false);
    setShowChatSearch(false);
    setChatSearch("");
    setClearingChat(false);
    setSendError(null);
    setSelectedFile(null);
    setInput("");
  }, [conversationId]);

  const handleScroll = () => {
    const messagesPane = containerRef.current;

    if (!messagesPane) return;

    const {
      scrollTop,
      scrollHeight,
      clientHeight,
    } = messagesPane;

    setShowScrollBtn(
      scrollHeight - scrollTop - clientHeight > 200,
    );
  };

  const scrollToBottom = () => {
    const messagesPane = containerRef.current;

    if (!messagesPane) return;

    messagesPane.scrollTo({
      top: messagesPane.scrollHeight,
      behavior: "smooth",
    });
  };

  const handleSend = async () => {
    const content = input.trim();
    const file = selectedFile;
    const replyId = replyTo?.id;

    if (!content && !file) return;
    if (uploading) return;

    if (containsPhoneNumber(content)) {
      setSendError(blockedMessageError);
      inputRef.current?.focus();
      return;
    }

    setSendError(null);

    const preview =
      content ||
      (file?.type.startsWith("image/")
        ? "📷 Image"
        : file?.type.startsWith("video/")
          ? "🎬 Video"
          : file?.type.startsWith("audio/")
            ? "🎵 Audio"
            : file
              ? "📎 Attachment"
              : "");

    const sendPromise = sendMessage(
      content,
      replyId,
      file ?? undefined,
    );

    setInput("");
    setSelectedFile(null);
    setReplyTo(null);
    setUploading(Boolean(file));

    onConversationActivity?.(
      conversationId,
      preview.slice(0, 100),
      new Date().toISOString(),
    );

    inputRef.current?.focus();

    try {
      const error = await sendPromise;

      if (error) {
        setSendError(error);
      }
    } catch (error) {
      setSendError(
        error instanceof Error
          ? error.message
          : "Failed to send message.",
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRetry = async (messageId: string) => {
    setSendError(null);

    try {
      const error = await retryMessage(messageId);

      if (error) {
        setSendError(error);
      }
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Upload failed.",
      );
    }
  };

  const openChatSearch = () => {
    setShowMenu(false);
    setShowChatSearch(true);

    window.setTimeout(() => {
      chatSearchRef.current?.focus();
    }, 0);
  };

  const handleFileSelected = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0] ?? null;

    if (file) {
      if (file.size <= 0) {
        setSendError("This file is empty.");
        event.target.value = "";
        return;
      }

      if (file.size > MAX_MEDIA_SIZE) {
        setSendError("Files cannot exceed 25 MB.");
        event.target.value = "";
        return;
      }

      setSelectedFile(file);
      setSendError(null);
      inputRef.current?.focus();
    }

    event.target.value = "";
  };

  const handleKeyDown = (
    event: React.KeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  };

  const handleDeleteForEveryone = async (messageId: string) => {
    try {
      await deleteMessage(messageId);
      setHoveredId(null);
    } catch {
      setSendError("Failed to delete message.");
    }
  };

  const handleDeleteForMe = async (messageId: string) => {
    setSendError(null);

    try {
      const token = getMongoToken();

      if (!token) {
        throw new Error("Sign in required.");
      }

      const response = await fetch(
        `/api/messages/${encodeURIComponent(messageId)}/hide`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
        },
      );

      if (!response.ok) {
        throw new Error("Failed to delete message.");
      }

      setHiddenMessageIds((previous) => {
        const next = new Set(previous);
        next.add(messageId);
        return next;
      });

      if (replyTo?.id === messageId) {
        setReplyTo(null);
      }

      setHoveredId(null);
    } catch {
      setSendError("Failed to delete message. Please try again.");
    }
  };

  const handleClearChat = async () => {
    if (clearingChat) return;

    setShowMenu(false);
    setSendError(null);
    setClearingChat(true);

    try {
      const token = getMongoToken();

      if (!token) {
        throw new Error("Sign in required.");
      }

      const response = await fetch(
        `/api/conversations/${encodeURIComponent(conversationId)}/clear`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
        },
      );

      if (!response.ok) {
        throw new Error("Failed to clear chat.");
      }

      setHiddenMessageIds((previous) => {
        const next = new Set(previous);

        for (const message of messages) {
          next.add(message.id);
        }

        return next;
      });

      setReplyTo(null);
      setHoveredId(null);
      setChatSearch("");
      setShowChatSearch(false);

      toast({
        title: "Chat cleared",
        description: "Messages have been cleared from your chat.",
        duration: 1000,
      });
    } catch {
      toast({
        title: "Could not clear chat",
        description: "Please try again.",
        variant: "destructive",
        duration: 1000,
      });
    } finally {
      setClearingChat(false);
    }
  };

  const getDateLabel = (date: Date) => {
    if (isToday(date)) return "Today";
    if (isYesterday(date)) return "Yesterday";

    return format(date, "MMMM d, yyyy");
  };

  const groupedMessages = messages.reduce<
    { date: string; messages: MessageWithSender[] }[]
  >((acc, message) => {
    const date = getDateLabel(new Date(message.created_at));
    const last = acc[acc.length - 1];

    if (last?.date === date) {
      last.messages.push(message);
    } else {
      acc.push({
        date,
        messages: [message],
      });
    }

    return acc;
  }, []);

  const normalizedChatSearch = chatSearch.trim().toLowerCase();

  const visibleGroupedMessages = groupedMessages
    .map((group) => ({
      ...group,
      messages: group.messages.filter((message) => {
        if (hiddenMessageIds.has(message.id)) return false;

        return (
          !normalizedChatSearch ||
          `${message.content ?? ""} ${message.sender?.name ?? ""}`
            .toLowerCase()
            .includes(normalizedChatSearch)
        );
      }),
    }))
    .filter((group) => group.messages.length > 0);

  return (
    <div
      ref={rootRef}
      className="
        chat-window-boundary
        relative isolate z-0
        flex h-full max-h-full min-h-0
        w-full min-w-0 max-w-full
        flex-1 flex-col
        overflow-hidden overscroll-none
        bg-[#efeae2] dark:bg-gray-950
        [contain:layout_paint]
      "
    >
      {/* Chat header */}
      <div className="chat-mobile-header relative z-10 flex min-h-16 w-full min-w-0 max-w-full flex-none items-center gap-2 overflow-hidden border-b border-gray-200 bg-[#f0f2f5] px-2 shadow-sm dark:border-gray-800 dark:bg-gray-900 sm:px-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="flex-shrink-0 rounded-full p-1.5 text-gray-600 transition-colors hover:bg-gray-200 dark:text-gray-300 dark:hover:bg-gray-800 md:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}

        <Avatar
          src={chatPic}
          name={chatName}
          size="md"
          online={
            !conv?.is_group
              ? otherUser?.last_seen
                ? isOnline(otherUser.last_seen)
                : undefined
              : undefined
          }
        />

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-gray-900 dark:text-white">
            {chatName}
          </h2>

          <p
            className={`truncate text-xs ${
              isOnline(otherUser?.last_seen) && !conv?.is_group
                ? "text-[#128C7E]"
                : "text-gray-500 dark:text-gray-400"
            }`}
          >
            {statusText}
          </p>
        </div>

        <div className="flex flex-shrink-0 items-center gap-0.5 sm:gap-1">
          <button
            type="button"
            onClick={openChatSearch}
            aria-label="Search this chat"
            className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-200 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            <Search className="h-5 w-5" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowMenu((value) => !value)}
              aria-label="Chat options"
              aria-expanded={showMenu}
              className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-200 dark:text-gray-400 dark:hover:bg-gray-800"
            >
              <MoreVertical className="h-5 w-5" />
            </button>

            {showMenu && (
              <div className="absolute right-0 top-11 z-20 w-56 min-w-[13rem] overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-2xl dark:border-gray-700 dark:bg-gray-800">
                <button
                  type="button"
                  onClick={openChatSearch}
                  className="w-full whitespace-nowrap px-4 py-3 text-left text-sm text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  Search in chat
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    scrollToBottom();
                  }}
                  className="w-full whitespace-nowrap px-4 py-3 text-left text-sm text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  Scroll to latest
                </button>

                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />

                <button
                  type="button"
                  onClick={() => void handleClearChat()}
                  disabled={clearingChat}
                  className="w-full whitespace-nowrap px-4 py-3 text-left text-sm text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  {clearingChat ? "Clearing chat..." : "Clear chat"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Chat search */}
      {showChatSearch && (
        <div className="relative z-10 flex h-12 w-full min-w-0 max-w-full flex-none items-center gap-2 overflow-hidden border-b border-gray-200 bg-white px-3 dark:border-gray-800 dark:bg-gray-900">
          <Search className="h-4 w-4 flex-shrink-0 text-gray-400" />

          <input
            ref={chatSearchRef}
            value={chatSearch}
            onChange={(event) => setChatSearch(event.target.value)}
            placeholder="Search messages"
            className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 focus:outline-none dark:text-white"
          />

          {chatSearch && (
            <span className="flex-shrink-0 text-xs text-gray-400">
              {visibleGroupedMessages.reduce(
                (count, group) => count + group.messages.length,
                0,
              )}{" "}
              found
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              setShowChatSearch(false);
              setChatSearch("");
            }}
            aria-label="Close chat search"
            className="flex-shrink-0 p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Messages area */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="
          relative isolate z-0
          flex min-h-0 min-w-0 w-full max-w-full
          flex-1 basis-0 flex-col
          overflow-x-hidden overflow-y-auto
          overscroll-contain
          px-3 pb-4 pt-4 sm:px-4
        "
        style={{
          backgroundColor: "#efeae2",
          backgroundImage:
            'url("data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'none\' fill-rule=\'evenodd\'%3E%3Cg fill=\'%23000000\' fill-opacity=\'0.03\'%3E%3Cpath d=\'M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z\'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")',
        }}
      >
        {loading && messages.length === 0 ? (
          <div className="flex min-h-40 flex-1 items-center justify-center">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#128C7E] border-t-transparent" />
          </div>
        ) : (
          <>
            {visibleGroupedMessages.map(
              ({ date, messages: dayMessages }) => (
                <div key={date} className="w-full min-w-0 max-w-full">
                  <div className="my-4 flex justify-center">
                    <span className="rounded-full bg-white/80 px-3 py-1 text-xs text-gray-500 shadow-sm dark:bg-gray-800/80 dark:text-gray-400">
                      {date}
                    </span>
                  </div>

                  {dayMessages.map((message, index) => {
                    const isMe = message.sender_id === user?.id;

                    const showAvatar =
                      !isMe &&
                      (index === 0 ||
                        dayMessages[index - 1]?.sender_id !==
                          message.sender_id);

                    const isConsecutive =
                      index > 0 &&
                      dayMessages[index - 1]?.sender_id ===
                        message.sender_id;

                    return (
                      <MessageBubble
                        key={message.id}
                        msg={message}
                        isMe={isMe}
                        showAvatar={showAvatar}
                        isConsecutive={isConsecutive}
                        isGroup={conv?.is_group ?? false}
                        recipientOnline={
                          !conv?.is_group && conv?.other_user
                            ? isOnline(conv.other_user.last_seen)
                            : false
                        }
                        isHovered={hoveredId === message.id}
                        boundaryRef={rootRef}
                        onHover={setHoveredId}
                        onReply={setReplyTo}
                        onDeleteForEveryone={handleDeleteForEveryone}
                        onDeleteForMe={handleDeleteForMe}
                        onRetry={handleRetry}
                      />
                    );
                  })}
                </div>
              ),
            )}

            {typingUsers.length > 0 && (
              <div className="mt-2 flex min-w-0 items-center gap-2">
                <Avatar
                  src={typingUsers[0].profile_picture}
                  name={typingUsers[0].name}
                  size="sm"
                />

                <div className="rounded-2xl rounded-bl-none bg-white px-4 py-3 shadow-sm dark:bg-gray-800">
                  <div className="flex items-center gap-1">
                    <span
                      className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
                      style={{ animationDelay: "0ms" }}
                    />
                    <span
                      className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
                      style={{ animationDelay: "150ms" }}
                    />
                    <span
                      className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
                      style={{ animationDelay: "300ms" }}
                    />
                  </div>
                </div>

                <span className="min-w-0 truncate text-xs text-gray-500">
                  {typingUsers[0].name} is typing...
                </span>
              </div>
            )}

            {normalizedChatSearch &&
              visibleGroupedMessages.length === 0 && (
                <p className="py-8 text-center text-sm text-gray-500 dark:text-gray-400">
                  No matching messages
                </p>
              )}
          </>
        )}
      </div>

      {/* Scroll to latest */}
      {showScrollBtn && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label="Scroll to latest message"
          className="absolute bottom-24 right-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-gray-600 shadow-lg transition-colors hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 sm:right-6"
        >
          <ChevronDown className="h-5 w-5" />
        </button>
      )}

      {/* Send error */}
      {sendError && (
        <div
          role="alert"
          className="relative z-10 w-full min-w-0 flex-none border-t border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-600 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400"
        >
          {sendError}
        </div>
      )}

      {/* Reply preview */}
      {replyTo && (
        <div className="relative z-10 flex w-full min-w-0 flex-none items-center gap-3 overflow-hidden border-t border-gray-200 bg-white px-3 py-2 sm:px-4 dark:border-gray-800 dark:bg-gray-900">
          <div className="min-w-0 flex-1 rounded-lg border-l-4 border-[#128C7E] bg-[#f0f2f5] px-3 py-2 dark:bg-gray-800">
            <p className="text-xs font-semibold text-[#128C7E]">
              {replyTo.sender?.name}
            </p>

            <p className="truncate text-xs text-gray-600 dark:text-gray-400">
              {replyTo.content ?? "Message"}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setReplyTo(null)}
            aria-label="Cancel reply"
            className="flex-shrink-0 p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Message composer */}
      <div className="relative z-10 flex w-full min-w-0 max-w-full flex-none items-end gap-1 overflow-hidden bg-[#f0f2f5] px-2 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:gap-3 sm:px-4 dark:bg-gray-900">
        <div className="flex flex-shrink-0 items-center gap-0.5 sm:gap-1">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={handleFileSelected}
          />

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleFileSelected}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach a file"
            disabled={uploading}
            className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-200 disabled:opacity-50 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            <Paperclip className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            aria-label="Attach an image"
            disabled={uploading}
            className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-200 disabled:opacity-50 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            <Image className="h-5 w-5" />
          </button>
        </div>

        <div className="relative flex min-h-11 min-w-0 flex-1 items-end rounded-2xl bg-white shadow-sm dark:bg-gray-800">
          {selectedFile && (
            <SelectedFilePreview
              file={selectedFile}
              onRemove={() => setSelectedFile(null)}
            />
          )}

          <textarea
            ref={inputRef}
            data-testid="input-message"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              startTyping();
            }}
            onKeyDown={handleKeyDown}
            onBlur={stopTyping}
            placeholder="Type a message"
            rows={1}
            className="max-h-32 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-3 py-3 text-sm text-gray-900 placeholder-gray-400 focus:outline-none sm:px-4 dark:text-white"
          />
        </div>

        <button
          type="button"
          data-testid="button-send"
          onClick={() => void handleSend()}
          disabled={(!input.trim() && !selectedFile) || uploading}
          aria-label={uploading ? "Uploading attachment" : "Send message"}
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-[#128C7E] shadow-sm transition-colors hover:bg-[#0f7066] disabled:bg-gray-300 dark:disabled:bg-gray-700"
        >
          {uploading ? (
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
          ) : (
            <Send className="h-5 w-5 text-white" />
          )}
        </button>
      </div>
    </div>
  );
}

function SelectedFilePreview({
  file,
  onRemove,
}: {
  file: File;
  onRemove: () => void;
}) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file.type.startsWith("image/")) {
      setPreviewUrl(null);
      return;
    }

    const url = URL.createObjectURL(file);
    setPreviewUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div className="absolute bottom-full left-0 right-0 z-30 mb-2 flex min-w-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700 shadow-lg dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200">
      {previewUrl ? (
        <img
          src={previewUrl}
          alt="Selected attachment"
          className="h-10 w-10 flex-shrink-0 rounded object-cover"
        />
      ) : (
        <FileText className="h-5 w-5 flex-shrink-0 text-[#128C7E]" />
      )}

      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{file.name}</p>
        <p className="text-gray-400">
          {(file.size / (1024 * 1024)).toFixed(2)} MB
        </p>
      </div>

      <CheckIcon />

      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove selected file"
        className="flex-shrink-0 p-0.5 text-gray-400 hover:text-red-500"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      className="flex-shrink-0 text-[#128C7E]"
    >
      <path
        d="M3 8l3 3 7-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface BubbleProps {
  msg: MessageWithSender;
  isMe: boolean;
  showAvatar: boolean;
  isConsecutive: boolean;
  isGroup: boolean;
  recipientOnline: boolean;
  isHovered: boolean;
  boundaryRef: React.RefObject<HTMLDivElement | null>;
  onHover: (id: string | null) => void;
  onReply: (msg: MessageWithSender) => void;
  onDeleteForEveryone: (id: string) => void;
  onDeleteForMe: (id: string) => void;
  onRetry: (id: string) => void;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

function MessageBubble({
  msg,
  isMe,
  showAvatar,
  isConsecutive,
  isGroup,
  recipientOnline,
  isHovered,
  boundaryRef,
  onHover,
  onReply,
  onDeleteForEveryone,
  onDeleteForMe,
  onRetry,
}: BubbleProps) {
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] =
    useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swipeHandled = useRef(false);

  const isDeleted =
    msg.content === null && msg.is_edited && !msg.media_id;

  const isSystem = msg.is_system;

  const updateMenuPosition = () => {
    const trigger = triggerRef.current;
    const boundary = boundaryRef.current;

    if (!trigger || !boundary) return;

    const triggerRect = trigger.getBoundingClientRect();
    const boundaryRect = boundary.getBoundingClientRect();

    const edgePadding = 8;
    const preferredWidth = 208;

    const availableWidth = Math.max(
      160,
      boundaryRect.width - edgePadding * 2,
    );

    const width = Math.min(preferredWidth, availableWidth);

    const minLeft = boundaryRect.left + edgePadding;
    const maxLeft = boundaryRect.right - width - edgePadding;

    const left = Math.max(
      minLeft,
      Math.min(triggerRect.right - width, maxLeft),
    );

    const estimatedHeight = menuRef.current?.offsetHeight ?? 112;

    const availableHeight = Math.max(
      80,
      boundaryRect.height - edgePadding * 2,
    );

    const maxHeight = availableHeight;

    const belowTop = triggerRect.bottom + 8;
    const aboveTop = triggerRect.top - estimatedHeight - 8;

    const fitsBelow =
      belowTop + estimatedHeight <= boundaryRect.bottom - edgePadding;

    const top = fitsBelow
      ? belowTop
      : Math.max(
          boundaryRect.top + edgePadding,
          aboveTop,
        );

    setMenuPosition({
      top,
      left,
      width,
      maxHeight,
    });
  };

  useEffect(() => {
    if (!actionMenuOpen) {
      setMenuPosition(null);
      return;
    }

    const update = () => updateMenuPosition();

    update();

    const animationFrame = window.requestAnimationFrame(update);

    const boundary = boundaryRef.current;

    window.addEventListener("resize", update);

    boundary?.addEventListener("scroll", update, true);

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;

      if (
        !menuRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        setActionMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActionMenuOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(animationFrame);
      window.removeEventListener("resize", update);
      boundary?.removeEventListener("scroll", update, true);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [actionMenuOpen, boundaryRef]);

  useEffect(() => {
    return () => {
      if (longPressTimer.current) {
        clearTimeout(longPressTimer.current);
      }
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleTouchStart = (
    event: React.TouchEvent<HTMLDivElement>,
  ) => {
    if (isDeleted || event.touches.length !== 1) return;

    const touch = event.touches[0];

    touchStart.current = {
      x: touch.clientX,
      y: touch.clientY,
    };

    swipeHandled.current = false;
    clearLongPress();

    longPressTimer.current = setTimeout(() => {
      setActionMenuOpen(true);
      onHover(msg.id);
    }, 550);
  };

  const handleTouchMove = (
    event: React.TouchEvent<HTMLDivElement>,
  ) => {
    const start = touchStart.current;

    if (!start || event.touches.length !== 1) return;

    const touch = event.touches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;

    if (Math.abs(deltaX) > 10 || Math.abs(deltaY) > 10) {
      clearLongPress();
    }

    if (
      !swipeHandled.current &&
      deltaX > 65 &&
      Math.abs(deltaY) < 45 &&
      !isDeleted
    ) {
      swipeHandled.current = true;
      setActionMenuOpen(false);
      onHover(null);
      onReply(msg);
    }
  };

  const handleTouchEnd = () => {
    clearLongPress();
    touchStart.current = null;
  };

  const handleReply = () => {
    setActionMenuOpen(false);
    onHover(null);
    onReply(msg);
  };

  const handleDeleteForMe = () => {
    setActionMenuOpen(false);
    onHover(null);
    onDeleteForMe(msg.id);
  };

  const handleDeleteForEveryone = () => {
    setActionMenuOpen(false);
    onHover(null);
    onDeleteForEveryone(msg.id);
  };

  if (isSystem) {
    return (
      <div className="my-2 flex min-w-0 justify-center">
        <span className="max-w-full rounded-full bg-[#d9fdd3] px-3 py-1 text-center text-xs text-gray-600 shadow-sm dark:bg-[#005c4b]/40 dark:text-gray-300">
          {msg.content}
        </span>
      </div>
    );
  }

  const bubbleClass = isMe
    ? "bg-[#dcf8c6] dark:bg-[#005c4b] rounded-2xl rounded-tr-none"
    : "bg-white dark:bg-gray-800 rounded-2xl rounded-tl-none";

  const isRead = msg.read_by && msg.read_by.length > 1;

  const active = isHovered || actionMenuOpen;

  return (
    <div
      className={`
        relative mb-1 flex w-full min-w-0 max-w-full items-end gap-2
        ${isMe ? "flex-row-reverse" : "flex-row"}
        ${isConsecutive ? "mt-0.5" : "mt-3"}
        ${active ? "z-10" : "z-0"}
      `}
      onMouseEnter={() => onHover(msg.id)}
      onMouseLeave={() => {
        if (!actionMenuOpen) {
          onHover(null);
        }
      }}
    >
      {!isMe && (
        <div className="w-8 flex-shrink-0">
          {showAvatar && (
            <Avatar
              src={msg.sender?.profile_picture}
              name={msg.sender?.name ?? "?"}
              size="sm"
            />
          )}
        </div>
      )}

      <div
        className={`
          group relative min-w-0
          max-w-[calc(100%-2.5rem)]
          sm:max-w-[75%] lg:max-w-[65%]
          ${active ? "z-10" : "z-0"}
        `}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{ touchAction: "pan-y" }}
      >
        {!isDeleted && (
          <div
            className={`
              absolute -top-3 right-2 z-10
              transition-opacity duration-150
              opacity-100
              sm:opacity-0
              sm:group-hover:opacity-100
              sm:group-focus-within:opacity-100
              ${active ? "sm:opacity-100" : ""}
            `}
          >
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setActionMenuOpen((value) => !value)}
              aria-label="Message options"
              aria-haspopup="menu"
              aria-expanded={actionMenuOpen}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-gray-600 shadow-lg ring-1 ring-black/5 transition-colors hover:bg-gray-100 focus:outline-none focus:ring-2 focus:ring-[#128C7E] dark:bg-gray-700 dark:text-gray-200 dark:ring-white/10 dark:hover:bg-gray-600"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        )}

        {actionMenuOpen &&
          !isDeleted &&
          menuPosition &&
          createPortal(
            <div
              ref={menuRef}
              role="menu"
              onMouseEnter={() => onHover(msg.id)}
              style={{
                position: "fixed",
                top: menuPosition.top,
                left: menuPosition.left,
                width: menuPosition.width,
                maxHeight: menuPosition.maxHeight,
                zIndex: 10000,
              }}
              className="
                overflow-y-auto overscroll-contain
                rounded-xl border border-gray-200
                bg-white py-1.5 shadow-2xl
                ring-1 ring-black/5
                dark:border-gray-700 dark:bg-gray-800
                dark:ring-white/10
              "
            >
              <button
                type="button"
                role="menuitem"
                onClick={handleReply}
                className="flex min-h-11 w-full items-center gap-3 whitespace-nowrap px-4 py-3 text-left text-sm text-gray-700 transition-colors hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                <Reply className="h-4 w-4 flex-shrink-0" />
                <span>Reply</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={handleDeleteForMe}
                className="flex min-h-11 w-full items-center gap-3 whitespace-nowrap px-4 py-3 text-left text-sm text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
              >
                <Trash2 className="h-4 w-4 flex-shrink-0" />
                <span>Delete for me</span>
              </button>

              {isMe && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleDeleteForEveryone}
                  className="flex min-h-11 w-full items-center gap-3 whitespace-nowrap px-4 py-3 text-left text-sm text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-4 w-4 flex-shrink-0" />
                  <span>Delete for everyone</span>
                </button>
              )}
            </div>,
            document.body,
          )}

        <div className={`min-w-0 max-w-full break-words px-3 py-2 shadow-sm ${bubbleClass}`}>
          {isGroup && !isMe && showAvatar && (
            <p className="mb-1 break-words text-xs font-semibold text-[#128C7E]">
              {msg.sender?.name}
            </p>
          )}

          {msg.reply_to_message && (
            <div className="mb-2 min-w-0 rounded-lg border-l-2 border-[#128C7E] bg-black/5 px-2 py-1.5 dark:bg-white/10">
              <p className="break-words text-xs font-semibold text-[#128C7E]">
                {msg.reply_to_message.sender?.name}
              </p>

              <p className="break-words text-xs text-gray-600 dark:text-gray-300">
                {msg.reply_to_message.content ?? "Message"}
              </p>
            </div>
          )}

          {isDeleted ? (
            <p className="text-sm italic text-gray-400">
              This message was deleted
            </p>
          ) : (
            <>
              {(msg.media_id || msg._localMediaUrl) && (
                <MessageMedia
                  mediaId={msg.media_id}
                  localUrl={msg._localMediaUrl}
                  mediaType={msg.media_type}
                  mediaName={msg.media_name}
                  mimeType={msg.media_mime_type}
                  uploading={Boolean(msg._uploading)}
                  uploadError={Boolean(msg._uploadError)}
                  onRetry={() => onRetry(msg.id)}
                />
              )}

              {!msg.media_id &&
                !msg._localMediaUrl &&
                msg.audio_url && (
                  <audio
                    controls
                    src={msg.audio_url}
                    className="h-8 max-w-full"
                  />
                )}

              {msg.content && (
                <p className="break-words whitespace-pre-wrap text-sm text-gray-900 dark:text-white">
                  {msg.content}
                </p>
              )}
            </>
          )}

          {msg.is_edited && !isDeleted && (
            <span className="ml-1 text-[10px] text-gray-400">
              (edited)
            </span>
          )}

          <div className="mt-1 flex items-center justify-end gap-0.5">
            <span className="mr-0.5 text-[10px] text-gray-500 dark:text-gray-400">
              {format(new Date(msg.created_at), "HH:mm")}
            </span>

            {isMe &&
              (msg._uploading || msg._optimistic ? (
                <Clock className="h-3 w-3 text-gray-400" />
              ) : isRead ? (
                <DoubleTick blue />
              ) : !isGroup && !recipientOnline ? (
                <SingleTick />
              ) : (
                <DoubleTick />
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function MessageMedia({
  mediaId,
  localUrl,
  mediaType,
  mediaName,
  mimeType,
  uploading,
  uploadError,
  onRetry,
}: {
  mediaId?: string | null;
  localUrl?: string;
  mediaType?: string | null;
  mediaName?: string | null;
  mimeType?: string | null;
  uploading: boolean;
  uploadError: boolean;
  onRetry: () => void;
}) {
  const [mediaUrl, setMediaUrl] = useState<string | null>(
    localUrl ?? null,
  );

  const [error, setError] = useState(false);

  const [loading, setLoading] = useState(
    Boolean(mediaId && !localUrl),
  );

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (localUrl) {
      setMediaUrl(localUrl);
      setLoading(false);
      setError(false);

      return;
    }

    if (!mediaId) {
      setMediaUrl(null);
      setLoading(false);
      setError(false);

      return;
    }

    setLoading(true);
    setError(false);
    setMediaUrl(null);

    getMediaBlob(mediaId)
      .then((blob) => {
        if (!active) return;

        objectUrl = URL.createObjectURL(blob);
        setMediaUrl(objectUrl);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;

        setError(true);
        setLoading(false);
      });

    return () => {
      active = false;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [mediaId, localUrl]);

  if (loading) {
    return (
      <div className="mb-2 flex h-28 w-48 max-w-full items-center justify-center rounded-lg bg-black/5 dark:bg-white/10">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#128C7E] border-t-transparent" />
      </div>
    );
  }

  if (error || (!mediaUrl && !uploadError)) {
    return (
      <div className="mb-2 flex min-w-0 items-center gap-2 text-xs text-gray-500">
        <FileText className="h-4 w-4 flex-shrink-0" />
        Attachment unavailable
      </div>
    );
  }

  const url = mediaUrl;

  return (
    <div className="mb-2 min-w-0 max-w-full">
      {url &&
        (mediaType === "image" || mimeType?.startsWith("image/")) && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="block max-w-full"
          >
            <img
              src={url}
              alt={mediaName ?? "Image attachment"}
              loading="lazy"
              className="block max-h-80 max-w-full rounded-lg object-contain"
            />
          </a>
        )}

      {url &&
        (mediaType === "video" || mimeType?.startsWith("video/")) && (
          <video
            src={url}
            controls
            preload="metadata"
            className="block max-h-80 max-w-full rounded-lg"
          >
            Your browser does not support video playback.
          </video>
        )}

      {url &&
        (mediaType === "audio" || mimeType?.startsWith("audio/")) && (
          <audio
            src={url}
            controls
            preload="metadata"
            className="block max-w-full"
          />
        )}

      {url &&
        mediaType !== "image" &&
        mediaType !== "video" &&
        mediaType !== "audio" &&
        !mimeType?.startsWith("image/") &&
        !mimeType?.startsWith("video/") &&
        !mimeType?.startsWith("audio/") && (
          <a
            href={url}
            download={mediaName ?? "attachment"}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-w-0 max-w-full items-center gap-3 rounded-lg bg-black/5 p-3 transition-colors hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15"
          >
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-[#128C7E]/15 text-[#128C7E]">
              <FileText className="h-5 w-5" />
            </div>

            <span className="min-w-0 flex-1 truncate text-xs font-medium text-gray-700 dark:text-gray-200">
              {mediaName ?? "Attachment"}
            </span>

            <Download className="h-4 w-4 flex-shrink-0 text-gray-500" />
          </a>
        )}

      {uploading && (
        <div className="mt-2 flex items-center gap-2 text-[11px] text-gray-500 dark:text-gray-300">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#128C7E] border-t-transparent" />
          Uploading attachment...
        </div>
      )}

      {uploadError && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-red-600 dark:text-red-400">
          <span>Upload failed.</span>

          <button
            type="button"
            onClick={onRetry}
            className="font-semibold underline hover:no-underline"
          >
            Retry
          </button>
        </div>
      )}
    </div>
  );
}

function SingleTick() {
  return (
    <svg
      width="10"
      height="11"
      viewBox="0 0 10 11"
      className="inline-block flex-shrink-0"
    >
      <path
        d="M1 5.5L4.5 9L9 2"
        stroke="#8696a0"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

function DoubleTick({ blue = false }: { blue?: boolean }) {
  const color = blue ? "#4FC3F7" : "#8696a0";

  return (
    <svg
      width="16"
      height="11"
      viewBox="0 0 16 11"
      className="inline-block flex-shrink-0"
    >
      <path
        d="M1 5.5L4.5 9L10 2"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />

      <path
        d="M5 5.5L8.5 9L14 2"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}
