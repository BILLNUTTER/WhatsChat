import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetMyNotificationsQueryKey,
  useGetMyNotifications,
  useMarkNotificationRead,
  useReplyToNotification,
} from "@workspace/api-client-react";
import type { SystemNotification } from "@workspace/api-client-react";
import {
  AlertTriangle,
  ArrowLeft,
  BellRing,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Clock3,
  Headphones,
  Image as ImageIcon,
  Loader2,
  Mic,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  X,
  Square,
} from "lucide-react";
import { getMongoToken } from "@/lib/storage";

type StatusType = "text" | "image" | "audio";

type Status = {
  id: string;
  user_id: string;
  type: StatusType;
  text?: string | null;
  media_url?: string | null;
  created_at: string;
  expires_at: string;
  viewed?: boolean;
};

type StatusProfile = {
  id?: string;
  user_id?: string;
  username?: string;
  display_name?: string;
  name?: string;
  avatar_url?: string | null;
  profile_picture?: string | null;
  image_url?: string | null;
  [key: string]: unknown;
};

type StatusUserGroup = {
  user: StatusProfile;
  statuses: Status[];
  has_unviewed: boolean;
};

type StatusFeed = {
  my_statuses: Status[];
  users: StatusUserGroup[];
};

type UploadSession = {
  upload_id: string;
  chunk_size: number;
  total_chunks: number;
};

type UploadResult = {
  media_id: string;
  type: StatusType;
  size: number;
};

type Props = {
  onBack?: () => void;
  myProfile?: StatusProfile;
};

type StatusDraft = {
  type: StatusType;
  text: string;
  file: File | null;
  mediaId?: string;
};

const API = "/api/statuses";
const REFRESH_INTERVAL = 30_000;
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_TEXT_LENGTH = 2000;
const STATUS_DURATION = 5000;

function getErrorMessage(data: unknown, fallback: string) {
  if (
    data &&
    typeof data === "object" &&
    "message" in data &&
    typeof data.message === "string"
  ) {
    return data.message;
  }

  if (
    data &&
    typeof data === "object" &&
    "error" in data &&
    typeof data.error === "string"
  ) {
    return data.error;
  }

  return fallback;
}

function getAuthHeaders(extraHeaders?: HeadersInit) {
  const token = getMongoToken();

  if (!token) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  const headers = new Headers(extraHeaders);
  headers.set("Authorization", `Bearer ${token}`);

  return headers;
}

async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = getAuthHeaders(options.headers);

  if (
    !(options.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, {
    ...options,
    credentials: "include",
    headers,
  });

  if (!response.ok) {
    let message = "Something went wrong";

    try {
      message = getErrorMessage(await response.json(), message);
    } catch {
      // Keep the fallback message.
    }

    throw new Error(
      response.status === 401
        ? "Your session has expired. Please sign in again."
        : message,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

async function fetchStatusMedia(statusId: string): Promise<string> {
  const headers = getAuthHeaders();

  const response = await fetch(
    `${API}/${encodeURIComponent(statusId)}/media`,
    {
      method: "GET",
      credentials: "include",
      headers,
    },
  );

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    throw new Error("Failed to load status media");
  }

  return URL.createObjectURL(await response.blob());
}

function getDisplayName(user: StatusProfile) {
  return (
    user.display_name ||
    user.name ||
    user.username ||
    "ChatWeaver user"
  );
}

function getAvatar(user: StatusProfile) {
  return user.avatar_url || user.profile_picture || user.image_url || null;
}

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

function formatTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function timeAgo(value: string) {
  const date = new Date(value);
  const difference = Date.now() - date.getTime();

  if (!Number.isFinite(difference) || difference < 0) {
    return "Just now";
  }

  const minutes = Math.floor(difference / 60_000);

  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);

  if (hours < 24) return `${hours} hr ago`;

  return "Yesterday";
}

function isStatusActive(status: Status) {
  return new Date(status.expires_at).getTime() > Date.now();
}

function sortStatusesOldestFirst(statuses: Status[]) {
  return [...statuses].sort(
    (a, b) =>
      new Date(a.created_at).getTime() -
      new Date(b.created_at).getTime(),
  );
}

function sortStatusesNewestFirst(statuses: Status[]) {
  return [...statuses].sort(
    (a, b) =>
      new Date(b.created_at).getTime() -
      new Date(a.created_at).getTime(),
  );
}

function Avatar({
  user,
  viewed = false,
  size = "large",
  onClick,
  imageOverride,
}: {
  user: StatusProfile;
  viewed?: boolean;
  size?: "small" | "large";
  onClick?: () => void;
  imageOverride?: string | null;
}) {
  const name = getDisplayName(user);
  const avatar = imageOverride || getAvatar(user);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full p-[3px] ${
        viewed
          ? "border-2 border-gray-400 dark:border-gray-600"
          : "border-2 border-emerald-500"
      }`}
      aria-label={`View ${name}'s status`}
    >
      <span
        className={`flex items-center justify-center overflow-hidden rounded-full bg-gray-200 font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-100 ${
          size === "large" ? "h-12 w-12 text-sm" : "h-9 w-9 text-xs"
        }`}
      >
        {avatar ? (
          <img
            src={avatar}
            alt={name}
            className="h-full w-full object-cover"
          />
        ) : (
          getInitials(name)
        )}
      </span>
    </button>
  );
}

