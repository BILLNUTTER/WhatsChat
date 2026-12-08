
import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  Flag,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { getGetAdminAuditLogsQueryKey } from "@workspace/api-client-react";
import {
  EmptyState,
  InlineError,
  PageHeading,
  panelClass,
  secondaryButtonClass,
} from "./AdminDashboard";

type ReportStatus = "pending" | "reviewing" | "resolved" | "dismissed";

type AdminReportsProps = {
  onUpdated?: () => void;
};

type ReportProfile = {
  id: string;
  name: string | null;
  username: string | null;
  profile_picture?: string | null;
  account_status?: string;
  email?: string | null;
  phone?: string | null;
  bio?: string | null;
  created_at?: string | null;
  last_seen?: string | null;
};

type ReportListItem = {
  id: string;
  reporter: ReportProfile | null;
  reported_user: ReportProfile | null;
  reason: string;
  status: ReportStatus;
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

type ReportDetail = {
  report: {
    id: string;
    reporter_id: string;
    reported_user_id: string;
    reason: string;
    status: ReportStatus;
    admin_note: string | null;
    reviewed_by: string | null;
    reviewed_at: string | null;
    created_at: string;
    updated_at: string;
  };
  reporter: ReportProfile | null;
  reported_user: ReportProfile | null;
  conversations: Array<{
    id: string;
    is_group: boolean;
    group_name: string | null;
  }>;
  recent_messages: Array<{
    id: string;
    conversation_id: string;
    sender_id: string;
    sender_name: string;
    content: string | null;
    is_system: boolean;
    is_edited: boolean;
    media_type: string | null;
    media_name: string | null;
    created_at: string;
    expires_at: string | null;
  }>;
  recent_statuses: Array<{
    id: string;
    user_id: string;
    type: string;
    text: string | null;
    media_id: string | null;
    created_at: string;
    expires_at: string;
  }>;
};

type ReportListResponse = {
  items: ReportListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
};

const PAGE_SIZE = 20;

const statuses: Array<{
  value: ReportStatus | "all";
  label: string;
}> = [
  { value: "all", label: "All reports" },
  { value: "pending", label: "Pending" },
  { value: "reviewing", label: "Reviewing" },
  { value: "resolved", label: "Resolved" },
  { value: "dismissed", label: "Dismissed" },
];

const statusStyles: Record<ReportStatus, string> = {
  pending:
    "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300",
  reviewing:
    "bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300",
  resolved:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300",
  dismissed:
    "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300",
};

const inputClass =
  "w-full rounded-xl border border-[#dce7e5] bg-[#f8fbfa] px-3.5 py-3 text-sm text-[#183332] outline-none transition placeholder:text-[#a0b2af] focus:border-[#128c7e] focus:ring-2 focus:ring-[#128c7e]/15 dark:border-[#355052] dark:bg-[#122021] dark:text-[#e3efed] dark:placeholder:text-[#6f8984]";

function getAdminHeaders(): HeadersInit {
  const token = sessionStorage.getItem("admin_token");

  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function readResponse<T>(response: Response): Promise<T> {
  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      typeof result?.error === "string"
        ? result.error
        : "Something went wrong. Please try again.",
    );
  }

  return result as T;
}

