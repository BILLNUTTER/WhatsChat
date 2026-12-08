
import { useState } from "react";
import type { ReactNode, FormEvent } from "react";
import type {
  AdminAuditLog,
  AdminUser,
} from "@workspace/api-client-react";
import type { LucideIcon } from "lucide-react";
import {
  AlertTriangle,
  ArrowUpRight,
  Ban,
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  Flag,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  UserCheck,
  UserRound,
  X,
} from "lucide-react";

export type AccountStatus = "active" | "suspended" | "banned";

export type AdminUserDetails = {
  id?: string;
  email: string;
  phone?: string | null;
  bio?: string | null;
  updated_at?: string | null;
  account_status?: AccountStatus | null;
  suspended_until?: string | null;
  suspension_reason?: string | null;
};

export type AdminSection =
  | "overview"
  | "users"
  | "moderation"
  | "reports"
  | "notifications"
  | "messages"
  | "administrators"
  | "audit"
  | "settings";

const panelClass =
  "overflow-hidden rounded-2xl border border-[#e1e9e8] bg-white dark:border-[#294143] dark:bg-[#172526]";

const inputClass =
  "w-full rounded-xl border border-[#dce7e5] bg-[#f8fbfa] px-3.5 py-3 text-sm text-[#183332] outline-none transition placeholder:text-[#a0b2af] focus:border-[#128c7e] focus:ring-2 focus:ring-[#128c7e]/15 dark:border-[#355052] dark:bg-[#122021] dark:text-[#e3efed] dark:placeholder:text-[#6f8984]";

const secondaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[#dce7e5] bg-white px-3.5 py-2.5 text-xs font-bold text-[#55716c] transition hover:bg-[#f4f8f7] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#355052] dark:bg-[#172526] dark:text-[#c2d8d4] dark:hover:bg-[#203334]";

const primaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-[#128c7e] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#0d7469] disabled:cursor-not-allowed disabled:opacity-50";

const dangerButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/50";

export function AdminOverview({
  logs,
  loading,
  error,
  onRefresh,
  onNavigate,
}: {
  logs: AdminAuditLog[];
  loading: boolean;
  error: boolean;
  onRefresh: () => void;
  onNavigate: (section: AdminSection) => void;
}) {
  return (
    <div className="space-y-7" data-testid="admin-overview-section">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.17em] text-[#128c7e]">
            Workspace overview
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            Welcome to your dashboard
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#829895]">
            Manage your community, communicate with users and monitor
            administrative activity from one place.
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className={secondaryButtonClass}
        >
          <RefreshCw className="h-4 w-4" />
          Refresh activity
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <OverviewActionCard
          icon={Flag}
          label="User reports"
          description="Review reports, reported accounts and available evidence"
          action="Review reports"
          onClick={() => onNavigate("reports")}
        />

        <OverviewActionCard
          icon={BellRing}
          label="Notifications"
          description="Send announcements and view replies"
          action="Manage notices"
          onClick={() => onNavigate("notifications")}
        />

        <OverviewActionCard
          icon={MessageCircle}
          label="Admin messages"
          description="Send messages to user chats"
          action="Open messages"
          onClick={() => onNavigate("messages")}
        />

        <OverviewActionCard
          icon={ClipboardList}
          label="Audit logs"
          description="Review recorded admin actions"
          action="View activity"
          onClick={() => onNavigate("audit")}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.8fr)]">
        <section className={panelClass}>
          <div className="flex items-center justify-between border-b border-[#edf1f0] px-5 py-5 dark:border-[#294143]">
            <div>
              <h3 className="font-bold">Recent admin activity</h3>
              <p className="mt-1 text-xs text-[#91a5a2]">
                The latest recorded administrative actions
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate("audit")}
              className="text-xs font-semibold text-[#128c7e] hover:underline"
            >
              View all
            </button>
          </div>

          {loading ? (
            <div className="space-y-4 p-5">
              {[1, 2, 3].map((item) => (
                <div key={item} className="flex animate-pulse gap-3">
                  <div className="h-9 w-9 rounded-xl bg-[#e7efed] dark:bg-[#294143]" />
                  <div className="flex-1 space-y-2 py-1">
                    <div className="h-3 w-40 rounded bg-[#e7efed] dark:bg-[#294143]" />
                    <div className="h-2.5 w-28 rounded bg-[#e7efed] dark:bg-[#294143]" />
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <InlineError
              message="Recent activity could not be loaded."
              onRetry={onRefresh}
            />
          ) : logs.length === 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No activity yet"
              description="Administrative actions will appear here."
            />
          ) : (
            <div className="divide-y divide-[#edf1f0] dark:divide-[#294143]">
              {logs.map((log) => (
                <AuditLogRow key={log.id} log={log} compact />
              ))}
            </div>
          )}
        </section>

        <section className={`${panelClass} p-5`}>
          <div className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#eaf5f2] text-[#128c7e] dark:bg-[#203d3a]">
              <ShieldCheck className="h-4 w-4" />
            </div>

            <div>
              <h3 className="font-bold">Platform administration</h3>
              <p className="text-xs text-[#91a5a2]">
                Administrative tools
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-2">
            <QuickLink
              icon={Flag}
              label="User reports"
              description="Review reports and evidence"
              onClick={() => onNavigate("reports")}
            />

            <QuickLink
              icon={MessageCircle}
              label="Notification replies"
              description="Review responses from users"
              onClick={() => onNavigate("notifications")}
            />

            <QuickLink
              icon={ClipboardList}
              label="Audit history"
              description="Review administrator activity"
              onClick={() => onNavigate("audit")}
            />

            <QuickLink
              icon={ShieldAlert}
              label="Account moderation"
              description="Review and manage user accounts"
              onClick={() => onNavigate("moderation")}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

function OverviewActionCard({
  icon: Icon,
  label,
  description,
  action,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  description: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group rounded-2xl border border-[#e1e9e8] bg-white p-5 text-left transition hover:-translate-y-0.5 hover:border-[#b9d9d2] hover:shadow-lg hover:shadow-[#183332]/5 dark:border-[#294143] dark:bg-[#172526] dark:hover:border-[#47746c]"
    >
      <div className="flex items-center justify-between">
        <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#eaf5f2] text-[#128c7e] dark:bg-[#203d3a]">
          <Icon className="h-5 w-5" />
        </div>

        <ArrowUpRight className="h-4 w-4 text-[#a3b4b1] transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#128c7e]" />
      </div>

      <h3 className="mt-5 text-sm font-bold">{label}</h3>

      <p className="mt-1 min-h-10 text-xs leading-5 text-[#91a5a2]">
        {description}
      </p>

      <span className="mt-4 inline-block text-xs font-bold text-[#128c7e]">
        {action}
      </span>
    </button>
  );
}

function QuickLink({
  icon: Icon,
  label,
  description,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl p-3 text-left transition hover:bg-[#f3f8f6] dark:hover:bg-[#203334]"
    >
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#edf5f3] text-[#128c7e] dark:bg-[#203d3a]">
        <Icon className="h-4 w-4" />
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold">{label}</p>
        <p className="mt-0.5 text-[11px] text-[#91a5a2]">
          {description}
        </p>
      </div>

      <ChevronRight className="h-4 w-4 text-[#a3b4b1]" />
    </button>
  );
}

/**
 * Account moderation entry point.
 * User lookup and account changes are handled by AdminPage.
 */
export function AdminModeration({
  onNavigate,
  onSearch,
}: {
  onNavigate: () => void;
  onSearch: (value: string) => void;
}) {
  const [searchValue, setSearchValue] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const value = searchValue.trim();

    if (!value) return;

    onSearch(value);
  }

  return (
    <div className="space-y-6" data-testid="admin-moderation-section">
      <PageHeading
        eyebrow="Community safety"
        title="Account Moderation"
        description="Find an account to review its details and manage its access."
      />

      <section className={`${panelClass} p-5 sm:p-6`}>
        <div className="flex items-start gap-3">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#eaf5f2] text-[#128c7e] dark:bg-[#203d3a]">
            <Search className="h-5 w-5" />
          </div>

          <div>
            <h3 className="font-bold">Find a user account</h3>
            <p className="mt-1 text-xs leading-5 text-[#91a5a2]">
              Search by username, email address, or user ID to review an
              account and its current status.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="mt-5 flex flex-col gap-3 sm:flex-row"
        >
          <input
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
            placeholder="Enter username, email, or user ID"
            className={inputClass}
            maxLength={200}
            aria-label="Search for a user to moderate"
          />

          <button
            type="submit"
            disabled={!searchValue.trim()}
            className={primaryButtonClass}
          >
            <Search className="h-4 w-4" />
            Find account
          </button>
        </form>

        <button
          type="button"
          onClick={onNavigate}
          className="mt-4 text-xs font-bold text-[#128c7e] hover:underline"
        >
          Browse all users
        </button>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        <ModerationStatusCard
          icon={UserCheck}
          title="Active"
          description="Accounts with normal access to the platform."
          tone="green"
        />

        <ModerationStatusCard
          icon={ShieldAlert}
          title="Suspended"
          description="Accounts temporarily restricted from access."
          tone="amber"
        />

        <ModerationStatusCard
          icon={ShieldX}
          title="Banned"
          description="Accounts that have been blocked from access."
          tone="red"
        />
      </div>

      <section className={`${panelClass} p-5`}>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#128c7e]" />
          <div>
            <h3 className="text-sm font-bold">Moderation guidance</h3>
            <p className="mt-1 text-xs leading-5 text-[#91a5a2]">
              Review the user's account information before changing their
              status. Administrators should not be moderated through the
              regular user account controls.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function ModerationStatusCard({
  icon: Icon,
  title,
  description,
  tone,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  tone: "green" | "amber" | "red";
}) {
  const toneClasses = {
    green:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300",
    amber:
      "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300",
    red:
      "bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300",
  };

  return (
    <section className={`${panelClass} p-5`}>
      <div
        className={`grid h-10 w-10 place-items-center rounded-xl ${toneClasses[tone]}`}
      >
        <Icon className="h-5 w-5" />
      </div>

      <h3 className="mt-4 text-sm font-bold">{title}</h3>
      <p className="mt-1 text-xs leading-5 text-[#91a5a2]">{description}</p>
    </section>
  );
}

/**
 * User profile drawer.
 * Account status updates are delegated to AdminPage.
 */
export function UserProfileDrawer({
  user,
  details,
  loading,
  error,
  moderationLoading,
  onClose,
  onStatusChange,
}: {
  user: AdminUser | null;
  details: AdminUserDetails | null;
  loading: boolean;
  error: string | null;
  moderationLoading: boolean;
  onClose: () => void;
  onStatusChange: (status: AccountStatus) => void;
}) {
  if (!user) return null;

  const status = details?.account_status ?? user.status ?? "active";
  const isAdministrator = Boolean(user.is_admin);

  const displayName =
    user.name?.trim() ||
    user.username ||
    "User";

  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-user-profile-title"
        className="flex h-full w-full max-w-xl flex-col overflow-hidden border-l border-[#e1e9e8] bg-white shadow-2xl dark:border-[#294143] dark:bg-[#172526]"
      >
        <div className="flex items-center justify-between border-b border-[#edf1f0] px-5 py-4 dark:border-[#294143]">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.17em] text-[#128c7e]">
              User management
            </p>
            <h2
              id="admin-user-profile-title"
              className="mt-1 text-lg font-bold"
            >
              Account details
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close user profile"
            className="grid h-9 w-9 place-items-center rounded-xl text-[#829895] transition hover:bg-[#f1f6f4] hover:text-[#183332] dark:hover:bg-[#203334] dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          <section className="flex flex-col gap-4 rounded-2xl border border-[#e1e9e8] bg-[#f8fbfa] p-5 dark:border-[#294143] dark:bg-[#122021] sm:flex-row sm:items-center">
            {user.profile_picture ? (
              <img
                src={user.profile_picture}
                alt=""
                className="h-16 w-16 shrink-0 rounded-2xl object-cover"
              />
            ) : (
              <div className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-[#e3f1ed] text-lg font-bold text-[#128c7e] dark:bg-[#203d3a]">
                {initials || <UserRound className="h-7 w-7" />}
              </div>
            )}

            <div className="min-w-0 flex-1">
              <h3 className="break-words text-lg font-bold">{displayName}</h3>
              <p className="mt-1 break-all text-xs text-[#829895]">
                @{user.username}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <AccountStatusBadge status={status} />

                {isAdministrator && (
                  <span className="rounded-full bg-purple-50 px-2.5 py-1 text-[10px] font-bold text-purple-700 dark:bg-purple-950/30 dark:text-purple-300">
                    Administrator
                  </span>
                )}
              </div>
            </div>
          </section>

          {loading ? (
            <div className="space-y-3" aria-label="Loading account details">
              {[1, 2, 3, 4].map((item) => (
                <div
                  key={item}
                  className="h-16 animate-pulse rounded-xl bg-[#edf3f1] dark:bg-[#203334]"
                />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-300">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4" />
                Could not load account details
              </div>
              <p className="mt-1 text-xs">{error}</p>
            </div>
          ) : (
            <>
              <section>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#829895]">
                  Personal information
                </h3>

                <div className="divide-y divide-[#edf1f0] rounded-xl border border-[#e1e9e8] dark:divide-[#294143] dark:border-[#294143]">
                  <ProfileField
                    icon={Mail}
                    label="Email address"
                    value={details?.email || "Not provided"}
                  />

                  <ProfileField
                    icon={Phone}
                    label="Phone number"
                    value={details?.phone || "Not provided"}
                  />

                  <ProfileField
                    icon={UserRound}
                    label="Bio"
                    value={details?.bio || "No bio provided"}
                  />

                  <ProfileField
                    icon={CalendarDays}
                    label="Joined"
                    value={formatDate(user.created_at)}
                  />

                  <ProfileField
                    icon={Clock3}
                    label="Last seen"
                    value={
                      user.last_seen
                        ? formatDate(user.last_seen)
                        : "Not available"
                    }
                  />

                  {details?.updated_at && (
                    <ProfileField
                      icon={RefreshCw}
                      label="Profile updated"
                      value={formatDate(details.updated_at)}
                    />
                  )}
                </div>
              </section>

              <section>
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#829895]">
                  Account information
                </h3>

                <div className="space-y-3 rounded-xl border border-[#e1e9e8] p-4 dark:border-[#294143]">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#91a5a2]">
                      User ID
                    </p>
                    <p className="mt-1 break-all text-xs font-medium text-[#42635f] dark:text-[#c2d8d4]">
                      {details?.id || user.id}
                    </p>
                  </div>

                  {details?.suspended_until && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#91a5a2]">
                        Suspension expires
                      </p>
                      <p className="mt-1 text-xs text-[#42635f] dark:text-[#c2d8d4]">
                        {formatDate(details.suspended_until)}
                      </p>
                    </div>
                  )}

                  {details?.suspension_reason && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#91a5a2]">
                        Suspension reason
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-[#42635f] dark:text-[#c2d8d4]">
                        {details.suspension_reason}
                      </p>
                    </div>
                  )}
                </div>
              </section>
            </>
          )}

          <section>
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#829895]">
              Account moderation
            </h3>

            {isAdministrator ? (
              <div className="rounded-xl border border-purple-200 bg-purple-50 p-4 text-xs leading-5 text-purple-800 dark:border-purple-900/50 dark:bg-purple-950/20 dark:text-purple-300">
                Administrator accounts cannot be changed through regular
                user moderation.
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs leading-5 text-[#91a5a2]">
                  Change this user's account access status.
                </p>

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                  {status !== "active" && (
                    <button
                      type="button"
                      onClick={() => onStatusChange("active")}
                      disabled={moderationLoading}
                      className={primaryButtonClass}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Restore account
                    </button>
                  )}

                  {status !== "suspended" && (
                    <button
                      type="button"
                      onClick={() => onStatusChange("suspended")}
                      disabled={moderationLoading}
                      className={secondaryButtonClass}
                    >
                      <ShieldAlert className="h-4 w-4" />
                      Suspend account
                    </button>
                  )}

                  {status !== "banned" && (
                    <button
                      type="button"
                      onClick={() => onStatusChange("banned")}
                      disabled={moderationLoading}
                      className={dangerButtonClass}
                    >
                      <Ban className="h-4 w-4" />
                      Ban account
                    </button>
                  )}
                </div>

                {moderationLoading && (
                  <p className="text-xs text-[#91a5a2]">
                    Updating account status...
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}

function AccountStatusBadge({ status }: { status: string }) {
  const normalizedStatus = status.toLowerCase();

  const styles: Record<string, string> = {
    active:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300",
    suspended:
      "bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300",
    banned:
      "bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300",
  };

  const label =
    normalizedStatus.charAt(0).toUpperCase() +
    normalizedStatus.slice(1);

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold ${
        styles[normalizedStatus] ??
        "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300"
      }`}
    >
      {label}
    </span>
  );
}

function ProfileField({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#91a5a2]" />

      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-bold uppercase tracking-wider text-[#91a5a2]">
          {label}
        </p>
        <p className="mt-1 break-words text-xs leading-5 text-[#42635f] dark:text-[#c2d8d4]">
          {value}
        </p>
      </div>
    </div>
  );
}

export function AdminAudit({
  logs,
  pagination,
  loading,
  fetching,
  error,
  page,
  action,
  targetUser,
  onActionChange,
  onTargetChange,
  onPageChange,
  onRefresh,
  onClear,
}: {
  logs: AdminAuditLog[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
  loading: boolean;
  fetching: boolean;
  error: boolean;
  page: number;
  action: string;
  targetUser: string;
  onActionChange: (value: string) => void;
  onTargetChange: (value: string) => void;
  onPageChange: (value: number) => void;
  onRefresh: () => void;
  onClear: () => void;
}) {
  return (
    <div className="space-y-6" data-testid="admin-audit-logs-section">
      <PageHeading
        eyebrow="Accountability"
        title="Audit Logs"
        description="Review administrative actions and account activity."
        action={
          <button
            type="button"
            onClick={onRefresh}
            disabled={fetching}
            className={secondaryButtonClass}
            data-testid="button-refresh-audit-logs"
          >
            <RefreshCw
              className={`h-4 w-4 ${fetching ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        }
      />

      <section className={`${panelClass} p-5`}>
        <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto]">
          <FormField label="Action">
            <input
              value={action}
              onChange={(event) => onActionChange(event.target.value)}
              placeholder="Filter by action"
              maxLength={100}
              className={inputClass}
              data-testid="input-audit-action-filter"
            />
          </FormField>

          <FormField label="Target user ID">
            <input
              value={targetUser}
              onChange={(event) => onTargetChange(event.target.value)}
              placeholder="Enter user ID"
              maxLength={200}
              className={inputClass}
              data-testid="input-audit-user-filter"
            />
          </FormField>

          <div className="flex items-end">
            <button
              type="button"
              onClick={onClear}
              disabled={!action && !targetUser}
              className={secondaryButtonClass}
              data-testid="button-clear-audit-filters"
            >
              Clear filters
            </button>
          </div>
        </div>
      </section>

      <section className={panelClass}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf1f0] px-5 py-4 dark:border-[#294143]">
          <div>
            <h3 className="font-bold">Administrative activity</h3>
            <p className="mt-1 text-xs text-[#91a5a2]">
              {pagination
                ? `${pagination.total} total records`
                : "Latest administrative records"}
            </p>
          </div>

          <span className="flex items-center gap-2 text-xs text-[#91a5a2]">
            <Clock3 className="h-4 w-4" />
            Newest first
          </span>
        </div>

        {loading ? (
          <AuditSkeleton />
        ) : error ? (
          <InlineError
            message="Audit logs could not be loaded."
            onRetry={onRefresh}
          />
        ) : logs.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No audit records found"
            description="Administrative actions will appear here when recorded."
          />
        ) : (
          <>
            <div className="divide-y divide-[#edf1f0] dark:divide-[#294143]">
              {logs.map((log) => (
                <AuditLogRow key={log.id} log={log} />
              ))}
            </div>

            <div className="flex flex-col gap-3 border-t border-[#edf1f0] px-5 py-4 dark:border-[#294143] sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[#91a5a2]">
                {pagination
                  ? `Page ${pagination.page} of ${Math.max(
                      pagination.total_pages,
                      1,
                    )} · ${pagination.total} records`
                  : `Showing ${logs.length} records`}
              </p>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onPageChange(Math.max(1, page - 1))}
                  disabled={page <= 1 || fetching}
                  className={secondaryButtonClass}
                  data-testid="button-audit-previous-page"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </button>

                <button
                  type="button"
                  onClick={() => onPageChange(page + 1)}
                  disabled={
                    !pagination ||
                    page >= pagination.total_pages ||
                    fetching
                  }
                  className={secondaryButtonClass}
                  data-testid="button-audit-next-page"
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

function AuditLogRow({
  log,
  compact = false,
}: {
  log: AdminAuditLog;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const entries = Object.entries(log.details ?? {});

  return (
    <article
      className="px-5 py-4 transition-colors hover:bg-[#f8fbfa] dark:hover:bg-[#1c2d2e]"
      data-testid={`row-audit-log-${log.id}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eaf5f2] text-[#128c7e] dark:bg-[#203d3a]">
            <ShieldCheck className="h-4 w-4" />
          </div>

          <div className="min-w-0">
            <h4 className="break-words text-sm font-bold">
              {formatAuditAction(log.action)}
            </h4>

            <p className="mt-1 text-xs text-[#829895]">
              By{" "}
              <span className="font-semibold text-[#42635f] dark:text-[#c2d8d4]">
                {log.admin_username}
              </span>
            </p>

            {log.target_user_id && (
              <p className="mt-1 break-all text-[11px] text-[#91a5a2]">
                Target: {log.target_user_id}
              </p>
            )}
          </div>
        </div>

        <time
          dateTime={log.created_at}
          className="shrink-0 text-[11px] text-[#91a5a2]"
        >
          {formatDate(log.created_at)}
        </time>
      </div>

      {!compact && entries.length > 0 && (
        <div className="mt-3 pl-0 sm:pl-12">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className="text-xs font-bold text-[#128c7e] hover:underline"
            aria-expanded={expanded}
            data-testid={`button-audit-details-${log.id}`}
          >
            {expanded ? "Hide details" : "View details"}
          </button>

          {expanded && (
            <dl className="mt-3 divide-y divide-[#e5efed] overflow-hidden rounded-xl border border-[#dceae7] bg-[#f7fbfa] dark:divide-[#294143] dark:border-[#355052] dark:bg-[#122021]">
              {entries.map(([key, value]) => (
                <div
                  key={key}
                  className="grid gap-1 px-3 py-2.5 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-3"
                >
                  <dt className="text-xs font-bold text-[#78908d]">
                    {formatDetailKey(key)}
                  </dt>

                  <dd className="break-words text-xs text-[#42635f] dark:text-[#c2d8d4]">
                    {formatDetailValue(value)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </article>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#128c7e]">
          {eyebrow}
        </p>

        <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          {title}
        </h2>

        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#829895]">
          {description}
        </p>
      </div>

      {action}
    </div>
  );
}

export function FormField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="mb-1.5 block text-xs font-bold text-[#627b77] dark:text-[#b0c8c4]">
        {label}
      </label>

      {children}
    </div>
  );
}

export function FieldError({ message }: { message: string }) {
  return <p className="text-xs text-red-600">{message}</p>;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
}) {
  return (
    <div className="px-6 py-14 text-center">
      <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[#edf5f3] text-[#91aaa6] dark:bg-[#203334]">
        <Icon className="h-6 w-6" />
      </div>

      <h3 className="mt-4 text-sm font-bold">{title}</h3>

      <p className="mx-auto mt-2 max-w-sm text-xs leading-5 text-[#91a5a2]">
        {description}
      </p>
    </div>
  );
}

export function InlineError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="px-6 py-12 text-center">
      <AlertTriangle className="mx-auto h-8 w-8 text-amber-600" />

      <p className="mt-3 text-sm font-bold">{message}</p>

      <button
        type="button"
        onClick={onRetry}
        className="mt-4 rounded-lg bg-[#128c7e] px-4 py-2 text-xs font-bold text-white hover:bg-[#0d7469]"
      >
        Try again
      </button>
    </div>
  );
}

function AuditSkeleton() {
  return (
    <div
      className="animate-pulse divide-y divide-[#edf1f0] dark:divide-[#294143]"
      aria-label="Loading audit logs"
      data-testid="loading-audit-logs"
    >
      {[1, 2, 3, 4, 5].map((item) => (
        <div key={item} className="flex gap-3 px-5 py-5">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-[#e7efed] dark:bg-[#294143]" />

          <div className="flex-1 space-y-2">
            <div className="h-3 w-40 rounded bg-[#e7efed] dark:bg-[#294143]" />
            <div className="h-2.5 w-56 max-w-full rounded bg-[#e7efed] dark:bg-[#294143]" />
          </div>
        </div>
      ))}
    </div>
  );
}

function formatAuditAction(action: string): string {
  return action
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatDetailKey(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatDetailValue(value: unknown): string {
  if (value === null) return "None";
  if (value === undefined) return "—";

  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value);
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export { inputClass, panelClass, secondaryButtonClass };
