
import { useState, useRef, useEffect } from "react";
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

  // Hidden messages are persisted on the server for this user.
  const [hiddenMessageIds, setHiddenMessageIds] = useState<Set<string>>(
    () => new Set(),
  );

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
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

    if (isToday(date)) return `last seen today at ${format(date, "HH:mm")}`;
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
  }, [conversationId]);

  const handleScroll = () => {
    if (!containerRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = containerRef.current;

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
      if (error) setSendError(error);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Failed to send message.",
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRetry = async (messageId: string) => {
    setSendError(null);

    try {
      const error = await retryMessage(messageId);
      if (error) setSendError(error);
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

  // Delete for everyone: uses the existing sender-only backend operation.
  const handleDeleteForEveryone = async (messageId: string) => {
    try {
      await deleteMessage(messageId);
      setHoveredId(null);
    } catch {
      setSendError("Failed to delete message.");
    }
  };

  // Delete for me: hide the message only for the authenticated user.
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

      setHiddenMessageIds(previous => {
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

  // Clear chat: hide existing messages for this user only.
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

      // Hide currently loaded messages immediately.
      // The server has already persisted the operation.
      setHiddenMessageIds(previous => {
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
      acc.push({ date, messages: [message] });
    }

    return acc;
  }, []);

  const normalizedChatSearch = chatSearch.trim().toLowerCase();

  const visibleGroupedMessages = groupedMessages
    .map(group => ({
      ...group,
      messages: group.messages.filter(message => {
        if (hiddenMessageIds.has(message.id)) return false;

        return (
          !normalizedChatSearch ||
          `${message.content ?? ""} ${message.sender?.name ?? ""}`
            .toLowerCase()
            .includes(normalizedChatSearch)
        );
      }),
    }))
    .filter(group => group.messages.length > 0);

  return (
    <div className="flex-1 min-w-0 flex flex-col h-full max-h-full min-h-0 overflow-hidden bg-[#efeae2] dark:bg-gray-950 relative">
      <div
        className="chat-mobile-header z-40 h-16 flex-none px-3 bg-[#f0f2f5] dark:bg-gray-900 flex items-center gap-2 border-b border-gray-200 dark:border-gray-800 shadow-sm"
        style={{ top: "var(--chat-viewport-top, 0px)" }}
      >
        {onBack && (
          <button
            onClick={onBack}
            className="md:hidden p-1.5 -ml-1 rounded-full hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors text-gray-600 dark:text-gray-300 flex-shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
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

        <div className="flex-1 min-w-0">
          <h2 className="font-semibold text-sm text-gray-900 dark:text-white truncate">
            {chatName}
          </h2>

          <p
            className={`text-xs ${
              isOnline(otherUser?.last_seen) && !conv?.is_group
                ? "text-[#128C7E]"
                : "text-gray-500 dark:text-gray-400"
            }`}
          >
            {statusText}
          </p>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={openChatSearch}
            aria-label="Search this chat"
            className="p-2 rounded-full hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors text-gray-500 dark:text-gray-400"
          >
            <Search className="w-5 h-5" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowMenu(value => !value)}
              aria-label="Chat options"
              aria-expanded={showMenu}
              className="p-2 rounded-full hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors text-gray-500 dark:text-gray-400"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {showMenu && (
              <div className="absolute right-0 top-11 z-50 w-48 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 py-1 shadow-xl">
                <button
                  type="button"
                  onClick={openChatSearch}
                  className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                >
                  Search in chat
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    scrollToBottom();
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
                >
                  Scroll to latest
                </button>

                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />

                <button
                  type="button"
                  onClick={() => void handleClearChat()}
                  disabled={clearingChat}
                  className="w-full px-4 py-2.5 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                >
                  {clearingChat ? "Clearing chat..." : "Clear chat"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {showChatSearch && (
        <div className="absolute inset-x-0 top-16 z-40 h-12 flex-none px-3 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 flex items-center gap-2 md:relative md:inset-auto md:h-12">
          <Search className="w-4 h-4 text-gray-400 flex-shrink-0" />

          <input
            ref={chatSearchRef}
            value={chatSearch}
            onChange={event => setChatSearch(event.target.value)}
            placeholder="Search messages"
            className="min-w-0 flex-1 bg-transparent text-sm text-gray-900 dark:text-white focus:outline-none"
          />

          {chatSearch && (
            <span className="text-xs text-gray-400">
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
            className="p-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div
        ref={containerRef}
        onScroll={handleScroll}
        className={`flex-1 basis-0 min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 space-y-1 ${
          showChatSearch ? "pt-[112px]" : "pt-[68px]"
        } md:py-4`}
        style={{
          backgroundImage:
            'url("data:image/svg+xml,%3Csvg width=\'60\' height=\'60\' viewBox=\'0 0 60 60\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cg fill=\'none\' fill-rule=\'evenodd\'%3E%3Cg fill=\'%23000000\' fill-opacity=\'0.03\'%3E%3Cpath d=\'M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z\'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E")',
        }}
      >
        {loading && messages.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <div className="w-8 h-8 border-2 border-[#128C7E] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {visibleGroupedMessages.map(({ date, messages: dayMessages }) => (
              <div key={date}>
                <div className="flex justify-center my-4">
                  <span className="text-xs bg-white/80 dark:bg-gray-800/80 text-gray-500 dark:text-gray-400 px-3 py-1 rounded-full shadow-sm">
                    {date}
                  </span>
                </div>

                {dayMessages.map((message, index) => {
                  const isMe = message.sender_id === user?.id;

                  const showAvatar =
                    !isMe &&
                    (index === 0 ||
                      dayMessages[index - 1]?.sender_id !== message.sender_id);

                  const isConsecutive =
                    index > 0 &&
                    dayMessages[index - 1]?.sender_id === message.sender_id;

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
                      onHover={setHoveredId}
                      onReply={setReplyTo}
                      onDeleteForEveryone={handleDeleteForEveryone}
                      onDeleteForMe={handleDeleteForMe}
                      onRetry={handleRetry}
                    />
                  );
                })}
              </div>
            ))}

            {typingUsers.length > 0 && (
              <div className="flex items-center gap-2 mt-2">
                <Avatar
                  src={typingUsers[0].profile_picture}
                  name={typingUsers[0].name}
                  size="sm"
                />

                <div className="bg-white dark:bg-gray-800 rounded-2xl rounded-bl-none px-4 py-3 shadow-sm">
                  <div className="flex gap-1 items-center">
                    <span
                      className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                      style={{ animationDelay: "0ms" }}
                    />
                    <span
                      className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                      style={{ animationDelay: "150ms" }}
                    />
                    <span
                      className="w-2 h-2 bg-gray-400 rounded-full animate-bounce"
                      style={{ animationDelay: "300ms" }}
                    />
                  </div>
                </div>

                <span className="text-xs text-gray-500">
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

            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {showScrollBtn && (
        <button
          onClick={scrollToBottom}
          className="absolute bottom-24 right-6 w-10 h-10 bg-white dark:bg-gray-800 shadow-lg rounded-full flex items-center justify-center text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      )}

      {sendError && (
        <div
          role="alert"
          className="shrink-0 px-4 py-2 bg-red-50 dark:bg-red-950/30 border-t border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-medium"
        >
          {sendError}
        </div>
      )}

      {replyTo && (
        <div className="shrink-0 relative z-10 px-4 py-2 bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 flex items-center gap-3">
          <div className="flex-1 bg-[#f0f2f5] dark:bg-gray-800 rounded-lg px-3 py-2 border-l-4 border-[#128C7E]">
            <p className="text-xs font-semibold text-[#128C7E]">
              {replyTo.sender?.name}
            </p>

            <p className="text-xs text-gray-600 dark:text-gray-400 truncate">
              {replyTo.content ?? "Message"}
            </p>
          </div>

          <button
            onClick={() => setReplyTo(null)}
            className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="shrink-0 relative z-10 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] bg-[#f0f2f5] dark:bg-gray-900 flex items-end gap-3">
        <div className="flex items-center gap-1">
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
            className="p-2 rounded-full hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors text-gray-500 dark:text-gray-400 disabled:opacity-50"
          >
            <Paperclip className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            aria-label="Attach an image"
            disabled={uploading}
            className="p-2 rounded-full hover:bg-gray-200 dark:hover:bg-gray-800 transition-colors text-gray-500 dark:text-gray-400 disabled:opacity-50"
          >
            <Image className="w-5 h-5" />
          </button>
        </div>

        <div className="relative min-w-0 flex-1 bg-white dark:bg-gray-800 rounded-2xl flex items-end shadow-sm">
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
            onChange={event => {
              setInput(event.target.value);
              startTyping();
            }}
            onKeyDown={handleKeyDown}
            onBlur={stopTyping}
            placeholder="Type a message"
            rows={1}
            className="flex-1 resize-none bg-transparent px-4 py-3 text-sm text-gray-900 dark:text-white focus:outline-none max-h-32 overflow-y-auto placeholder-gray-400"
            style={{ minHeight: "44px" }}
          />
        </div>

        <button
          data-testid="button-send"
          onClick={() => void handleSend()}
          disabled={(!input.trim() && !selectedFile) || uploading}
          aria-label={uploading ? "Uploading attachment" : "Send message"}
          className="w-11 h-11 flex-shrink-0 rounded-full bg-[#128C7E] hover:bg-[#0f7066] disabled:bg-gray-300 dark:disabled:bg-gray-700 flex items-center justify-center transition-colors shadow-sm"
        >
          {uploading ? (
            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          ) : (
            <Send className="w-5 h-5 text-white" />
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
    <div className="absolute bottom-full left-0 right-0 mb-2 flex items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-xs text-gray-700 dark:text-gray-200 shadow-lg">
      {previewUrl ? (
        <img
          src={previewUrl}
          alt="Selected attachment"
          className="w-10 h-10 rounded object-cover flex-shrink-0"
        />
      ) : (
        <FileText className="w-5 h-5 text-[#128C7E] flex-shrink-0" />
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
        className="p-0.5 text-gray-400 hover:text-red-500"
      >
        <X className="w-4 h-4" />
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
      className="text-[#128C7E] flex-shrink-0"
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
  onHover: (id: string | null) => void;
  onReply: (msg: MessageWithSender) => void;
  onDeleteForEveryone: (id: string) => void;
  onDeleteForMe: (id: string) => void;
  onRetry: (id: string) => void;
}

function MessageBubble({
  msg,
  isMe,
  showAvatar,
  isConsecutive,
  isGroup,
  recipientOnline,
  isHovered,
  onHover,
  onReply,
  onDeleteForEveryone,
  onDeleteForMe,
  onRetry,
}: BubbleProps) {
  const [actionMenuOpen, setActionMenuOpen] = useState(false);

  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swipeHandled = useRef(false);

  const isDeleted =
    msg.content === null && msg.is_edited && !msg.media_id;

  const isSystem = msg.is_system;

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

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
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

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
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
      <div className="flex justify-center my-2">
        <span className="text-xs bg-[#d9fdd3] dark:bg-[#005c4b]/40 text-gray-600 dark:text-gray-300 px-3 py-1 rounded-full shadow-sm max-w-xs text-center">
          {msg.content}
        </span>
      </div>
    );
  }

  const bubbleClass = isMe
    ? "bg-[#dcf8c6] dark:bg-[#005c4b] rounded-2xl rounded-tr-none"
    : "bg-white dark:bg-gray-800 rounded-2xl rounded-tl-none";

  const isRead = msg.read_by && msg.read_by.length > 1;

  return (
    <div
      className={`flex items-end gap-2 mb-1 ${
        isMe ? "flex-row-reverse" : "flex-row"
      } ${isConsecutive ? "mt-0.5" : "mt-3"}`}
      onMouseEnter={() => onHover(msg.id)}
      onMouseLeave={() => {
        onHover(null);
        setActionMenuOpen(false);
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
        className="max-w-[65%] min-w-0 group relative"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{ touchAction: "pan-y" }}
      >
        {!isDeleted && isHovered && (
          <div className="absolute -top-3 right-2 z-20">
            <button
              type="button"
              onClick={() => setActionMenuOpen(value => !value)}
              aria-label="Message options"
              aria-haspopup="menu"
              aria-expanded={actionMenuOpen}
              className="w-7 h-7 flex items-center justify-center rounded-full bg-white dark:bg-gray-700 text-gray-600 dark:text-gray-200 shadow-md hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
        )}

        {actionMenuOpen && !isDeleted && (
          <div
            role="menu"
            className="absolute top-6 right-0 z-30 min-w-44 overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 py-1 shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
              onClick={handleReply}
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700"
            >
              <Reply className="w-4 h-4" />
              Reply
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={handleDeleteForMe}
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <Trash2 className="w-4 h-4" />
              Delete for me
            </button>

            {isMe && (
              <button
                type="button"
                role="menuitem"
                onClick={handleDeleteForEveryone}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <Trash2 className="w-4 h-4" />
                Delete for everyone
              </button>
            )}
          </div>
        )}

        <div className={`px-3 py-2 shadow-sm ${bubbleClass}`}>
          {isGroup && !isMe && showAvatar && (
            <p className="text-xs font-semibold text-[#128C7E] mb-1">
              {msg.sender?.name}
            </p>
          )}

          {msg.reply_to_message && (
            <div className="mb-2 bg-black/5 dark:bg-white/10 rounded-lg px-2 py-1.5 border-l-2 border-[#128C7E]">
              <p className="text-xs font-semibold text-[#128C7E]">
                {msg.reply_to_message.sender?.name}
              </p>

              <p className="text-xs text-gray-600 dark:text-gray-300 truncate">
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
                    className="max-w-[200px] h-8"
                  />
                )}

              {msg.content && (
                <p className="text-sm text-gray-900 dark:text-white whitespace-pre-wrap break-words">
                  {msg.content}
                </p>
              )}
            </>
          )}

          {msg.is_edited && !isDeleted && (
            <span className="text-[10px] text-gray-400 ml-1">
              (edited)
            </span>
          )}

          <div className="flex items-center gap-0.5 mt-1 justify-end">
            <span className="text-[10px] text-gray-500 dark:text-gray-400 mr-0.5">
              {format(new Date(msg.created_at), "HH:mm")}
            </span>

            {isMe &&
              (msg._uploading || msg._optimistic ? (
                <Clock className="w-3 h-3 text-gray-400" />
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
      return;
    }

    setLoading(true);
    setError(false);
    setMediaUrl(null);

    getMediaBlob(mediaId)
      .then(blob => {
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
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [mediaId, localUrl]);

  if (loading) {
    return (
      <div className="w-48 h-28 mb-2 rounded-lg bg-black/5 dark:bg-white/10 flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-[#128C7E] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || (!mediaUrl && !uploadError)) {
    return (
      <div className="flex items-center gap-2 mb-2 text-xs text-gray-500">
        <FileText className="w-4 h-4" />
        Attachment unavailable
      </div>
    );
  }

  const url = mediaUrl;

  return (
    <div className="mb-2">
      {url &&
        (mediaType === "image" || mimeType?.startsWith("image/")) && (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="block"
          >
            <img
              src={url}
              alt={mediaName ?? "Image attachment"}
              loading="lazy"
              className="max-w-full max-h-80 rounded-lg object-contain"
            />
          </a>
        )}

      {url &&
        (mediaType === "video" || mimeType?.startsWith("video/")) && (
          <video
            src={url}
            controls
            preload="metadata"
            className="block max-w-full max-h-80 rounded-lg"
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
            className="flex items-center gap-3 min-w-0 max-w-full rounded-lg bg-black/5 dark:bg-white/10 p-3 hover:bg-black/10 dark:hover:bg-white/15 transition-colors"
          >
            <div className="w-9 h-9 rounded-lg bg-[#128C7E]/15 text-[#128C7E] flex items-center justify-center flex-shrink-0">
              <FileText className="w-5 h-5" />
            </div>

            <span className="min-w-0 flex-1 text-xs font-medium text-gray-700 dark:text-gray-200 truncate">
              {mediaName ?? "Attachment"}
            </span>

            <Download className="w-4 h-4 text-gray-500 flex-shrink-0" />
          </a>
        )}

      {uploading && (
        <div className="mt-2 flex items-center gap-2 text-[11px] text-gray-500 dark:text-gray-300">
          <span className="w-3 h-3 border-2 border-[#128C7E] border-t-transparent rounded-full animate-spin" />
          Uploading attachment...
        </div>
      )}

      {uploadError && (
        <div className="mt-2 flex items-center gap-2 text-[11px] text-red-600 dark:text-red-400">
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
