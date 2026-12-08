
import { useEffect, useState, type FormEvent } from "react";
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
  BellRing,
  Check,
  Clock3,
  Loader2,
  RefreshCw,
  Send,
} from "lucide-react";

const REFRESH_INTERVAL = 30_000;

type Props = {
  onMessage: (message: string) => void;
  refreshSignal?: number;
};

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

export default function StatusNotifications({
  onMessage,
  refreshSignal = 0,
}: Props) {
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

  useEffect(() => {
    if (refreshSignal > 0) {
      void notificationsQuery.refetch();
    }
  }, [refreshSignal]);

  const notices = [...(notificationsQuery.data ?? [])]
    .filter((notice) => !dismissedNoticeIds.has(notice.id))
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() -
        new Date(a.created_at).getTime(),
    );

  const unreadNotices = notices.filter((notice) => !notice.read).length;

  const handleNotificationRead = (notice: SystemNotification) => {
    if (notice.read || markingNoticeId) return;

    setMarkingNoticeId(notice.id);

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
                item.id === notice.id ? { ...item, read: true } : item,
              ),
          );

          void queryClient.invalidateQueries({
            queryKey: getGetMyNotificationsQueryKey(),
          });
        },
        onError: () => {
          setDismissedNoticeIds((current) => {
            const next = new Set(current);
            next.delete(notice.id);
            return next;
          });

          onMessage("Could not mark notification as read");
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

      setDismissedNoticeIds((current) => {
        const next = new Set(current);
        next.add(id);
        return next;
      });

      void queryClient.invalidateQueries({
        queryKey: getGetMyNotificationsQueryKey(),
      });

      onMessage("Response sent successfully");
      return true;
    } catch {
      onMessage("Could not send your response");
      return false;
    }
  };

  if (
    notices.length === 0 &&
    !notificationsQuery.isLoading &&
    !notificationsQuery.isError
  ) {
    return null;
  }

  return (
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
            className={notificationsQuery.isFetching ? "animate-spin" : ""}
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
  );
}
