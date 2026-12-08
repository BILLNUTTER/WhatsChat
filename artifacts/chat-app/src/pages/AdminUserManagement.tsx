
import type { AdminUser } from "@workspace/api-client-react";
import { Avatar } from "@/components/Avatar";
import {
  AlertTriangle,
  ChevronRight,
  FileSearch,
  Search,
  Users,
  X,
} from "lucide-react";

const panelClass =
  "overflow-hidden rounded-2xl border border-[#e1e9e8] bg-white dark:border-[#294143] dark:bg-[#172526]";

const inputClass =
  "w-full rounded-xl border border-[#dce7e5] bg-[#f8fbfa] px-3.5 py-3 text-sm text-[#183332] outline-none transition placeholder:text-[#a0b2af] focus:border-[#128c7e] focus:ring-2 focus:ring-[#128c7e]/15 dark:border-[#355052] dark:bg-[#122021] dark:text-[#e3efed] dark:placeholder:text-[#6f8984]";

const secondaryButtonClass =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[#dce7e5] bg-white px-3.5 py-2.5 text-xs font-bold text-[#55716c] transition hover:bg-[#f4f8f7] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#355052] dark:bg-[#172526] dark:text-[#c2d8d4] dark:hover:bg-[#203334]";

export function AdminUserManagement({
  search,
  setSearch,
  searching,
  users,
  loading,
  fetching,
  error,
  onRetry,
  onSelect,
}: {
  search: string;
  setSearch: (value: string) => void;
  searching: boolean;
  users: AdminUser[];
  loading: boolean;
  fetching: boolean;
  error: boolean;
  onRetry: () => void;
  onSelect: (user: AdminUser) => void;
}) {
  const busy = loading || (fetching && users.length === 0);

  return (
    <div className="space-y-6" data-testid="admin-users-section">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#128c7e]">
            People and accounts
          </p>

          <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            User Management
          </h2>

          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#829895]">
            View registered members, search accounts and manage user profiles.
          </p>
        </div>

        <span className="text-xs font-semibold text-[#829895]">
          {users.length} {users.length === 1 ? "user" : "users"} displayed
        </span>
      </div>

      <section className={`${panelClass} p-5 sm:p-6`}>
        <label
          htmlFor="admin-user-search"
          className="mb-2 block text-sm font-bold"
        >
          Search users
        </label>

        <div className="relative">
          <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#91a5a2]" />

          <input
            id="admin-user-search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name, username, email or phone..."
            className={`${inputClass} h-14 pl-12 pr-12`}
            autoComplete="off"
            data-testid="input-user-search"
          />

          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-2 text-[#91a5a2] hover:bg-[#edf5f3]"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <p className="mt-2 text-xs text-[#91a5a2]">
          {searching
            ? "Showing accounts matching your search."
            : "Showing the latest available user accounts. Enter at least two characters to search."}
        </p>
      </section>

      {busy ? (
        <div
          className={`${panelClass} divide-y divide-[#edf1f0] p-2 dark:divide-[#294143]`}
          aria-label="Loading users"
          data-testid="loading-admin-users"
        >
          {[1, 2, 3, 4, 5].map((item) => (
            <div key={item} className="flex animate-pulse gap-3 p-4">
              <div className="h-11 w-11 rounded-full bg-[#e7efed] dark:bg-[#294143]" />

              <div className="flex-1 space-y-2 py-1">
                <div className="h-3 w-36 rounded bg-[#e7efed] dark:bg-[#294143]" />
                <div className="h-2.5 w-48 rounded bg-[#e7efed] dark:bg-[#294143]" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className={panelClass}>
          <InlineError
            message="Users could not be loaded."
            onRetry={onRetry}
          />
        </div>
      ) : users.length === 0 ? (
        <div className={panelClass}>
          <EmptyState
            icon={searching ? FileSearch : Users}
            title={searching ? "No matching users" : "No users available"}
            description={
              searching
                ? "Try another name, username, email or phone number."
                : "There are currently no user accounts to display."
            }
          />
        </div>
      ) : (
        <section className={panelClass}>
          <div className="flex items-center justify-between border-b border-[#edf1f0] px-5 py-4 dark:border-[#294143]">
            <div>
              <h3 className="font-bold">
                {searching ? "Search results" : "Registered users"}
              </h3>

              <p className="mt-1 text-xs text-[#91a5a2]">
                {users.length} {users.length === 1 ? "account" : "accounts"}
                {searching ? " matching your search" : " available"}
              </p>
            </div>

            {fetching && (
              <span className="text-xs text-[#128c7e]">
                Updating...
              </span>
            )}
          </div>

          <div className="divide-y divide-[#edf1f0] dark:divide-[#294143]">
            {users.map((user) => (
              <AdminUserRow
                key={user.id}
                user={user}
                onSelect={() => onSelect(user)}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function AdminUserRow({
  user,
  onSelect,
}: {
  user: AdminUser;
  onSelect: () => void;
}) {
  const online = user.last_seen
    ? Date.now() - new Date(user.last_seen).getTime() < 5 * 60_000
    : false;

  return (
    <div
      className="flex flex-wrap items-center gap-3 px-5 py-4 transition hover:bg-[#f8fbfa] dark:hover:bg-[#1c2d2e]"
      data-testid={`row-admin-user-${user.id}`}
    >
      <Avatar
        src={user.profile_picture}
        name={user.name}
        size="md"
        online={online}
      />

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-bold">{user.name}</p>

          {user.is_admin && (
            <span className="rounded-full bg-[#eaf5f2] px-2 py-0.5 text-[10px] font-bold uppercase text-[#087f72] dark:bg-[#203d3a]">
              Admin
            </span>
          )}

          {online && (
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
              Online
            </span>
          )}
        </div>

        <p className="mt-1 truncate text-xs text-[#829895]">
          @{user.username}
        </p>

        {user.status && (
          <p className="mt-1 truncate text-xs text-[#91a5a2]">
            {user.status}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={onSelect}
        className={secondaryButtonClass}
        data-testid={`button-select-user-${user.id}`}
      >
        View profile
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof Users;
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

function InlineError({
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