function formatDate(value?: string | null): string {
  if (!value) return "Not available";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function getProfileName(profile: ReportProfile | null): string {
  if (!profile) return "Unavailable user";

  return (
    profile.name?.trim() ||
    (profile.username ? `@${profile.username}` : "") ||
    "Unknown user"
  );
}

function StatusBadge({ status }: { status: ReportStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold capitalize ${statusStyles[status]}`}
    >
      {status}
    </span>
  );
}

function ProfileSummary({
  title,
  profile,
}: {
  title: string;
  profile: ReportProfile | null;
}) {
  return (
    <section className="rounded-xl border border-[#e1e9e8] p-4 dark:border-[#294143]">
      <p className="text-[10px] font-bold uppercase tracking-wider text-[#91a5a2]">
        {title}
      </p>

      <div className="mt-3 flex min-w-0 items-center gap-3">
        {profile?.profile_picture ? (
          <img
            src={profile.profile_picture}
            alt=""
            className="h-11 w-11 shrink-0 rounded-xl object-cover"
          />
        ) : (
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#eaf5f2] text-[#128c7e] dark:bg-[#203d3a]">
            <UserRound className="h-5 w-5" />
          </div>
        )}

        <div className="min-w-0">
          <p className="break-words text-sm font-bold">
            {getProfileName(profile)}
          </p>
          <p className="mt-1 break-all text-xs text-[#91a5a2]">
            {profile?.username ? `@${profile.username}` : "No username"}
          </p>
        </div>
      </div>

      {profile && (
        <div className="mt-4 space-y-2 border-t border-[#edf1f0] pt-3 text-xs dark:border-[#294143]">
          <p className="break-all text-[#627b77] dark:text-[#b0c8c4]">
            ID: {profile.id}
          </p>

          {profile.email && (
            <p className="break-all text-[#829895]">
              Email: {profile.email}
            </p>
          )}

          {profile.phone && (
            <p className="text-[#829895]">Phone: {profile.phone}</p>
          )}

          {profile.account_status && (
            <p className="text-[#829895]">
              Account status: {profile.account_status}
            </p>
          )}

          {profile.created_at && (
            <p className="text-[#829895]">
              Joined: {formatDate(profile.created_at)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export default function AdminReports({
  onUpdated,
}: AdminReportsProps) {
  const queryClient = useQueryClient();

  const [status, setStatus] = useState<ReportStatus | "all">("all");
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ReportListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const [listError, setListError] = useState("");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReportDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  const [reviewStatus, setReviewStatus] =
    useState<ReportStatus>("pending");
  const [adminNote, setAdminNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");

  const loadReports = useCallback(
    async (showLoader = true) => {
      if (showLoader) setLoading(true);
      else setFetching(true);

      setListError("");

      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_SIZE),
        });

        if (status !== "all") {
          params.set("status", status);
        }

        const response = await fetch(
          `/api/admin/reports?${params.toString()}`,
          { headers: getAdminHeaders() },
        );

        const result = await readResponse<ReportListResponse>(response);
        setList(result);
      } catch (error) {
        setListError(
          error instanceof Error
            ? error.message
            : "Unable to load reports right now.",
        );
      } finally {
        setLoading(false);
        setFetching(false);
      }
    },
    [page, status],
  );

  const loadDetail = useCallback(async (reportId: string) => {
    setDetailLoading(true);
    setDetailError("");
    setDetail(null);
    setActionError("");

    try {
      const response = await fetch(
        `/api/admin/reports/${encodeURIComponent(reportId)}`,
        { headers: getAdminHeaders() },
      );

      const result = await readResponse<ReportDetail>(response);

      setDetail(result);
      setReviewStatus(result.report.status);
      setAdminNote(result.report.admin_note ?? "");
    } catch (error) {
      setDetailError(
        error instanceof Error
          ? error.message
          : "Unable to load this report right now.",
      );
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    }
  }, [selectedId, loadDetail]);

  const saveReview = async () => {
    if (!detail || saving) return;

    setSaving(true);
    setActionError("");

    try {
      const response = await fetch(
        `/api/admin/reports/${encodeURIComponent(detail.report.id)}`,
        {
          method: "PATCH",
          headers: getAdminHeaders(),
          body: JSON.stringify({
            status: reviewStatus,
            admin_note: adminNote,
          }),
        },
      );

      await readResponse(response);

      await Promise.all([
        loadDetail(detail.report.id),
        loadReports(false),
        queryClient.invalidateQueries({
          queryKey: getGetAdminAuditLogsQueryKey(),
        }),
      ]);

      onUpdated?.();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Unable to update this report right now.",
      );
    } finally {
      setSaving(false);
    }
  };

  const openReport = (reportId: string) => {
    setSelectedId(reportId);
  };

  const backToList = () => {
    setSelectedId(null);
    setDetail(null);
    setDetailError("");
    setActionError("");
  };

  if (selectedId) {
    return (
      <div className="space-y-6" data-testid="admin-report-detail">
        <button
          type="button"
          onClick={backToList}
          className={secondaryButtonClass}
        >
          <ArrowLeft className="h-4 w-4" />
          Back to reports
        </button>

        {detailLoading ? (
          <div
            className={`${panelClass} flex items-center justify-center gap-3 p-12`}
          >
            <Loader2 className="h-5 w-5 animate-spin text-[#128c7e]" />
            <span className="text-sm text-[#829895]">
              Loading report...
            </span>
          </div>
        ) : detailError ? (
          <InlineError
            message={detailError}
            onRetry={() => void loadDetail(selectedId)}
          />
        ) : detail ? (
          <>
            <PageHeading
              eyebrow="Community safety"
              title="Report details"
              description="Review the report, account information and available evidence."
              action={
                <button
                  type="button"
                  onClick={() => void loadDetail(selectedId)}
                  className={secondaryButtonClass}
                >
                  <RefreshCw className="h-4 w-4" />
                  Refresh
                </button>
              }
            />

            <section className={`${panelClass} space-y-5 p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#91a5a2]">
                    Report ID
                  </p>
                  <p className="mt-1 break-all text-xs font-semibold">
                    {detail.report.id}
                  </p>
                </div>

                <StatusBadge status={detail.report.status} />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <ProfileSummary
                  title="Reported by"
                  profile={detail.reporter}
                />
                <ProfileSummary
                  title="Reported user"
                  profile={detail.reported_user}
                />
              </div>

              <div className="rounded-xl border border-[#e1e9e8] bg-[#f8fbfa] p-4 dark:border-[#294143] dark:bg-[#122021]">
                <div className="flex items-center gap-2">
                  <Flag className="h-4 w-4 text-[#128c7e]" />
                  <h3 className="text-sm font-bold">Report reason</h3>
                </div>

                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#42635f] dark:text-[#c2d8d4]">
                  {detail.report.reason}
                </p>

                <p className="mt-3 text-[11px] text-[#91a5a2]">
                  Submitted {formatDate(detail.report.created_at)}
                </p>
              </div>

              {detail.report.reviewed_by && (
                <p className="text-xs text-[#829895]">
                  Last reviewed by {detail.report.reviewed_by}
                  {detail.report.reviewed_at
                    ? ` · ${formatDate(detail.report.reviewed_at)}`
                    : ""}
                </p>
              )}
            </section>

            <section className={`${panelClass} p-5`}>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#128c7e]" />
                <h3 className="font-bold">Review report</h3>
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-bold text-[#627b77] dark:text-[#b0c8c4]">
                    Report status
                  </span>
                  <select
                    value={reviewStatus}
                    onChange={(event) =>
                      setReviewStatus(event.target.value as ReportStatus)
                    }
                    className={inputClass}
                    disabled={saving}
                  >
                    {statuses
                      .filter((item) => item.value !== "all")
                      .map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                  </select>
                </label>

                <div>
                  <span className="mb-1.5 block text-xs font-bold text-[#627b77] dark:text-[#b0c8c4]">
                    Review note
                  </span>
                  <textarea
                    value={adminNote}
                    onChange={(event) => setAdminNote(event.target.value)}
                    maxLength={2000}
                    rows={3}
                    placeholder="Add an internal note about this report..."
                    className={inputClass}
                    disabled={saving}
                  />
                  <p className="mt-1 text-right text-[10px] text-[#91a5a2]">
                    {adminNote.length}/2000
                  </p>
                </div>
              </div>

              {actionError && (
                <p className="mt-3 text-xs text-red-600" role="alert">
                  {actionError}
                </p>
              )}

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => void saveReview()}
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#087f72] px-5 py-3 text-xs font-bold text-white transition hover:bg-[#066b60] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="h-4 w-4" />
                  )}
                  Save review
                </button>
              </div>
            </section>

            <section className={`${panelClass} p-5`}>
              <div className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-[#128c7e]" />
                <h3 className="font-bold">Shared conversations</h3>
              </div>

              <p className="mt-1 text-xs text-[#91a5a2]">
                Conversations shared by the reporter and reported user.
              </p>

              {detail.conversations.length === 0 ? (
                <p className="mt-5 text-sm text-[#91a5a2]">
                  No shared conversations were found.
                </p>
              ) : (
                <div className="mt-4 space-y-2">
                  {detail.conversations.map((conversation) => (
                    <div
                      key={conversation.id}
                      className="rounded-xl border border-[#e1e9e8] p-3 dark:border-[#294143]"
                    >
                      <p className="text-sm font-semibold">
                        {conversation.is_group
                          ? conversation.group_name || "Unnamed group"
                          : "Private conversation"}
                      </p>
                      <p className="mt-1 break-all text-[10px] text-[#91a5a2]">
                        {conversation.id}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className={`${panelClass} p-5`}>
              <div className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5 text-[#128c7e]" />
                <h3 className="font-bold">Recent messages</h3>
              </div>

              <p className="mt-1 text-xs text-[#91a5a2]">
                Available messages from shared conversations within the last 72 hours.
              </p>

              {detail.recent_messages.length === 0 ? (
                <p className="mt-5 text-sm text-[#91a5a2]">
                  No recent messages are available.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {detail.recent_messages.map((message) => (
                    <article
                      key={message.id}
                      className="rounded-xl border border-[#e1e9e8] p-4 dark:border-[#294143]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold">
                          {message.sender_name}
                          {message.is_system ? " · System" : ""}
                          {message.is_edited ? " · Edited" : ""}
                        </p>
                        <time className="text-[10px] text-[#91a5a2]">
                          {formatDate(message.created_at)}
                        </time>
                      </div>

                      {message.content && (
                        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#42635f] dark:text-[#c2d8d4]">
                          {message.content}
                        </p>
                      )}

                      {message.media_type && (
                        <div className="mt-3 rounded-lg bg-[#f3f7f6] p-3 text-xs text-[#627b77] dark:bg-[#203334] dark:text-[#b0c8c4]">
                          Attachment: {message.media_name || message.media_type}
                          {" "}({message.media_type})
                        </div>
                      )}

                      {!message.content && !message.media_type && (
                        <p className="mt-3 text-xs italic text-[#91a5a2]">
                          No message text available.
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className={`${panelClass} p-5`}>
              <div className="flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-[#128c7e]" />
                <h3 className="font-bold">Active statuses</h3>
              </div>

              <p className="mt-1 text-xs text-[#91a5a2]">
                Currently active statuses belonging to the reported user.
              </p>

              {detail.recent_statuses.length === 0 ? (
                <p className="mt-5 text-sm text-[#91a5a2]">
                  No active statuses are available.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {detail.recent_statuses.map((item) => (
                    <article
                      key={item.id}
                      className="rounded-xl border border-[#e1e9e8] p-4 dark:border-[#294143]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold capitalize">
                          {item.type} status
                        </p>
                        <span className="text-[10px] text-[#91a5a2]">
                          Expires {formatDate(item.expires_at)}
                        </span>
                      </div>

                      {item.text && (
                        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#42635f] dark:text-[#c2d8d4]">
                          {item.text}
                        </p>
                      )}

                      {item.media_id && (
                        <p className="mt-2 break-all text-xs text-[#829895]">
                          Media ID: {item.media_id}
                        </p>
                      )}

                      <p className="mt-2 text-[10px] text-[#91a5a2]">
                        Posted {formatDate(item.created_at)}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="admin-reports-section">
      <PageHeading
        eyebrow="Community safety"
        title="User Reports"
        description="Review reports submitted by users and examine the available evidence."
        action={
          <button
            type="button"
            onClick={() => void loadReports(false)}
            disabled={fetching}
            className={secondaryButtonClass}
          >
            <RefreshCw
              className={`h-4 w-4 ${fetching ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        }
      />

      <section className={`${panelClass} p-4`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-bold">Report queue</h3>
            <p className="mt-1 text-xs text-[#91a5a2]">
              {list
                ? `${list.pagination.total} matching reports`
                : "Reports submitted to the platform"}
            </p>
          </div>

          <label className="block w-full sm:max-w-[220px]">
            <span className="sr-only">Filter reports by status</span>
            <select
              value={status}
              onChange={(event) => {
                setPage(1);
                setStatus(event.target.value as ReportStatus | "all");
              }}
              className={inputClass}
            >
              {statuses.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className={panelClass}>
        {loading ? (
          <div className="flex items-center justify-center gap-3 p-12">
            <Loader2 className="h-5 w-5 animate-spin text-[#128c7e]" />
            <span className="text-sm text-[#829895]">
              Loading reports...
            </span>
          </div>
        ) : listError ? (
          <InlineError
            message={listError}
            onRetry={() => void loadReports()}
          />
        ) : !list || list.items.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No reports found"
            description="Reports matching this filter will appear here."
          />
        ) : (
          <>
            <div className="divide-y divide-[#edf1f0] dark:divide-[#294143]">
              {list.items.map((report) => (
                <button
                  key={report.id}
                  type="button"
                  onClick={() => openReport(report.id)}
                  className="block w-full px-5 py-5 text-left transition hover:bg-[#f8fbfa] dark:hover:bg-[#1c2d2e]"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold">
                          {getProfileName(report.reported_user)}
                        </p>
                        <StatusBadge status={report.status} />
                      </div>

                      <p className="mt-1 text-xs text-[#829895]">
                        Reported by {getProfileName(report.reporter)}
                      </p>

                      <p className="mt-3 line-clamp-2 whitespace-pre-wrap break-words text-sm leading-6 text-[#627b77] dark:text-[#b0c8c4]">
                        {report.reason}
                      </p>

                      {report.admin_note && (
                        <p className="mt-2 line-clamp-1 text-xs text-[#91a5a2]">
                          Review note: {report.admin_note}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2 text-[11px] text-[#91a5a2]">
                      <Clock3 className="h-3.5 w-3.5" />
                      {formatDate(report.created_at)}
                    </div>
                  </div>
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-3 border-t border-[#edf1f0] px-5 py-4 dark:border-[#294143] sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[#91a5a2]">
                Page {list.pagination.page} of{" "}
                {Math.max(list.pagination.total_pages, 1)}
                {" · "}
                {list.pagination.total} reports
              </p>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page <= 1 || fetching}
                  className={secondaryButtonClass}
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </button>

                <button
                  type="button"
                  onClick={() => setPage((current) => current + 1)}
                  disabled={
                    fetching ||
                    page >= list.pagination.total_pages
                  }
                  className={secondaryButtonClass}
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
