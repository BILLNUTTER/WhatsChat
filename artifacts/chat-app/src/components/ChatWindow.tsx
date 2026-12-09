import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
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
  Flag,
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

function getProfileUsername(profile: unknown): string | null {
  if (!profile || typeof profile !== "object") return null;

  const username = (profile as { username?: unknown }).username;

  return typeof username === "string" && username.trim()
    ? username.trim()
    : null;
}

export function ChatWindow({
  conversationId,
  conversation,
  onConversationActivity,
  onBack,
}: ChatWindowProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [, navigate] = useLocation();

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

  const [showReportDialog, setShowReportDialog] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  const [hiddenMessageIds, setHiddenMessageIds] = useState<Set<string>>(
    () => new Set(),
  );

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const chatSearchRef = useRef<HTMLInputElement>(null);
  const chatMenuRef = useRef<HTMLDivElement>(null);

  const conv = conversation;
  const otherUser = conv?.other_user;

  const chatName = conv?.is_group
    ? (conv.group_name ?? "Group")
    : (otherUser?.name ?? "Unknown");

  const chatPic = conv?.is_group
    ? conv.group_photo
    : otherUser?.profile_picture;

  const canReportUser = Boolean(
    !conv?.is_group &&
      otherUser?.id &&
      otherUser.id !== user?.id,
  );

  const openPublicProfile = (profile: unknown) => {
    const username = getProfileUsername(profile);

    if (!username) return;

    setShowMenu(false);
    navigate(`/u/${encodeURIComponent(username)}`);
  };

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
    setShowReportDialog(false);
    setReportReason("");
    setSubmittingReport(false);
  }, [conversationId]);

  useEffect(() => {
    if (!showMenu) return;

    const handleOutsideClick = (event: PointerEvent) => {
      const target = event.target as Node;

      if (!chatMenuRef.current?.contains(target)) {
        setShowMenu(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowMenu(false);
      }
    };

    document.addEventListener("pointerdown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [showMenu]);

  useEffect(() => {
    if (!showReportDialog) return;

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submittingReport) {
        setShowReportDialog(false);
      }
    };

    document.addEventListener("keydown", handleEscape);

    return () => {
      document.removeEventListener("keydown", handleEscape);
    };
  }, [showReportDialog, submittingReport]);

  const handleScroll = () => {
    const messagesPane = containerRef.current;

    if (!messagesPane) return;

    const { scrollTop, scrollHeight, clientHeight } = messagesPane;

    setShowScrollBtn(scrollHeight - scrollTop - clientHeight > 200);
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

  const openReportDialog = () => {
    setShowMenu(false);
    setReportReason("");
    setShowReportDialog(true);
  };

  const handleSubmitReport = async () => {
    const reason = reportReason.trim();
    const reportedUserId = otherUser?.id;

    if (!reportedUserId || !canReportUser || submittingReport) return;

    if (!reason) {
      toast({
        title: "Reason required",
        description: "Please explain why you are reporting this user.",
        variant: "destructive",
      });
      return;
    }

    if (reason.length > 2000) {
      toast({
        title: "Reason too long",
        description: "Your explanation must be 2,000 characters or fewer.",
        variant: "destructive",
      });
      return;
    }

    setSubmittingReport(true);

    try {
      const token = getMongoToken();

      if (!token) {
        throw new Error("Please sign in again to submit your report.");
      }

      const response = await fetch("/api/reports", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reported_user_id: reportedUserId,
          reason,
        }),
        cache: "no-store",
      });

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "Unable to submit your report right now.",
        );
      }

      setShowReportDialog(false);
      setReportReason("");

      toast({
        title: "Report submitted",
        description:
          typeof result?.message === "string"
            ? result.message
            : "Thank you. Your report has been submitted.",
      });
    } catch (error) {
      toast({
        title: "Could not submit report",
        description:
          error instanceof Error
            ? error.message
            : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSubmittingReport(false);
    }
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

  const otherUserHasProfile = Boolean(getProfileUsername(otherUser));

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
        bg-background
        [contain:layout_paint]
      "
    >
      {/* Chat header */}
      <div className="chat-mobile-header relative z-30 flex min-h-16 w-full min-w-0 max-w-full flex-none items-center gap-2 overflow-visible border-b border-border bg-background px-2 shadow-sm sm:px-3">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chats"
            className="flex-shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted md:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        )}

        {otherUserHasProfile && !conv?.is_group ? (
          <button
            type="button"
            onClick={() => openPublicProfile(otherUser)}
            aria-label={`View ${chatName}'s profile`}
            title={`View ${chatName}'s profile`}
            className="flex-shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-[#128C7E] focus:ring-offset-2 focus:ring-offset-background"
          >
            <Avatar
              src={chatPic}
              name={chatName}
              size="md"
              online={
                otherUser?.last_seen
                  ? isOnline(otherUser.last_seen)
                  : undefined
              }
            />
          </button>
        ) : (
          <Avatar
            src={chatPic}
            name={chatName}
            size="md"
          />
        )}

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-foreground">
            {chatName}
          </h2>

          <p
            className={`truncate text-xs ${
              isOnline(otherUser?.last_seen) && !conv?.is_group
                ? "text-[#128C7E]"
                : "text-muted-foreground"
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
            className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted"
          >
            <Search className="h-5 w-5" />
          </button>

          <div ref={chatMenuRef} className="relative flex-shrink-0">
            <button
              type="button"
              onClick={() => setShowMenu((value) => !value)}
              aria-label="Chat options"
              aria-expanded={showMenu}
              aria-haspopup="menu"
              className="relative z-10 rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted focus:outline-none focus:ring-2 focus:ring-[#128C7E]"
            >
              <MoreVertical className="h-5 w-5" />
            </button>

            {showMenu && (
              <div
                role="menu"
                className="
                  absolute right-0 top-full z-[100]
                  mt-2 w-56 min-w-[13rem]
                  overflow-hidden rounded-xl
                  border border-border
                  bg-popover py-1 shadow-2xl
                  text-popover-foreground
                "
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={openChatSearch}
                  className="w-full whitespace-nowrap px-4 py-3 text-left text-sm transition-colors hover:bg-muted"
                >
                  Search in chat
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowMenu(false);
                    scrollToBottom();
                  }}
                  className="w-full whitespace-nowrap px-4 py-3 text-left text-sm transition-colors hover:bg-muted"
                >
                  Scroll to latest
                </button>

                {canReportUser && (
                  <>
                    <div className="my-1 border-t border-border" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={openReportDialog}
                      className="flex w-full items-center gap-3 whitespace-nowrap px-4 py-3 text-left text-sm text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <Flag className="h-4 w-4 flex-shrink-0" />
                      Report user
                    </button>
                  </>
                )}

                <div className="my-1 border-t border-border" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleClearChat()}
                  disabled={clearingChat}
                  className="w-full whitespace-nowrap px-4 py-3 text-left text-sm text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/30"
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
        <div className="relative z-10 flex h-12 w-full min-w-0 max-w-full flex-none items-center gap-2 overflow-hidden border-b border-border bg-background px-3">
          <Search className="h-4 w-4 flex-shrink-0 text-muted-foreground" />

          <input
            ref={chatSearchRef}
            value={chatSearch}
            onChange={(event) => setChatSearch(event.target.value)}
            placeholder="Search messages"
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground focus:outline-none"
          />

          {chatSearch && (
            <span className="flex-shrink-0 text-xs text-muted-foreground">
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
            className="flex-shrink-0 p-1 text-muted-foreground hover:text-foreground"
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
          bg-background
          px-3 pb-4 pt-4 sm:px-4
        "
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
                    <span className="rounded-full border border-border bg-card/90 px-3 py-1 text-xs text-muted-foreground shadow-sm">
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
                        onOpenProfile={openPublicProfile}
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

                <div className="rounded-2xl rounded-bl-none border border-border bg-card px-4 py-3 shadow-sm">
                  <div className="flex items-center gap-1">
                    <span
                      className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground"
                      style={{ animationDelay: "0ms" }}
                    />
                    <span
                      className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground"
                      style={{ animationDelay: "150ms" }}
                    />
                    <span
                      className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground"
                      style={{ animationDelay: "300ms" }}
                    />
                  </div>
                </div>

                <span className="min-w-0 truncate text-xs text-muted-foreground">
                  {typingUsers[0].name} is typing...
                </span>
              </div>
            )}

            {normalizedChatSearch &&
              visibleGroupedMessages.length === 0 && (
                <p className="py-8 text-center text-sm text-muted-foreground">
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
          className="absolute bottom-24 right-4 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-lg transition-colors hover:bg-muted sm:right-6"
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
        <div className="relative z-10 flex w-full min-w-0 flex-none items-center gap-3 overflow-hidden border-t border-border bg-background px-3 py-2 sm:px-4">
          <div className="min-w-0 flex-1 rounded-lg border-l-4 border-[#128C7E] bg-muted px-3 py-2">
            <p className="text-xs font-semibold text-[#128C7E]">
              {replyTo.sender?.name}
            </p>

            <p className="truncate text-xs text-muted-foreground">
              {replyTo.content ?? "Message"}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setReplyTo(null)}
            aria-label="Cancel reply"
            className="flex-shrink-0 p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Message composer */}
      <div className="relative z-10 flex w-full min-w-0 max-w-full flex-none items-end gap-1 overflow-hidden border-t border-border bg-background px-2 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:gap-3 sm:px-4">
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
            className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted disabled:opacity-50"
          >
            <Paperclip className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            aria-label="Attach an image"
            disabled={uploading}
            className="rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted disabled:opacity-50"
          >
            <Image className="h-5 w-5" />
          </button>
        </div>

        <div className="relative flex min-h-11 min-w-0 flex-1 items-end rounded-2xl border border-border bg-card shadow-sm">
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
            className="max-h-32 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-3 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none sm:px-4"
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

      {/* Report user dialog */}
      {showReportDialog &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[20000] flex items-center justify-center overflow-y-auto bg-black/50 p-4 backdrop-blur-[2px]"
            onMouseDown={(event) => {
              if (
                event.target === event.currentTarget &&
                !submittingReport
              ) {
                setShowReportDialog(false);
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="report-user-title"
              aria-describedby="report-user-description"
              className="my-auto w-full max-w-md overflow-hidden rounded-2xl border border-border bg-background text-foreground shadow-2xl"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-red-500/10 text-red-600 dark:text-red-400">
                    <Flag className="h-5 w-5" />
                  </div>

                  <div className="min-w-0">
                    <h2
                      id="report-user-title"
                      className="text-base font-semibold"
                    >
                      Report {chatName}
                    </h2>

                    <p
                      id="report-user-description"
                      className="mt-1 text-xs leading-relaxed text-muted-foreground"
                    >
                      Tell us why you are reporting this user. Your
                      explanation will be reviewed by the moderation team.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowReportDialog(false)}
                  disabled={submittingReport}
                  aria-label="Close report dialog"
                  className="flex-shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-3 px-5 py-4">
                <label
                  htmlFor="report-reason"
                  className="block text-sm font-medium"
                >
                  Reason for reporting
                  <span className="ml-1 text-red-500">*</span>
                </label>

                <textarea
                  id="report-reason"
                  autoFocus
                  value={reportReason}
                  onChange={(event) =>
                    setReportReason(event.target.value.slice(0, 2000))
                  }
                  placeholder="Explain what happened..."
                  rows={5}
                  maxLength={2000}
                  disabled={submittingReport}
                  className="w-full resize-y rounded-xl border border-input bg-background px-3 py-3 text-sm text-foreground placeholder:text-muted-foreground outline-none transition-shadow focus:border-[#128C7E] focus:ring-2 focus:ring-[#128C7E]/20 disabled:opacity-60"
                />

                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    Please provide enough detail for us to review your report.
                  </p>

                  <span className="flex-shrink-0 text-xs tabular-nums text-muted-foreground">
                    {reportReason.length}/2000
                  </span>
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-border bg-muted/30 px-5 py-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowReportDialog(false)}
                  disabled={submittingReport}
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={() => void handleSubmitReport()}
                  disabled={!reportReason.trim() || submittingReport}
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submittingReport ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      Submitting...
                    </>
                  ) : (
                    <>
                      <Flag className="h-4 w-4" />
                      Submit report
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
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
    <div className="absolute bottom-full left-0 right-0 z-30 mb-2 flex min-w-0 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground shadow-lg">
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
        <p className="text-muted-foreground">
          {(file.size / (1024 * 1024)).toFixed(2)} MB
        </p>
      </div>

      <CheckIcon />

      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove selected file"
        className="flex-shrink-0 p-0.5 text-muted-foreground hover:text-red-500"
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
  onOpenProfile: (profile: unknown) => void;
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
  onOpenProfile,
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
  const swipeActive = useRef(false);
  const swipeDistance = useRef(0);
  const [swipeOffset, setSwipeOffset] = useState(0);
  const bubbleRef = useRef<HTMLDivElement>(null);

  const isDeleted =
    msg.content === null && msg.is_edited && !msg.media_id;

  const isSystem = msg.is_system;

  const updateMenuPosition = () => {
    const trigger = triggerRef.current;
    const bubble = bubbleRef.current;
    const boundary = boundaryRef.current;

    if (!boundary) return;

    // Desktop menus anchor to the dropdown button. On touch devices the
    // button is hidden, so long-press menus anchor to the message itself.
    const anchorRect = trigger?.getBoundingClientRect();
    const bubbleRect = bubble?.getBoundingClientRect();
    const anchor = anchorRect && anchorRect.width > 0
      ? anchorRect
      : bubbleRect;

    if (!anchor) return;

    const boundaryRect = boundary.getBoundingClientRect();

    const edgePadding = 8;
    const preferredWidth = 208;

    const availableWidth = Math.max(
      0,
      boundaryRect.width - edgePadding * 2,
    );

    const width = Math.min(preferredWidth, availableWidth);

    if (width <= 0) return;

    const minLeft = boundaryRect.left + edgePadding;
    const maxLeft = boundaryRect.right - width - edgePadding;

    const left = Math.max(
      minLeft,
      Math.min(anchor.right - width, maxLeft),
    );

    const estimatedHeight =
      menuRef.current?.offsetHeight ?? (isMe ? 160 : 112);

    const availableHeight = Math.max(
      0,
      boundaryRect.height - edgePadding * 2,
    );

    const maxHeight = availableHeight;

    const belowTop = anchor.bottom + 8;
    const aboveTop = anchor.top - estimatedHeight - 8;

    const fitsBelow =
      belowTop + estimatedHeight <= boundaryRect.bottom - edgePadding;

    let top = fitsBelow ? belowTop : aboveTop;

    top = Math.max(
      boundaryRect.top + edgePadding,
      Math.min(
        top,
        boundaryRect.bottom -
          edgePadding -
          Math.min(estimatedHeight, maxHeight),
      ),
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
  }, [actionMenuOpen, boundaryRef, isMe]);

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
    swipeActive.current = false;
    swipeDistance.current = 0;
    setSwipeOffset(0);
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

    // Let vertical movement scroll the conversation naturally. Only claim
    // the gesture after the finger clearly moves horizontally to the right.
    if (Math.abs(deltaX) > 10 || Math.abs(deltaY) > 10) {
      clearLongPress();
    }

    if (deltaX > 8 && Math.abs(deltaX) > Math.abs(deltaY) * 1.15) {
      swipeActive.current = true;
      swipeDistance.current = Math.min(deltaX, 96);
      setSwipeOffset(swipeDistance.current);
      setActionMenuOpen(false);
    } else if (Math.abs(deltaY) > Math.abs(deltaX)) {
      swipeActive.current = false;
      swipeDistance.current = 0;
      setSwipeOffset(0);
    }
  };

  const handleTouchEnd = () => {
    clearLongPress();

    if (swipeActive.current && swipeDistance.current >= 64 && !isDeleted) {
      swipeHandled.current = true;
      setActionMenuOpen(false);
      onHover(null);
      onReply(msg);
    }

    swipeActive.current = false;
    swipeDistance.current = 0;
    setSwipeOffset(0);
    touchStart.current = null;
  };

  const handleTouchCancel = () => {
    clearLongPress();
    swipeActive.current = false;
    swipeDistance.current = 0;
    setSwipeOffset(0);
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
        <span className="max-w-full rounded-full border border-border bg-card px-3 py-1 text-center text-xs text-muted-foreground shadow-sm">
          {msg.content}
        </span>
      </div>
    );
  }

  const bubbleClass = isMe
    ? "bg-[#dcf8c6] dark:bg-[#005c4b] rounded-2xl rounded-tr-none"
    : "bg-card border border-border rounded-2xl rounded-tl-none";

  const isRead = msg.read_by && msg.read_by.length > 1;

  const active = isHovered || actionMenuOpen;
  const senderHasProfile = Boolean(getProfileUsername(msg.sender));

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
          {showAvatar &&
            (senderHasProfile ? (
              <button
                type="button"
                onClick={() => onOpenProfile(msg.sender)}
                aria-label={`View ${msg.sender?.name ?? "user"}'s profile`}
                title={`View ${msg.sender?.name ?? "user"}'s profile`}
                className="block rounded-full focus:outline-none focus:ring-2 focus:ring-[#128C7E] focus:ring-offset-1"
              >
                <Avatar
                  src={msg.sender?.profile_picture}
                  name={msg.sender?.name ?? "?"}
                  size="sm"
                />
              </button>
            ) : (
              <Avatar
                src={msg.sender?.profile_picture}
                name={msg.sender?.name ?? "?"}
                size="sm"
              />
            ))}
        </div>
      )}

      <div
        ref={bubbleRef}
        className={`
          group relative min-w-0
          max-w-[calc(100%-2.5rem)]
          sm:max-w-[75%] lg:max-w-[65%]
          ${active ? "z-10" : "z-0"}
        `}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        style={{
          touchAction: "pan-y",
          transform: swipeOffset > 0
            ? `translate3d(${swipeOffset}px, 0, 0)`
            : "translate3d(0, 0, 0)",
          transition: swipeActive.current
            ? "none"
            : "transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
          willChange: swipeOffset > 0 ? "transform" : undefined,
        }}
      >
        {!isDeleted && (
          <div
            className={`
              hidden md:block
              pointer-events-none absolute -top-3 right-2 z-10
              opacity-0 transition-opacity duration-150
              group-hover:pointer-events-auto
              group-hover:opacity-100
              group-focus-within:pointer-events-auto
              group-focus-within:opacity-100
              ${active ? "pointer-events-auto opacity-100" : ""}
            `}
          >
            <button
              ref={triggerRef}
              type="button"
              onClick={() => {
                setActionMenuOpen((value) => !value);
                onHover(msg.id);
              }}
              aria-label="Message options"
              aria-haspopup="menu"
              aria-expanded={actionMenuOpen}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-lg transition-colors hover:bg-muted focus:outline-none focus:ring-2 focus:ring-[#128C7E]"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        )}

        {actionMenuOpen &&
          !isDeleted &&
          menuPosition &&
          typeof document !== "undefined" &&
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
                rounded-xl border border-border
                bg-popover py-1.5 text-popover-foreground shadow-2xl
              "
            >
              <button
                type="button"
                role="menuitem"
                onClick={handleReply}
                className="flex min-h-11 w-full items-center gap-3 whitespace-nowrap px-4 py-3 text-left text-sm transition-colors hover:bg-muted"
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

              <p className="break-words text-xs text-muted-foreground">
                {msg.reply_to_message.content ?? "Message"}
              </p>
            </div>
          )}

          {isDeleted ? (
            <p className="text-sm italic text-muted-foreground">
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
                <p className="break-words whitespace-pre-wrap text-sm text-foreground">
                  {msg.content}
                </p>
              )}
            </>
          )}

          {msg.is_edited && !isDeleted && (
            <span className="ml-1 text-[10px] text-muted-foreground">
              (edited)
            </span>
          )}

          <div className="mt-1 flex items-center justify-end gap-0.5">
            <span className="mr-0.5 text-[10px] text-muted-foreground">
              {format(new Date(msg.created_at), "HH:mm")}
            </span>

            {isMe &&
              (msg._uploading || msg._optimistic ? (
                <Clock className="h-3 w-3 text-muted-foreground" />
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
      <div className="mb-2 flex h-28 w-48 max-w-full items-center justify-center rounded-lg bg-muted">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#128C7E] border-t-transparent" />
      </div>
    );
  }

  if (error || (!mediaUrl && !uploadError)) {
    return (
      <div className="mb-2 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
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
            className="flex min-w-0 max-w-full items-center gap-3 rounded-lg bg-muted p-3 transition-colors hover:bg-muted/80"
          >
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-[#128C7E]/15 text-[#128C7E]">
              <FileText className="h-5 w-5" />
            </div>

            <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
              {mediaName ?? "Attachment"}
            </span>

            <Download className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
          </a>
        )}

      {uploading && (
        <div className="mt-2 flex items-center gap-2 text-[11px] text-muted-foreground">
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