function StatusProgress({
  statuses,
  activeIndex,
  elapsed,
}: {
  statuses: Status[];
  activeIndex: number;
  elapsed: number;
}) {
  return (
    <div className="flex w-full gap-1">
      {statuses.map((status, index) => {
        const width =
          index < activeIndex
            ? "100%"
            : index === activeIndex
              ? `${Math.min(100, (elapsed / STATUS_DURATION) * 100)}%`
              : "0%";

        return (
          <div
            key={status.id}
            className="h-1 flex-1 overflow-hidden rounded-full bg-white/30"
          >
            <div
              className="h-full rounded-full bg-white transition-none"
              style={{ width }}
            />
          </div>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Notification card                                                          */
/* -------------------------------------------------------------------------- */

function NotificationCard({
  notice,
  isMarkingRead,
  onRead,
  onReply,
}: {
  notice: SystemNotification;
  isMarkingRead: boolean;
  onRead: () => void;
  onReply: (id: string, content: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const content = draft.trim();

    if (!content || sending) return;

    setSending(true);

    try {
      const sent = await onReply(notice.id, content);

      if (sent) {
        setDraft("");
      }
    } finally {
      setSending(false);
    }
  };

  const isWarning = notice.type === "warning";

  return (
    <article
      className={`relative overflow-hidden rounded-xl border bg-white shadow-sm ${
        notice.read
          ? "border-amber-200"
          : "border-amber-400 shadow-amber-200/40"
      }`}
      data-testid={`card-status-notice-${notice.id}`}
    >
      {!notice.read && (
        <span className="absolute bottom-0 left-0 top-0 w-1 bg-amber-500" />
      )}

      <div className="flex gap-3 p-3 sm:p-4">
        <div
          className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl ${
            isWarning
              ? "bg-orange-100 text-orange-700"
              : "bg-amber-100 text-amber-700"
          }`}
        >
          {isWarning ? (
            <AlertTriangle size={18} />
          ) : (
            <BellRing size={18} />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-[10px] font-bold uppercase tracking-wider ${
                isWarning ? "text-orange-700" : "text-amber-700"
              }`}
            >
              {isWarning ? "Warning" : "App update"}
            </span>

            {!notice.read && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                New
              </span>
            )}
          </div>

          <h3 className="mt-1 text-sm font-bold text-gray-900">
            {notice.title}
          </h3>

          <p className="mt-1.5 whitespace-pre-wrap text-sm leading-5 text-gray-700">
            {notice.content}
          </p>

          {(notice.replies ?? []).length > 0 && (
            <div className="mt-3 space-y-2 border-l-2 border-amber-300 pl-3">
              {notice.replies.map((reply) => (
                <div
                  key={reply.id}
                  className="rounded-lg bg-amber-50 px-3 py-2"
                  data-testid={`status-notification-reply-${reply.id}`}
                >
                  <p className="whitespace-pre-wrap text-sm text-gray-800">
                    {reply.content}
                  </p>

                  <time className="mt-1 block text-right text-[10px] text-gray-500">
                    {new Date(reply.created_at).toLocaleString()}
                  </time>
                </div>
              ))}
            </div>
          )}

          {notice.allow_replies && (
            <form
              onSubmit={handleSubmit}
              className="mt-3 flex items-end gap-2"
            >
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                rows={2}
                maxLength={2000}
                placeholder="Reply privately to ChatWeaver..."
                aria-label={`Reply to ${notice.title}`}
                className="min-h-10 min-w-0 flex-1 resize-y rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-amber-500"
              />

              <button
                type="submit"
                disabled={!draft.trim() || sending}
                aria-label="Send notification response"
                className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-amber-500 text-white transition hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Send size={16} />
                )}
              </button>
            </form>
          )}

          {notice.allow_replies && (
            <p className="mt-2 text-[10px] text-gray-500">
              Your response is private and only visible to you and ChatWeaver admins.
            </p>
          )}

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-amber-100 pt-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-gray-500">
              <Clock3 size={13} />
              {new Date(notice.created_at).toLocaleString(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </span>

            {!notice.read ? (
              <button
                type="button"
                onClick={onRead}
                disabled={isMarkingRead}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:cursor-wait disabled:opacity-50"
                data-testid={`button-mark-status-notice-read-${notice.id}`}
              >
                {isMarkingRead ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Check size={13} />
                )}
                {isMarkingRead ? "Marking..." : "Mark as read"}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] text-gray-500">
                <Check size={13} />
                Read
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

export default function StatusUpdates({
  onBack,
  myProfile: suppliedMyProfile,
}: Props) {
  const myProfile: StatusProfile = suppliedMyProfile ?? {
    display_name: "My status",
  };

  const queryClient = useQueryClient();

  const notificationsQuery = useGetMyNotifications({
    query: {
      queryKey: getGetMyNotificationsQueryKey(),
      staleTime: 20_000,
      refetchInterval: REFRESH_INTERVAL,
      refetchOnWindowFocus: true,
    },
  });

  const markRead = useMarkNotificationRead();
  const replyToNotification = useReplyToNotification();

  const [dismissedNoticeIds, setDismissedNoticeIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [markingNoticeId, setMarkingNoticeId] = useState<string | null>(null);

  const notices = [...(notificationsQuery.data ?? [])]
    .filter((notice) => !dismissedNoticeIds.has(notice.id))
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() -
        new Date(a.created_at).getTime(),
    );

  const unreadNotices = notices.filter((notice) => !notice.read).length;

  /* ------------------------------------------------------------------------ */
  /* Status state                                                             */
  /* ------------------------------------------------------------------------ */

  const [feed, setFeed] = useState<StatusFeed>({
    my_statuses: [],
    users: [],
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [composer, setComposer] = useState<StatusType | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [text, setText] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFileUrl, setSelectedFileUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [posting, setPosting] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const [viewer, setViewer] = useState<{
    user: StatusProfile;
    statuses: Status[];
    index: number;
    own: boolean;
  } | null>(null);

  const [viewerMediaUrl, setViewerMediaUrl] = useState<string | null>(null);
  const [viewerMediaLoading, setViewerMediaLoading] = useState(false);
  const [viewerMediaError, setViewerMediaError] = useState("");
  const [viewerPaused, setViewerPaused] = useState(false);
  const [viewerElapsed, setViewerElapsed] = useState(0);
  const [viewerReady, setViewerReady] = useState(false);

  const [ownStatusImageUrl, setOwnStatusImageUrl] = useState<string | null>(
    null,
  );

  const [menuStatus, setMenuStatus] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);

  const refreshTimerRef = useRef<number | null>(null);
  const messageTimerRef = useRef<number | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const viewerAdvanceTimerRef = useRef<number | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingStreamRef = useRef<MediaStream | null>(null);

  const pendingPreviewRef = useRef<string | null>(null);
  const pendingStatusIdRef = useRef<string | null>(null);
  const publishingRef = useRef(false);

  const holdStartedRef = useRef<number | null>(null);
  const wasLongPressRef = useRef(false);

  const currentStatus = viewer?.statuses[viewer.index];

  const activeMyStatuses = feed.my_statuses.filter(isStatusActive);

  const latestOwnImageStatus = sortStatusesNewestFirst(
    activeMyStatuses.filter((status) => status.type === "image"),
  )[0];

  const showMessage = useCallback((message: string) => {
    setSuccessMessage(message);

    if (messageTimerRef.current !== null) {
      window.clearTimeout(messageTimerRef.current);
    }

    messageTimerRef.current = window.setTimeout(() => {
      setSuccessMessage("");
      messageTimerRef.current = null;
    }, 2500);
  }, []);

  /* ------------------------------------------------------------------------ */
  /* Notification actions                                                     */
  /* ------------------------------------------------------------------------ */

  const handleNotificationRead = (notice: SystemNotification) => {
    if (notice.read || markingNoticeId) return;

    setMarkingNoticeId(notice.id);

    // Hide immediately while the request is being processed.
    setDismissedNoticeIds((current) => {
      const next = new Set(current);
      next.add(notice.id);
      return next;
    });

    markRead.mutate(
      { id: notice.id },
      {
        onSuccess: () => {
          queryClient.setQueryData<SystemNotification[]>(
            getGetMyNotificationsQueryKey(),
            (old) =>
              old?.map((item) =>
                item.id === notice.id
                  ? { ...item, read: true }
                  : item,
              ),
          );

          void queryClient.invalidateQueries({
            queryKey: getGetMyNotificationsQueryKey(),
          });
        },
        onError: () => {
          // Restore the notification if marking it as read fails.
          setDismissedNoticeIds((current) => {
            const next = new Set(current);
            next.delete(notice.id);
            return next;
          });

          showMessage("Could not mark notification as read");
        },
        onSettled: () => {
          setMarkingNoticeId(null);
        },
      },
    );
  };

  const handleNotificationReply = async (
    id: string,
    content: string,
  ): Promise<boolean> => {
    try {
      await replyToNotification.mutateAsync({
        id,
        data: { content },
      });

      // Hide the notification immediately after a successful reply.
      setDismissedNoticeIds((current) => {
        const next = new Set(current);
        next.add(id);
        return next;
      });

      void queryClient.invalidateQueries({
        queryKey: getGetMyNotificationsQueryKey(),
      });

      showMessage("Response sent successfully");

      return true;
    } catch {
      showMessage("Could not send your response");
      return false;
    }
  };

  const loadFeed = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }

    try {
      const result = await apiRequest<StatusFeed>(API);

      setFeed({
        my_statuses: Array.isArray(result.my_statuses)
          ? result.my_statuses
          : [],
        users: Array.isArray(result.users) ? result.users : [],
      });

      setError("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load updates",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadFeed();

    refreshTimerRef.current = window.setInterval(() => {
      void loadFeed(true);
    }, REFRESH_INTERVAL);

    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearInterval(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }

      if (messageTimerRef.current !== null) {
        window.clearTimeout(messageTimerRef.current);
        messageTimerRef.current = null;
      }

      if (recordingTimerRef.current !== null) {
        window.clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }

      if (viewerAdvanceTimerRef.current !== null) {
        window.clearTimeout(viewerAdvanceTimerRef.current);
        viewerAdvanceTimerRef.current = null;
      }

      recordingStreamRef.current?.getTracks().forEach((track) => track.stop());

      if (mediaRecorderRef.current?.state === "recording") {
        mediaRecorderRef.current.stop();
      }

      if (pendingPreviewRef.current) {
        URL.revokeObjectURL(pendingPreviewRef.current);
        pendingPreviewRef.current = null;
      }
    };
  }, [loadFeed]);

  useEffect(() => {
    if (!viewer) return;

    const previousOverflow = document.body.style.overflow;
    const previousTouchAction = document.body.style.touchAction;

    document.body.style.overflow = "hidden";
    document.body.style.touchAction = "none";

    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.touchAction = previousTouchAction;
    };
  }, [Boolean(viewer)]);

  const moveViewer = useCallback((direction: -1 | 1) => {
    if (viewerAdvanceTimerRef.current !== null) {
      window.clearTimeout(viewerAdvanceTimerRef.current);
      viewerAdvanceTimerRef.current = null;
    }

    setViewer((current) => {
      if (!current) return current;

      const nextIndex = current.index + direction;

      if (nextIndex < 0) {
        return current;
      }

      if (nextIndex >= current.statuses.length) {
        return null;
      }

      return {
        ...current,
        index: nextIndex,
      };
    });

    setMenuStatus(null);
    setViewerElapsed(0);
    setViewerReady(false);
    setViewerPaused(false);
  }, []);

  useEffect(() => {
    if (!viewer) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setViewer(null);
        setMenuStatus(null);
        setViewerPaused(false);
      }

      if (event.key === "ArrowRight") {
        moveViewer(1);
      }

      if (event.key === "ArrowLeft") {
        moveViewer(-1);
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [Boolean(viewer), moveViewer]);

  useEffect(() => {
    if (!selectedFile) {
      setSelectedFileUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(selectedFile);
    setSelectedFileUrl(objectUrl);

    return () => URL.revokeObjectURL(objectUrl);
  }, [selectedFile]);

  useEffect(() => {
    if (!latestOwnImageStatus) {
      setOwnStatusImageUrl(null);
      return;
    }

    if (
      latestOwnImageStatus.id === pendingStatusIdRef.current &&
      pendingPreviewRef.current
    ) {
      setOwnStatusImageUrl(pendingPreviewRef.current);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    setOwnStatusImageUrl(null);

    fetchStatusMedia(latestOwnImageStatus.id)
      .then((url) => {
        objectUrl = url;

        if (!cancelled) {
          setOwnStatusImageUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOwnStatusImageUrl(null);
        }
      });

    return () => {
      cancelled = true;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [latestOwnImageStatus?.id]);

  useEffect(() => {
    if (!currentStatus) {
      setViewerMediaUrl(null);
      setViewerMediaLoading(false);
      setViewerMediaError("");
      setViewerReady(false);
      return;
    }

    setViewerElapsed(0);
    setViewerReady(false);
    setViewerMediaError("");

    if (currentStatus.type === "text") {
      setViewerMediaUrl(null);
      setViewerMediaLoading(false);
      setViewerReady(true);
      return;
    }

    if (
      currentStatus.id === pendingStatusIdRef.current &&
      pendingPreviewRef.current
    ) {
      setViewerMediaUrl(pendingPreviewRef.current);
      setViewerMediaLoading(false);
      setViewerReady(true);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    setViewerMediaUrl(null);
    setViewerMediaLoading(true);

    fetchStatusMedia(currentStatus.id)
      .then((url) => {
        objectUrl = url;

        if (!cancelled) {
          setViewerMediaUrl(url);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setViewerMediaError(
            err instanceof Error ? err.message : "Failed to load media",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setViewerMediaLoading(false);
        }
      });

    return () => {
      cancelled = true;

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [currentStatus?.id, currentStatus?.type]);

  const closeComposer = () => {
    if (posting || recording) return;

    setComposer(null);
    setText("");
    setSelectedFile(null);
    setUploading(false);
  };

  const openComposer = (type: StatusType) => {
    setShowAddMenu(false);
    setComposer(type);
    setText("");
    setSelectedFile(null);

    if (type === "image") {
      window.setTimeout(() => fileInputRef.current?.click(), 50);
    }
  };

  const handleFileChange = (
    event: React.ChangeEvent<HTMLInputElement>,
    type: "image" | "audio",
  ) => {
    const file = event.target.files?.[0];

    if (!file) return;

    if (file.size > MAX_FILE_SIZE) {
      showMessage("File must be smaller than 25 MB");
      event.target.value = "";
      return;
    }

    if (type === "image" && !file.type.startsWith("image/")) {
      showMessage("Please select an image");
      event.target.value = "";
      return;
    }

    if (type === "audio" && !file.type.startsWith("audio/")) {
      showMessage("Please select an audio file");
      event.target.value = "";
      return;
    }

    setSelectedFile(file);
    setComposer(type);
    setShowAddMenu(false);
    event.target.value = "";
  };

  const startRecording = async () => {
    if (recording || posting) return;

    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      showMessage("Audio recording is not supported by this browser");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

      recordingStreamRef.current = stream;
      recordingChunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordingChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(recordingChunksRef.current, {
          type: mimeType,
        });

        const extension = mimeType.includes("ogg")
          ? "ogg"
          : mimeType.includes("mp4")
            ? "m4a"
            : "webm";

        const file = new File(
          [blob],
          `chatweaver-audio-status.${extension}`,
          { type: mimeType },
        );

        recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
        recordingStreamRef.current = null;

        setRecording(false);

        if (recordingTimerRef.current !== null) {
          window.clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }

        if (file.size > MAX_FILE_SIZE) {
          showMessage("Recording is larger than 25 MB");
          return;
        }

        if (file.size > 0) {
          setSelectedFile(file);
          setComposer("audio");
          showMessage("Recording ready to share");
        } else {
          showMessage("No audio was recorded");
        }
      };

      recorder.start();
      setRecording(true);
      setRecordingSeconds(0);

      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((seconds) => seconds + 1);
      }, 1000);
    } catch (err) {
      const errorName =
        err instanceof DOMException ? err.name : "";

      if (
        errorName === "NotAllowedError" ||
        errorName === "PermissionDeniedError"
      ) {
        showMessage("Please allow microphone access to record audio");
      } else {
        showMessage("Unable to access the microphone");
      }
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
  };

  const uploadMedia = async (
    file: File,
    type: "image" | "audio",
  ): Promise<UploadResult> => {
    const session = await apiRequest<UploadSession>(
      `${API}/uploads`,
      {
        method: "POST",
        body: JSON.stringify({
          type,
          file_name: file.name,
          mime_type: file.type,
          size: file.size,
        }),
      },
    );

    const chunkSize = session.chunk_size;

    if (!chunkSize || chunkSize <= 0 || !session.total_chunks) {
      throw new Error("Unable to upload this file");
    }

    for (let index = 0; index < session.total_chunks; index += 1) {
      const start = index * chunkSize;
      const end = Math.min(start + chunkSize, file.size);
      const chunk = file.slice(start, end);

      const headers = getAuthHeaders({
        "Content-Type": "application/octet-stream",
      });

      const response = await fetch(
        `${API}/uploads/${encodeURIComponent(session.upload_id)}/chunks/${index}`,
        {
          method: "PUT",
          credentials: "include",
          headers,
          body: chunk,
        },
      );

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error("Your session has expired. Please sign in again.");
        }

        let message = "Failed to upload file";

        try {
          message = getErrorMessage(await response.json(), message);
        } catch {
          // Keep the fallback message.
        }

        throw new Error(message);
      }
    }

    return apiRequest<UploadResult>(
      `${API}/uploads/${encodeURIComponent(session.upload_id)}/complete`,
      { method: "POST" },
    );
  };

  const publishDraft = async (
    draft: StatusDraft,
    temporaryStatus: Status,
  ) => {
    if (publishingRef.current) return;

    publishingRef.current = true;
    setPosting(true);
    setUploading(Boolean(draft.file && !draft.mediaId));

    try {
      let mediaId = draft.mediaId;

      if (
        (draft.type === "image" || draft.type === "audio") &&
        draft.file &&
        !mediaId
      ) {
        const uploaded = await uploadMedia(draft.file, draft.type);
        mediaId = uploaded.media_id;
        draft.mediaId = mediaId;
      }

      await apiRequest(API, {
        method: "POST",
        body: JSON.stringify({
          type: draft.type,
          ...(draft.type === "text" ? { text: draft.text.trim() } : {}),
          ...(mediaId ? { media_id: mediaId } : {}),
        }),
      });

      const result = await apiRequest<StatusFeed>(API);

      const updatedFeed: StatusFeed = {
        my_statuses: Array.isArray(result.my_statuses)
          ? result.my_statuses
          : [],
        users: Array.isArray(result.users) ? result.users : [],
      };

      setFeed(updatedFeed);

      const publishedStatus = sortStatusesNewestFirst(
        updatedFeed.my_statuses.filter(isStatusActive),
      ).find((item) => item.id !== temporaryStatus.id);

      if (publishedStatus) {
        setViewer((current) => {
          if (!current || !current.own) return current;

          const remaining = current.statuses.filter(
            (item) => item.id !== temporaryStatus.id,
          );

          const updatedStatuses = sortStatusesOldestFirst([
            ...remaining,
            publishedStatus,
          ]);

          return {
            ...current,
            statuses: updatedStatuses,
            index: updatedStatuses.findIndex(
              (item) => item.id === publishedStatus.id,
            ),
          };
        });
      }

      if (pendingPreviewRef.current) {
        URL.revokeObjectURL(pendingPreviewRef.current);
        pendingPreviewRef.current = null;
      }

      pendingStatusIdRef.current = null;

      showMessage("Status posted successfully");
    } catch (err) {
      showMessage(
        err instanceof Error ? err.message : "Failed to post status",
      );
    } finally {
      publishingRef.current = false;
      setPosting(false);
      setUploading(false);
    }
  };

  const createStatus = async () => {
    if (!composer || posting || uploading || recording) return;

    if (composer === "text" && !text.trim()) {
      showMessage("Write something first");
      return;
    }

    if (
      (composer === "image" || composer === "audio") &&
      !selectedFile
    ) {
      showMessage("Choose a file or record audio first");
      return;
    }

    const draft: StatusDraft = {
      type: composer,
      text,
      file: selectedFile,
    };

    const now = new Date();

    const temporaryStatus: Status = {
      id: `pending-${Date.now()}`,
      user_id: "me",
      type: composer,
      text: composer === "text" ? text.trim() : null,
      created_at: now.toISOString(),
      expires_at: new Date(
        now.getTime() + 24 * 60 * 60 * 1000,
      ).toISOString(),
    };

    if (selectedFile) {
      if (pendingPreviewRef.current) {
        URL.revokeObjectURL(pendingPreviewRef.current);
      }

      pendingPreviewRef.current = URL.createObjectURL(selectedFile);
    }

    pendingStatusIdRef.current = temporaryStatus.id;

    const existingStatuses = feed.my_statuses.filter(isStatusActive);

    setFeed((current) => ({
      ...current,
      my_statuses: [
        temporaryStatus,
        ...current.my_statuses.filter(isStatusActive),
      ],
    }));

    setViewer({
      user: myProfile,
      statuses: [
        ...sortStatusesOldestFirst(existingStatuses),
        temporaryStatus,
      ],
      index: existingStatuses.length,
      own: true,
    });

    setViewerElapsed(0);
    setViewerReady(composer === "text");
    setViewerPaused(false);

    setComposer(null);
    setText("");
    setSelectedFile(null);
    setShowAddMenu(false);

    void publishDraft(draft, temporaryStatus);
  };

  const openViewer = (
    user: StatusProfile,
    statuses: Status[],
    own: boolean,
    index = 0,
  ) => {
    const activeStatuses = statuses.filter(isStatusActive);

    if (!activeStatuses.length) return;

    const orderedStatuses =
      !own && activeStatuses.some((status) => !status.viewed)
        ? sortStatusesOldestFirst(activeStatuses)
        : activeStatuses;

    setMenuStatus(null);
    setViewerPaused(false);
    setViewerElapsed(0);
    setViewerReady(false);

    setViewer({
      user,
      statuses: orderedStatuses,
      index: Math.min(index, orderedStatuses.length - 1),
      own,
    });
  };

  const recordView = useCallback(async (status: Status) => {
    try {
      await apiRequest(
        `${API}/${encodeURIComponent(status.id)}/views`,
        { method: "POST" },
      );

      setFeed((current) => ({
        ...current,
        users: current.users.map((group) => {
          const statuses = group.statuses.map((item) =>
            item.id === status.id ? { ...item, viewed: true } : item,
          );

          return {
            ...group,
            statuses,
            has_unviewed: statuses.some(
              (item) => !item.viewed && isStatusActive(item),
            ),
          };
        }),
      }));

      setViewer((current) => {
        if (!current || current.own) return current;

        return {
          ...current,
          statuses: current.statuses.map((item) =>
            item.id === status.id ? { ...item, viewed: true } : item,
          ),
        };
      });
    } catch {
      // Viewing remains available if tracking temporarily fails.
    }
  }, []);

  useEffect(() => {
    if (!viewer || viewer.own || !currentStatus) return;

    if (!currentStatus.viewed) {
      void recordView(currentStatus);
    }
  }, [
    viewer?.index,
    viewer?.own,
    currentStatus?.id,
    currentStatus?.viewed,
    recordView,
  ]);

  useEffect(() => {
    if (!viewer || !viewerReady || viewerPaused || !currentStatus) {
      return;
    }

    const interval: number = window.setInterval(() => {
      setViewerElapsed((elapsed) => {
        const next = Math.min(elapsed + 50, STATUS_DURATION);

        if (next >= STATUS_DURATION) {
          window.clearInterval(interval);

          if (viewerAdvanceTimerRef.current !== null) {
            window.clearTimeout(viewerAdvanceTimerRef.current);
          }

          viewerAdvanceTimerRef.current = window.setTimeout(() => {
            moveViewer(1);
            viewerAdvanceTimerRef.current = null;
          }, 0);
        }

        return next;
      });
    }, 50);

    return () => {
      window.clearInterval(interval);
    };
  }, [
    viewer?.index,
    viewer?.statuses.length,
    viewerReady,
    viewerPaused,
    currentStatus?.id,
    moveViewer,
  ]);

  const handleViewerPointerDown = () => {
    holdStartedRef.current = Date.now();
    wasLongPressRef.current = false;
    setViewerPaused(true);
  };

  const handleViewerPointerUp = () => {
    if (holdStartedRef.current !== null) {
      wasLongPressRef.current =
        Date.now() - holdStartedRef.current > 180;
    }

    holdStartedRef.current = null;
    setViewerPaused(false);
  };

  const handleViewerPointerLeave = () => {
    holdStartedRef.current = null;
    setViewerPaused(false);
  };

  const deleteStatus = async (status: Status) => {
    if (deleting) return;

    const confirmed = window.confirm("Delete this status update?");
    if (!confirmed) return;

    setDeleting(true);

    try {
      await apiRequest(
        `${API}/${encodeURIComponent(status.id)}`,
        { method: "DELETE" },
      );

      setFeed((current) => ({
        ...current,
        my_statuses: current.my_statuses.filter(
          (item) => item.id !== status.id,
        ),
      }));

      setMenuStatus(null);
      setViewer(null);
      showMessage("Status deleted");
      await loadFeed(true);
    } catch (err) {
      showMessage(
        err instanceof Error ? err.message : "Failed to delete status",
      );
    } finally {
      setDeleting(false);
    }
  };

  const recentUsers = feed.users
    .map((group) => ({
      ...group,
      statuses: group.statuses.filter(isStatusActive),
    }))
    .filter(
      (group) => group.has_unviewed && group.statuses.length > 0,
    );

  const viewedUsers = feed.users
    .map((group) => ({
      ...group,
      statuses: group.statuses.filter(isStatusActive),
    }))
    .filter(
      (group) => !group.has_unviewed && group.statuses.length > 0,
    );

  const renderUserRow = (
    group: StatusUserGroup,
    viewed: boolean,
  ) => {
    const latestStatus = sortStatusesNewestFirst(group.statuses)[0];

    return (
      <div
        key={group.user.id || group.user.user_id || group.user.username}
        className="group flex items-center gap-3 px-4 py-3 transition hover:bg-gray-50 dark:hover:bg-gray-800/60"
      >
        <Avatar
          user={group.user}
          viewed={viewed}
          onClick={() => openViewer(group.user, group.statuses, false)}
        />

        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={() => openViewer(group.user, group.statuses, false)}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-semibold text-gray-900 dark:text-gray-100">
              {getDisplayName(group.user)}
            </span>

            <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
              {latestStatus ? timeAgo(latestStatus.created_at) : ""}
            </span>
          </div>

          <div className="mt-1 flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400">
            {latestStatus?.type === "image" && <ImageIcon size={14} />}
            {latestStatus?.type === "audio" && <Headphones size={14} />}

            <span className="truncate">
              {latestStatus?.type === "text"
                ? latestStatus.text || "Text update"
                : latestStatus?.type === "image"
                  ? "Photo"
                  : "Audio"}
            </span>

            {group.statuses.length > 1 && (
              <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs dark:bg-gray-700">
                {group.statuses.length}
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => openViewer(group.user, group.statuses, false)}
          className="rounded-full p-2 text-gray-400 opacity-0 transition hover:bg-gray-200 hover:text-gray-700 group-hover:opacity-100 dark:hover:bg-gray-700 dark:hover:text-white"
          aria-label="Open status"
        >
          <ChevronRight size={18} />
        </button>
      </div>
    );
  };

  return (
    <div className="relative min-h-full bg-white pb-24 text-gray-900 dark:bg-gray-950 dark:text-gray-100">
      <div className="sticky top-0 z-20 flex items-center justify-between border-b border-gray-200 bg-white/95 px-4 py-3 backdrop-blur dark:border-gray-800 dark:bg-gray-950/95">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="rounded-full p-2 hover:bg-gray-100 dark:hover:bg-gray-800"
              aria-label="Go back"
            >
              <ArrowLeft size={20} />
            </button>
          )}

          <div>
            <h2 className="text-lg font-bold">Updates</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Share moments with everyone
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            void loadFeed(true);
            void notificationsQuery.refetch();
          }}
          disabled={refreshing || notificationsQuery.isFetching}
          className="rounded-full p-2 text-gray-500 hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-gray-800"
          aria-label="Refresh updates"
        >
          <RefreshCw
            size={19}
            className={
              refreshing || notificationsQuery.isFetching
                ? "animate-spin"
                : ""
            }
          />
        </button>
      </div>

      {successMessage && (
        <div className="fixed left-1/2 top-20 z-[80] -translate-x-1/2 rounded-full bg-gray-900 px-4 py-2 text-sm font-medium text-white shadow-lg">
          {successMessage}
        </div>
      )}

      {error && (
        <div className="mx-4 mt-4 flex items-center justify-between rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadFeed()}
            className="font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-5 p-4">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className="flex animate-pulse items-center gap-3"
            >
              <div className="h-14 w-14 rounded-full bg-gray-200 dark:bg-gray-800" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-32 rounded bg-gray-200 dark:bg-gray-800" />
                <div className="h-3 w-48 rounded bg-gray-100 dark:bg-gray-900" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Golden notifications - displayed above My status */}
          {(notices.length > 0 ||
            notificationsQuery.isLoading ||
            notificationsQuery.isError) && (
            <section
              className="border-b border-amber-200 bg-gradient-to-b from-amber-50 to-white px-4 py-4 dark:border-amber-900/50 dark:from-amber-950/30 dark:to-gray-950"
              data-testid="status-notifications-section"
            >
              <div className="mb-3 flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300">
                    <BellRing size={18} />
                  </span>

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-amber-950 dark:text-amber-200">
                        Notifications
                      </h3>

                      {unreadNotices > 0 && (
                        <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                          {unreadNotices} new
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-amber-800/75 dark:text-amber-300/70">
                      Important updates from ChatWeaver
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void notificationsQuery.refetch()}
                  disabled={notificationsQuery.isFetching}
                  aria-label="Refresh notifications"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-amber-800 transition hover:bg-amber-100 disabled:opacity-50 dark:text-amber-300 dark:hover:bg-amber-900/40"
                >
                  <RefreshCw
                    size={16}
                    className={
                      notificationsQuery.isFetching ? "animate-spin" : ""
                    }
                  />
                </button>
              </div>

              {notificationsQuery.isLoading ? (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-white/80 px-4 py-4 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-gray-900/60 dark:text-amber-200">
                  <Loader2 size={16} className="animate-spin" />
                  Loading notifications...
                </div>
              ) : notificationsQuery.isError ? (
                <div className="rounded-xl border border-amber-200 bg-white/80 px-4 py-4 dark:border-amber-900/50 dark:bg-gray-900/60">
                  <p className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                    Notifications aren't available
                  </p>
                  <p className="mt-1 text-xs text-amber-800/75 dark:text-amber-300/70">
                    Check your connection and try again.
                  </p>
                  <button
                    type="button"
                    onClick={() => void notificationsQuery.refetch()}
                    className="mt-3 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-white transition hover:bg-amber-600"
                  >
                    Try again
                  </button>
                </div>
              ) : notices.length === 0 ? (
                <div className="rounded-xl border border-dashed border-amber-300 bg-white/60 px-4 py-4 text-center dark:border-amber-900/60 dark:bg-gray-900/40">
                  <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
                    You're all caught up
                  </p>
                  <p className="mt-1 text-xs text-amber-800/70 dark:text-amber-300/70">
                    Important notifications will appear here.
                  </p>
                </div>
              ) : (
                <div className="space-y-3" data-testid="list-status-notifications">
                  {notices.map((notice) => (
                    <NotificationCard
                      key={notice.id}
                      notice={notice}
                      isMarkingRead={markingNoticeId === notice.id}
                      onRead={() => handleNotificationRead(notice)}
                      onReply={handleNotificationReply}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {/* My status */}
          <div className="border-b border-gray-100 px-4 py-4 dark:border-gray-800">
            <div className="flex items-center gap-3">
              <div className="relative">
                <Avatar
                  user={myProfile}
                  viewed
                  imageOverride={ownStatusImageUrl}
                  onClick={() =>
                    activeMyStatuses.length
                      ? openViewer(myProfile, activeMyStatuses, true)
                      : setShowAddMenu(true)
                  }
                />

                <button
                  type="button"
                  onClick={() => setShowAddMenu((value) => !value)}
                  className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-white dark:border-gray-950"
                  aria-label="Choose status type"
                >
                  <Plus size={14} />
                </button>
              </div>

              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() =>
                  activeMyStatuses.length
                    ? openViewer(myProfile, activeMyStatuses, true)
                    : setShowAddMenu(true)
                }
              >
                <span className="block font-semibold">My status</span>
                <span className="mt-1 block truncate text-sm text-gray-500 dark:text-gray-400">
                  {activeMyStatuses.length
                    ? `${activeMyStatuses.length} active update${activeMyStatuses.length === 1 ? "" : "s"}`
                    : "Tap + to add a status update"}
                </span>
              </button>

              {activeMyStatuses.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    openViewer(myProfile, activeMyStatuses, true)
                  }
                  className="rounded-full px-3 py-2 text-sm font-semibold text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                >
                  View
                </button>
              )}
            </div>
          </div>

          {recentUsers.length > 0 && (
            <section className="py-3">
              <div className="px-4 pb-2 pt-1">
                <h3 className="text-sm font-bold text-gray-500 dark:text-gray-400">
                  Recent updates
                </h3>
              </div>

              <div>
                {recentUsers.map((group) => renderUserRow(group, false))}
              </div>
            </section>
          )}

          {viewedUsers.length > 0 && (
            <section className="border-t border-gray-100 py-3 dark:border-gray-800">
              <div className="px-4 pb-2 pt-1">
                <h3 className="text-sm font-bold text-gray-500 dark:text-gray-400">
                  Viewed updates
                </h3>
              </div>

              <div>
                {viewedUsers.map((group) => renderUserRow(group, true))}
              </div>
            </section>
          )}

          {!recentUsers.length && !viewedUsers.length && (
            <div className="flex flex-col items-center px-6 py-16 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40">
                <Clock size={28} />
              </div>

              <h3 className="font-semibold">No updates yet</h3>

              <p className="mt-2 max-w-xs text-sm text-gray-500 dark:text-gray-400">
                When people share status updates, they will appear here.
              </p>
            </div>
          )}
        </>
      )}

      {showAddMenu && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 p-4 sm:items-center">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl dark:bg-gray-900">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-bold">Create an update</h3>
              <button
                type="button"
                onClick={() => setShowAddMenu(false)}
                className="rounded-full p-2 hover:bg-gray-100 dark:hover:bg-gray-800"
                aria-label="Close"
              >
                <X size={19} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => openComposer("text")}
                className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 p-4 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
              >
                <Pencil className="text-gray-700 dark:text-gray-200" />
                <span className="text-sm font-semibold">Text</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAddMenu(false);
                  setComposer("image");
                  window.setTimeout(() => cameraInputRef.current?.click(), 50);
                }}
                className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 p-4 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
              >
                <Camera className="text-emerald-600" />
                <span className="text-sm font-semibold">Take photo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAddMenu(false);
                  setComposer("image");
                  window.setTimeout(() => fileInputRef.current?.click(), 50);
                }}
                className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 p-4 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
              >
                <ImageIcon className="text-emerald-600" />
                <span className="text-sm font-semibold">Choose photo</span>
              </button>

              <button
                type="button"
                onClick={() => openComposer("audio")}
                className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 p-4 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
              >
                <Mic className="text-violet-600" />
                <span className="text-sm font-semibold">Audio</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => handleFileChange(event, "image")}
      />

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => handleFileChange(event, "image")}
      />

      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(event) => handleFileChange(event, "audio")}
      />

      {composer && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-lg rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-gray-900 sm:rounded-2xl">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold">
                  {composer === "text"
                    ? "Text status"
                    : composer === "image"
                      ? "Photo status"
                      : "Audio status"}
                </h3>

                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  Your status disappears after 24 hours
                </p>
              </div>

              <button
                type="button"
                onClick={closeComposer}
                disabled={posting || recording}
                className="rounded-full p-2 hover:bg-gray-100 dark:hover:bg-gray-800"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            {composer === "text" && (
              <div>
                <textarea
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="What's on your mind?"
                  maxLength={MAX_TEXT_LENGTH}
                  rows={6}
                  autoFocus
                  className="w-full resize-none rounded-xl border border-gray-200 bg-gray-50 p-4 text-base outline-none focus:border-emerald-500 dark:border-gray-700 dark:bg-gray-800"
                />

                <p className="mt-1 text-right text-xs text-gray-500">
                  {text.length}/{MAX_TEXT_LENGTH}
                </p>
              </div>
            )}

            {composer === "image" && (
              <div className="space-y-3">
                {selectedFile && selectedFileUrl ? (
                  <div className="overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800">
                    <img
                      src={selectedFileUrl}
                      alt="Status preview"
                      className="mx-auto max-h-80 max-w-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 px-3 py-8 text-gray-500 hover:border-emerald-500 dark:border-gray-700"
                    >
                      <Camera size={30} />
                      <span className="mt-2 text-sm font-semibold">
                        Take a photo
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-gray-300 px-3 py-8 text-gray-500 hover:border-emerald-500 dark:border-gray-700"
                    >
                      <ImageIcon size={30} />
                      <span className="mt-2 text-sm font-semibold">
                        Choose from files
                      </span>
                    </button>
                  </div>
                )}

                {selectedFile && (
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate text-gray-500">
                      {selectedFile.name}
                    </span>

                    <button
                      type="button"
                      onClick={() => cameraInputRef.current?.click()}
                      className="shrink-0 font-semibold text-emerald-600"
                    >
                      Retake
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="shrink-0 font-semibold text-emerald-600"
                    >
                      Choose another
                    </button>
                  </div>
                )}
              </div>
            )}

            {composer === "audio" && (
              <div className="space-y-4 rounded-xl border border-gray-200 p-5 dark:border-gray-700">
                {selectedFile && selectedFileUrl ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <div className="rounded-full bg-violet-100 p-3 text-violet-600 dark:bg-violet-950/50">
                        <Headphones size={24} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">
                          {selectedFile.name}
                        </p>
                        <p className="text-xs text-gray-500">
                          {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB
                        </p>
                      </div>
                    </div>

                    <audio
                      controls
                      src={selectedFileUrl}
                      className="w-full"
                    />

                    <button
                      type="button"
                      onClick={() => setSelectedFile(null)}
                      className="text-sm font-semibold text-red-600"
                    >
                      Remove recording
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col items-center py-3 text-center">
                      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-violet-100 text-violet-600 dark:bg-violet-950/50">
                        <Mic size={30} />
                      </div>

                      <p className="mt-3 font-semibold">
                        {recording ? "Recording audio..." : "Add an audio update"}
                      </p>

                      <p className="mt-1 text-xs text-gray-500">
                        {recording
                          ? `Recording time: ${recordingSeconds}s`
                          : "Record a new clip or choose an audio file"}
                      </p>
                    </div>

                    {recording ? (
                      <button
                        type="button"
                        onClick={stopRecording}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 py-3 font-semibold text-white hover:bg-red-700"
                      >
                        <Square size={16} />
                        Stop recording
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void startRecording()}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 font-semibold text-white hover:bg-violet-700"
                      >
                        <Mic size={18} />
                        Record audio
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={recording}
                      onClick={() => audioInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:hover:bg-gray-800"
                    >
                      <Headphones size={17} />
                      Choose audio file
                    </button>
                  </>
                )}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={closeComposer}
                disabled={posting || recording}
                className="rounded-full px-5 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => void createStatus()}
                disabled={
                  posting ||
                  uploading ||
                  recording ||
                  (composer === "text" && !text.trim()) ||
                  (composer !== "text" && !selectedFile)
                }
                className="flex items-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {posting || uploading ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Send size={16} />
                )}
                {uploading ? "Uploading..." : posting ? "Sharing..." : "Share status"}
              </button>
            </div>
          </div>
        </div>
      )}

      {viewer &&
        currentStatus &&
        createPortal(
          <div
            className="fixed inset-0 z-[2147483647] isolate flex h-[100dvh] min-h-[100dvh] w-screen items-center justify-center overflow-hidden overscroll-none bg-black"
            role="dialog"
            aria-modal="true"
            aria-label="Status viewer"
          >
            <div className="relative flex h-full w-full max-w-2xl flex-col overflow-hidden bg-gray-950 sm:h-[94dvh] sm:rounded-xl">
              <div className="absolute left-0 right-0 top-0 z-30 p-4">
                <StatusProgress
                  statuses={viewer.statuses}
                  activeIndex={viewer.index}
                  elapsed={viewerElapsed}
                />

                <div className="mt-4 flex items-center gap-3">
                  {viewer.own ? (
                    <div className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-gray-700 text-sm font-bold text-white">
                      {ownStatusImageUrl ? (
                        <img
                          src={ownStatusImageUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        getInitials(getDisplayName(myProfile))
                      )}
                    </div>
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full bg-gray-700 text-xs font-bold text-white">
                      {getAvatar(viewer.user) ? (
                        <img
                          src={getAvatar(viewer.user) || ""}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        getInitials(getDisplayName(viewer.user))
                      )}
                    </span>
                  )}

                  <div className="min-w-0 flex-1 text-white">
                    <p className="truncate text-sm font-semibold">
                      {viewer.own ? "My status" : getDisplayName(viewer.user)}
                    </p>
                    <p className="text-xs text-white/70">
                      {formatTime(currentStatus.created_at)}
                    </p>
                  </div>

                  {viewer.own && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() =>
                          setMenuStatus(
                            menuStatus === currentStatus.id
                              ? null
                              : currentStatus.id,
                          )
                        }
                        className="rounded-full p-2 text-white hover:bg-white/10"
                        aria-label="Status options"
                      >
                        <MoreVertical size={21} />
                      </button>

                      {menuStatus === currentStatus.id && (
                        <div className="absolute right-0 top-11 z-40 w-44 overflow-hidden rounded-xl bg-white py-1 text-gray-900 shadow-xl dark:bg-gray-800 dark:text-white">
                          <button
                            type="button"
                            disabled={
                              deleting ||
                              currentStatus.id.startsWith("pending-")
                            }
                            onClick={() => void deleteStatus(currentStatus)}
                            className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-red-600 hover:bg-gray-100 disabled:opacity-50 dark:hover:bg-gray-700"
                          >
                            <Trash2 size={16} />
                            Delete status
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setViewer(null);
                      setMenuStatus(null);
                    }}
                    className="rounded-full p-2 text-white hover:bg-white/10"
                    aria-label="Close viewer"
                  >
                    <X size={22} />
                  </button>
                </div>
              </div>

              <div
                className="absolute inset-x-0 bottom-16 top-20 z-10 flex touch-pan-y"
                onPointerDown={handleViewerPointerDown}
                onPointerUp={handleViewerPointerUp}
                onPointerCancel={handleViewerPointerUp}
                onPointerLeave={handleViewerPointerLeave}
                onContextMenu={(event) => event.preventDefault()}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (wasLongPressRef.current) {
                      wasLongPressRef.current = false;
                      return;
                    }

                    moveViewer(-1);
                  }}
                  className="h-full w-1/2 touch-pan-y"
                  aria-label="Previous status"
                />

                <button
                  type="button"
                  onClick={() => {
                    if (wasLongPressRef.current) {
                      wasLongPressRef.current = false;
                      return;
                    }

                    moveViewer(1);
                  }}
                  className="h-full w-1/2 touch-pan-y"
                  aria-label="Next status"
                />
              </div>

              <div className="pointer-events-none relative z-0 flex flex-1 items-center justify-center overflow-hidden px-5 py-24">
                {currentStatus.type === "text" && (
                  <div className="max-h-full max-w-full overflow-y-auto px-6 text-center text-3xl font-bold leading-relaxed text-white">
                    {currentStatus.text}
                  </div>
                )}

                {(currentStatus.type === "image" ||
                  currentStatus.type === "audio") && (
                  <div className="flex w-full flex-col items-center justify-center">
                    {viewerMediaLoading && (
                      <Loader2
                        size={32}
                        className="animate-spin text-white"
                      />
                    )}

                    {viewerMediaError && (
                      <p className="rounded-xl bg-white/10 px-4 py-3 text-center text-sm text-white">
                        {viewerMediaError}
                      </p>
                    )}

                    {currentStatus.type === "image" && viewerMediaUrl && (
                      <img
                        src={viewerMediaUrl}
                        alt="Status"
                        onLoad={() => {
                          setViewerReady(true);
                          setViewerElapsed(0);
                        }}
                        onError={() => {
                          setViewerReady(false);
                          setViewerMediaError("Failed to display this image");
                        }}
                        className="max-h-full max-w-full object-contain"
                      />
                    )}

                    {currentStatus.type === "audio" && viewerMediaUrl && (
                      <div className="pointer-events-auto w-full max-w-sm rounded-2xl bg-gray-900 p-6 text-center text-white">
                        <div className="mx-auto mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-violet-600">
                          <Headphones size={38} />
                        </div>

                        <h3 className="mb-5 font-semibold">Audio status</h3>

                        <audio
                          controls
                          autoPlay
                          src={viewerMediaUrl}
                          onCanPlay={() => setViewerReady(true)}
                          className="w-full"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {viewerPaused && (
                <div className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/50 px-4 py-2 text-xs font-semibold text-white">
                  Paused
                </div>
              )}

              {currentStatus.id === pendingStatusIdRef.current && (
                <div className="absolute bottom-20 left-1/2 z-30 -translate-x-1/2 rounded-full bg-black/60 px-4 py-2 text-xs font-medium text-white">
                  {uploading
                    ? "Uploading your update..."
                    : posting
                      ? "Publishing..."
                      : "Preparing update..."}
                </div>
              )}

              <div className="absolute bottom-0 left-0 right-0 z-30 flex items-center justify-between bg-gradient-to-t from-black/80 to-transparent px-5 py-5 text-white">
                <span className="text-xs text-white/70">
                  {viewer.index + 1} of {viewer.statuses.length}
                </span>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => moveViewer(-1)}
                    disabled={viewer.index === 0}
                    className="rounded-full bg-white/10 p-2 hover:bg-white/20 disabled:opacity-30"
                    aria-label="Previous"
                  >
                    <ChevronLeft size={20} />
                  </button>

                  <button
                    type="button"
                    onClick={() => moveViewer(1)}
                    className="rounded-full bg-white/10 p-2 hover:bg-white/20"
                    aria-label="Next"
                  >
                    <ChevronRight size={20} />
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}