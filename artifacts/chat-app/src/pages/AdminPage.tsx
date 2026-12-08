
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetAdminAuditLogsQueryKey,
  getGetAdminNotificationRepliesQueryKey,
  getGetAdminUsersQueryKey,
  useAdminLogin,
  useGetAdminAuditLogs,
  useGetAdminUsers,
  useSendAdminChat,
  useSendAdminNotification,
} from "@workspace/api-client-react";
import type {
  AdminAuditLog,
  AdminChatInput,
  AdminSession,
  AdminUser,
  AdminNotificationInput,
  GetAdminAuditLogsParams,
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { AdminUserManagement } from "./AdminUserManagement";
import AdminReports from "./AdminReports";
import {
  AdminOverview,
  AdminModeration,
  AdminAudit,
  UserProfileDrawer,
  type AdminSection,
  type AccountStatus,
  type AdminUserDetails,
} from "./AdminDashboard";
import {
  AdminNotifications,
  AdminMessages,
} from "./AdminCommunication";
import {
  BellRing,
  ChevronDown,
  ClipboardList,
  Command,
  Flag,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  MessageCircle,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  UserRound,
  Users,
  X,
} from "lucide-react";

type LoginValues = {
  username: string;
  password: string;
};

type NoticeValues = {
  audience: "all" | "user";
  type: "update" | "warning";
  title: string;
  content: string;
  allow_replies: boolean;
};

type ChatValues = {
  audience: "all" | "user";
  title: string;
  content: string;
};

type RecipientReturnSection = "notifications" | "messages";

export type { AdminSection } from "./AdminDashboard";

const SESSION_KEY = "whatschat_admin_session";
const TOKEN_KEY = "admin_token";
const AUDIT_PAGE_SIZE = 20;
const OVERVIEW_ACTIVITY_SIZE = 5;
const DEFAULT_USER_LIMIT = 10;

const navigation: {
  id: AdminSection;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
}[] = [
  {
    id: "overview",
    label: "Overview",
    description: "Dashboard summary",
    icon: LayoutDashboard,
  },
  {
    id: "users",
    label: "User Management",
    description: "Find and manage accounts",
    icon: Users,
  },
  {
    id: "reports",
    label: "User Reports",
    description: "Review reports and evidence",
    icon: Flag,
  },
  {
    id: "moderation",
    label: "Account Moderation",
    description: "Review and manage accounts",
    icon: ShieldAlert,
  },
  {
    id: "notifications",
    label: "Notifications",
    description: "Announcements and replies",
    icon: BellRing,
  },
  {
    id: "messages",
    label: "Admin Messages",
    description: "Messages sent to users",
    icon: MessageCircle,
  },
  {
    id: "administrators",
    label: "Administrators & Roles",
    description: "Admin access management",
    icon: UserCog,
  },
  {
    id: "audit",
    label: "Audit Logs",
    description: "Administrative activity",
    icon: ClipboardList,
  },
  {
    id: "settings",
    label: "Platform Settings",
    description: "Application configuration",
    icon: Settings,
  },
];

function readSession(): AdminSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;

    const value = JSON.parse(raw) as AdminSession;

    if (
      !value.token ||
      !value.expires_at ||
      new Date(value.expires_at).getTime() <= Date.now()
    ) {
      sessionStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(TOKEN_KEY);
      return null;
    }

    return value;
  } catch {
    return null;
  }
}

function getAdminHeaders(): HeadersInit {
  const token = sessionStorage.getItem(TOKEN_KEY);

  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message
    ? error.message
    : fallback;
}

export default function AdminPage() {
  const [session, setSession] = useState<AdminSession | null>(() =>
    readSession(),
  );

  const [activeSection, setActiveSection] =
    useState<AdminSection>("overview");

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [userDetails, setUserDetails] =
    useState<AdminUserDetails | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [moderationLoading, setModerationLoading] = useState(false);

  const [recipientReturnSection, setRecipientReturnSection] =
    useState<RecipientReturnSection | null>(null);

  const [auditPage, setAuditPage] = useState(1);
  const [auditAction, setAuditAction] = useState("");
  const [auditTargetUser, setAuditTargetUser] = useState("");

  const loginForm = useForm<LoginValues>({
    defaultValues: {
      username:
        new URLSearchParams(window.location.search).get("admin") ?? "",
      password: "",
    },
  });

  const noticeForm = useForm<NoticeValues>({
    defaultValues: {
      audience: "all",
      type: "update",
      title: "",
      content: "",
      allow_replies: false,
    },
  });

  const chatForm = useForm<ChatValues>({
    defaultValues: {
      audience: "all",
      title: "",
      content: "",
    },
  });

  const login = useAdminLogin();
  const sendNotice = useSendAdminNotification();
  const sendChat = useSendAdminChat();

  const queryClient = useQueryClient();
  const { toast } = useToast();

  const searching = search.trim().length >= 2;
  const userParams = searching ? { q: search.trim() } : undefined;

  const usersQuery = useGetAdminUsers(userParams, {
    query: {
      enabled: Boolean(session) && activeSection === "users",
      queryKey: getGetAdminUsersQueryKey(userParams),
      staleTime: 15_000,
    },
  });

  const allLoadedUsers = usersQuery.data ?? [];

  const displayedUsers = searching
    ? allLoadedUsers
    : allLoadedUsers.slice(0, DEFAULT_USER_LIMIT);

  const auditParams: GetAdminAuditLogsParams = {
    page: activeSection === "overview" ? 1 : auditPage,
    limit:
      activeSection === "overview"
        ? OVERVIEW_ACTIVITY_SIZE
        : AUDIT_PAGE_SIZE,
    ...(auditAction.trim() && activeSection === "audit"
      ? { action: auditAction.trim() }
      : {}),
    ...(auditTargetUser.trim() && activeSection === "audit"
      ? { target_user_id: auditTargetUser.trim() }
      : {}),
  };

  const auditQuery = useGetAdminAuditLogs(auditParams, {
    query: {
      enabled:
        Boolean(session) &&
        (activeSection === "overview" || activeSection === "audit"),
      queryKey: getGetAdminAuditLogsQueryKey(auditParams),
      staleTime: 15_000,
    },
  });

  const auditLogs: AdminAuditLog[] = auditQuery.data?.items ?? [];
  const auditPagination = auditQuery.data?.pagination;

  const onLogin = loginForm.handleSubmit((values) => {
    login.mutate(
      { data: values },
      {
        onSuccess: (result) => {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(result));
          sessionStorage.setItem(TOKEN_KEY, result.token);
          setSession(result);
          setActiveSection("overview");
        },
        onError: (error) =>
          toast({
            title: "Could not sign in",
            description: getErrorMessage(
              error,
              "Check your details and try again.",
            ),
            variant: "destructive",
          }),
      },
    );
  });

  const openSection = (section: AdminSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
    setRecipientReturnSection(null);

    if (section !== "users" && section !== "moderation") {
      setSelectedUser(null);
      setUserDetails(null);
      setProfileError("");
    }
  };

  const navigateToRecipientUsers = (
    returnSection: RecipientReturnSection,
  ) => {
    setRecipientReturnSection(returnSection);
    setActiveSection("users");
    setMobileMenuOpen(false);
    setSelectedUser(null);
    setUserDetails(null);
    setProfileError("");
  };

  const selectUserAsRecipient = () => {
    if (!selectedUser || !recipientReturnSection) return;

    const destination = recipientReturnSection;

    setActiveSection(destination);
    setMobileMenuOpen(false);
    setUserDetails(null);
    setProfileError("");
    setRecipientReturnSection(null);
  };

  const openUserProfile = async (user: AdminUser) => {
    setSelectedUser(user);
    setUserDetails(null);
    setProfileError("");
    setProfileLoading(true);

    try {
      const response = await fetch(
        `/api/admin/users/${encodeURIComponent(user.id)}`,
        { headers: getAdminHeaders() },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result?.error || "Could not load this account.");
      }

      setUserDetails(result as AdminUserDetails);
    } catch (error) {
      setProfileError(
        getErrorMessage(error, "Could not load this account."),
      );
    } finally {
      setProfileLoading(false);
    }
  };

  const closeUserProfile = () => {
    setSelectedUser(null);
    setUserDetails(null);
    setProfileError("");
  };

  const updateAccountStatus = async (status: AccountStatus) => {
    if (!userDetails || !selectedUser) return;

    // The details response may omit its ID, so fall back to the selected user's ID.
    const accountId = userDetails.id ?? selectedUser.id;

    if (!accountId) {
      toast({
        title: "Action unsuccessful",
        description: "Could not identify this account. Please try again.",
        variant: "destructive",
      });
      return;
    }

    const labels: Record<AccountStatus, string> = {
      active: "restore this account",
      suspended: "suspend this account",
      banned: "ban this account",
    };

    if (!window.confirm(`Are you sure you want to ${labels[status]}?`)) {
      return;
    }

    setModerationLoading(true);

    try {
      const response = await fetch(
        `/api/admin/users/${encodeURIComponent(accountId)}/status`,
        {
          method: "PATCH",
          headers: getAdminHeaders(),
          body: JSON.stringify({
            status,
            reason:
              status === "suspended"
                ? "Suspended by an administrator."
                : undefined,
          }),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result?.error || "Could not update this account.");
      }

      setUserDetails((current) =>
        current
          ? {
              ...current,
              account_status: result.account_status,
              suspended_until: result.suspended_until,
              suspension_reason: result.suspension_reason,
            }
          : current,
      );

      queryClient.invalidateQueries({
        queryKey: getGetAdminUsersQueryKey(),
      });

      queryClient.invalidateQueries({
        queryKey: getGetAdminAuditLogsQueryKey(),
      });

      toast({
        title: "Account updated",
        description: `The account is now ${status}.`,
      });
    } catch (error) {
      toast({
        title: "Action unsuccessful",
        description: getErrorMessage(
          error,
          "Could not update this account.",
        ),
        variant: "destructive",
      });
    } finally {
      setModerationLoading(false);
    }
  };

  const onSendNotice = noticeForm.handleSubmit((values) => {
    if (values.audience === "user" && !selectedUser) {
      toast({
        title: "Choose a recipient",
        description: "Search for and select a person first.",
        variant: "destructive",
      });
      return;
    }

    const payload: AdminNotificationInput = {
      audience: values.audience,
      ...(values.audience === "user" && selectedUser
        ? { recipient_id: selectedUser.id }
        : {}),
      type: values.type,
      title: values.title.trim(),
      content: values.content.trim(),
      allow_replies: values.allow_replies,
    };

    sendNotice.mutate(
      { data: payload },
      {
        onSuccess: (result) => {
          toast({
            title: "Notice sent",
            description: `Delivered to ${result.sent} ${
              result.sent === 1 ? "user" : "users"
            }.`,
          });

          noticeForm.reset({
            audience: "all",
            type: "update",
            title: "",
            content: "",
            allow_replies: false,
          });

          queryClient.invalidateQueries({
            queryKey: getGetAdminAuditLogsQueryKey(),
          });
        },
        onError: (error) =>
          toast({
            title: "Notice not sent",
            description: getErrorMessage(error, "Please try again."),
            variant: "destructive",
          }),
      },
    );
  });

  const onSendChat = chatForm.handleSubmit((values) => {
    if (values.audience === "user" && !selectedUser) {
      toast({
        title: "Choose a recipient",
        description: "Search for and select a person first.",
        variant: "destructive",
      });
      return;
    }

    const payload: AdminChatInput = {
      audience: values.audience,
      ...(values.audience === "user" && selectedUser
        ? { recipient_id: selectedUser.id }
        : {}),
      title: values.title.trim(),
      content: values.content.trim(),
    };

    sendChat.mutate(
      { data: payload },
      {
        onSuccess: (result) => {
          toast({
            title: "ChatWeaver message sent",
            description: `Delivered to ${result.sent} ${
              result.sent === 1 ? "user" : "users"
            }.`,
          });

          chatForm.reset({
            audience: "all",
            title: "",
            content: "",
          });

          queryClient.invalidateQueries({
            queryKey: getGetAdminAuditLogsQueryKey(),
          });
        },
        onError: (error) =>
          toast({
            title: "Message not sent",
            description: getErrorMessage(error, "Please try again."),
            variant: "destructive",
          }),
      },
    );
  });

  const signOut = () => {
    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(TOKEN_KEY);

    setSession(null);
    setSelectedUser(null);
    setUserDetails(null);
    setRecipientReturnSection(null);
    setSearch("");
    setActiveSection("overview");

    queryClient.removeQueries({
      queryKey: getGetAdminUsersQueryKey(),
    });

    queryClient.removeQueries({
      queryKey: getGetAdminNotificationRepliesQueryKey(),
    });

    queryClient.removeQueries({
      queryKey: getGetAdminAuditLogsQueryKey(),
    });
  };

  const changeAuditAction = (value: string) => {
    setAuditAction(value);
    setAuditPage(1);
  };

  const changeAuditTarget = (value: string) => {
    setAuditTargetUser(value);
    setAuditPage(1);
  };

  if (!session) {
    return (
      <main
        className="flex min-h-[100dvh] items-center justify-center overflow-y-auto bg-[#edf3f2] px-4 py-10 dark:bg-[#101b1c]"
        data-testid="admin-login-page"
      >
        <section className="w-full max-w-[420px] overflow-hidden rounded-3xl border border-[#dce7e5] bg-white shadow-2xl shadow-[#183332]/10 dark:border-[#294143] dark:bg-[#172526]">
          <div className="bg-[#075e54] px-8 py-8 text-white">
            <div className="flex items-center gap-3">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/10">
                <ShieldCheck className="h-6 w-6" />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/60">
                  ChatWeaver
                </p>
                <h1 className="text-xl font-semibold">Administration</h1>
              </div>
            </div>

            <p className="mt-6 max-w-xs text-sm leading-6 text-white/75">
              Sign in to manage your platform, accounts and announcements.
            </p>
          </div>

          <form
            onSubmit={onLogin}
            className="space-y-5 p-8"
            data-testid="form-admin-login"
          >
            <div>
              <label htmlFor="admin-username" className={labelClass}>
                Admin username
              </label>

              <input
                id="admin-username"
                autoComplete="username"
                {...loginForm.register("username", {
                  required: "Enter your username",
                })}
                className={inputClass}
                data-testid="input-admin-username"
              />

              {loginForm.formState.errors.username && (
                <p className="mt-1 text-xs text-red-600">
                  {loginForm.formState.errors.username.message}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="admin-password" className={labelClass}>
                Password
              </label>

              <input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                {...loginForm.register("password", {
                  required: "Enter your password",
                })}
                className={inputClass}
                data-testid="input-admin-password"
              />

              {loginForm.formState.errors.password && (
                <p className="mt-1 text-xs text-red-600">
                  {loginForm.formState.errors.password.message}
                </p>
              )}
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-[#edf5f3] p-3 text-xs leading-5 text-[#52706d] dark:bg-[#203334] dark:text-[#b0c8c4]">
              <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-[#128c7e]" />
              Your admin session is protected and stays on this device.
            </div>

            <button
              type="submit"
              disabled={login.isPending}
              className={primaryButtonClass}
              data-testid="button-admin-login"
            >
              {login.isPending ? "Signing in…" : "Sign in to dashboard"}
            </button>

            {login.isError && (
              <p
                className="text-sm text-red-600"
                role="alert"
                data-testid="status-admin-login-error"
              >
                {getErrorMessage(
                  login.error,
                  "Sign in failed. Check your details and try again.",
                )}
              </p>
            )}
          </form>
        </section>
      </main>
    );
  }

  const activeNavigation = navigation.find(
    (item) => item.id === activeSection,
  );

  return (
    <main
      className="flex h-[100dvh] overflow-hidden bg-[#f3f6f6] text-[#183332] dark:bg-[#101b1c] dark:text-[#e3efed]"
      data-testid="admin-dashboard"
    >
      <aside className="hidden w-[260px] shrink-0 flex-col border-r border-[#e1e9e8] bg-white dark:border-[#294143] dark:bg-[#172526] lg:flex">
        <div className="flex h-[76px] items-center gap-3 border-b border-[#edf1f0] px-6 dark:border-[#294143]">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#087f72] text-white">
            <Command className="h-5 w-5" />
          </div>

          <div>
            <p className="text-sm font-bold tracking-tight">ChatWeaver</p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#91a5a2]">
              Administration
            </p>
          </div>
        </div>

        <div className="px-4 pb-2 pt-6">
          <p className="px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-[#9aadaa]">
            Workspace
          </p>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-5">
          {navigation.map((item) => {
            const Icon = item.icon;
            const selected = activeSection === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => openSection(item.id)}
                className={`group flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition ${
                  selected
                    ? "bg-[#eaf5f2] text-[#087f72] dark:bg-[#203d3a] dark:text-[#70c7b9]"
                    : "text-[#667e7a] hover:bg-[#f4f8f7] hover:text-[#183332] dark:text-[#a8bfbb] dark:hover:bg-[#203334] dark:hover:text-white"
                }`}
                data-testid={`nav-admin-${item.id}`}
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />

                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold">
                    {item.label}
                  </span>

                  <span
                    className={`mt-0.5 block text-[10px] ${
                      selected
                        ? "text-[#57968d] dark:text-[#91cfc4]"
                        : "text-[#9aadaa] dark:text-[#809895]"
                    }`}
                  >
                    {item.description}
                  </span>
                </span>

                {selected && (
                  <span className="h-2 w-2 rounded-full bg-[#128c7e]" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#edf1f0] p-4 dark:border-[#294143]">
          <div className="flex items-center gap-3 rounded-xl bg-[#f5f8f7] p-3 dark:bg-[#203334]">
            <div className="grid h-9 w-9 place-items-center rounded-full bg-[#dceeea] text-[#087f72] dark:bg-[#294744]">
              <ShieldCheck className="h-4 w-4" />
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold">
                {session.username}
              </p>
              <p className="text-[10px] text-[#91a5a2]">Administrator</p>
            </div>

            <button
              type="button"
              onClick={signOut}
              title="Sign out"
              className="rounded-lg p-2 text-[#78908d] hover:bg-white hover:text-red-600 dark:hover:bg-[#172526]"
              data-testid="button-admin-signout"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />

          <aside className="relative flex h-full w-[290px] max-w-[85vw] flex-col bg-white shadow-2xl dark:bg-[#172526]">
            <div className="flex h-[72px] items-center justify-between border-b border-[#edf1f0] px-5 dark:border-[#294143]">
              <div className="flex items-center gap-3">
                <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#087f72] text-white">
                  <Command className="h-5 w-5" />
                </div>

                <div>
                  <p className="text-sm font-bold">ChatWeaver</p>
                  <p className="text-[10px] uppercase tracking-widest text-[#91a5a2]">
                    Admin workspace
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-2 text-[#78908d] hover:bg-[#f1f6f5] dark:hover:bg-[#203334]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 space-y-1 overflow-y-auto p-3">
              {navigation.map((item) => {
                const Icon = item.icon;
                const selected = activeSection === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openSection(item.id)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left ${
                      selected
                        ? "bg-[#eaf5f2] text-[#087f72] dark:bg-[#203d3a]"
                        : "text-[#667e7a] hover:bg-[#f4f8f7] dark:text-[#a8bfbb] dark:hover:bg-[#203334]"
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" />

                    <span className="text-sm font-semibold">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>

            <div className="border-t border-[#edf1f0] p-4 dark:border-[#294143]">
              <button
                type="button"
                onClick={signOut}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-20 flex h-[76px] shrink-0 items-center justify-between border-b border-[#e1e9e8] bg-white/95 px-4 backdrop-blur sm:px-7 dark:border-[#294143] dark:bg-[#172526]/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-[#607976] hover:bg-[#f1f6f5] lg:hidden dark:hover:bg-[#203334]"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="min-w-0">
              <p className="hidden text-[10px] font-bold uppercase tracking-[0.17em] text-[#9aadaa] sm:block">
                ChatWeaver / Administration
              </p>

              <h1 className="truncate text-lg font-bold tracking-tight sm:mt-0.5">
                {activeNavigation?.label ?? "Admin workspace"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4">
            <span className="hidden text-xs text-[#829895] sm:inline">
              Signed in as
            </span>

            <div className="flex items-center gap-2 rounded-full border border-[#e4ecea] bg-[#f8fbfa] py-1 pl-1 pr-3 dark:border-[#355052] dark:bg-[#203334]">
              <div className="grid h-7 w-7 place-items-center rounded-full bg-[#dceeea] text-[#087f72] dark:bg-[#294744]">
                <UserRound className="h-4 w-4" />
              </div>

              <span className="max-w-[110px] truncate text-xs font-semibold">
                {session.username}
              </span>

              <ChevronDown className="hidden h-3 w-3 text-[#91a5a2] sm:block" />
            </div>

            <button
              type="button"
              onClick={signOut}
              title="Sign out"
              className="rounded-lg p-2 text-[#78908d] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/20"
              data-testid="button-admin-signout-mobile"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto max-w-[1500px] px-4 py-6 sm:px-7 sm:py-8">
            {activeSection === "overview" && (
              <AdminOverview
                logs={auditLogs}
                loading={auditQuery.isLoading}
                error={auditQuery.isError}
                onRefresh={() => auditQuery.refetch()}
                onNavigate={openSection}
              />
            )}

            {activeSection === "users" && (
              <AdminUserManagement
                search={search}
                setSearch={setSearch}
                searching={searching}
                users={displayedUsers}
                loading={usersQuery.isLoading}
                fetching={usersQuery.isFetching}
                error={usersQuery.isError}
                onRetry={() => usersQuery.refetch()}
                onSelect={openUserProfile}
              />
            )}

            {activeSection === "reports" && (
              <AdminReports
                onUpdated={() => {
                  queryClient.invalidateQueries({
                    queryKey: getGetAdminAuditLogsQueryKey(),
                  });
                }}
              />
            )}

            {activeSection === "moderation" && (
              <AdminModeration
                onNavigate={() => openSection("users")}
                onSearch={(value) => {
                  setSearch(value);
                  openSection("users");
                }}
              />
            )}

            {activeSection === "notifications" && (
              <AdminNotifications
                form={noticeForm}
                selectedUser={selectedUser}
                sending={sendNotice.isPending}
                onSubmit={onSendNotice}
                onNavigateUsers={() =>
                  navigateToRecipientUsers("notifications")
                }
                onClearRecipient={() => setSelectedUser(null)}
              />
            )}

            {activeSection === "messages" && (
              <AdminMessages
                form={chatForm}
                selectedUser={selectedUser}
                sending={sendChat.isPending}
                onSubmit={onSendChat}
                onNavigateUsers={() =>
                  navigateToRecipientUsers("messages")
                }
                onClearRecipient={() => setSelectedUser(null)}
              />
            )}

            {activeSection === "administrators" && (
              <AdminPlaceholder
                icon={UserCog}
                title="Administrators & Roles"
                description="Manage administrator accounts and access levels."
                details="Admin role management is not exposed by the current admin API yet. Your existing administrator sign-in remains protected."
              />
            )}

            {activeSection === "settings" && (
              <AdminPlaceholder
                icon={Settings}
                title="Platform Settings"
                description="Manage platform-wide configuration."
                details="Platform settings controls are not exposed by the current admin API yet."
              />
            )}

            {activeSection === "audit" && (
              <AdminAudit
                logs={auditLogs}
                pagination={auditPagination}
                loading={auditQuery.isLoading}
                fetching={auditQuery.isFetching}
                error={auditQuery.isError}
                page={auditPage}
                action={auditAction}
                targetUser={auditTargetUser}
                onActionChange={changeAuditAction}
                onTargetChange={changeAuditTarget}
                onPageChange={setAuditPage}
                onRefresh={() => auditQuery.refetch()}
                onClear={() => {
                  setAuditAction("");
                  setAuditTargetUser("");
                  setAuditPage(1);
                }}
              />
            )}
          </div>
        </div>
      </div>

      {selectedUser &&
        (activeSection === "users" || activeSection === "moderation") && (
          <UserProfileDrawer
            user={selectedUser}
            details={userDetails}
            loading={profileLoading}
            error={profileError}
            moderationLoading={moderationLoading}
            onClose={closeUserProfile}
            onStatusChange={updateAccountStatus}
          />
        )}

      {selectedUser && recipientReturnSection && (
        <div className="fixed bottom-5 right-5 z-[100] max-w-[calc(100vw-2.5rem)]">
          <button
            type="button"
            onClick={selectUserAsRecipient}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#087f72] px-5 py-3 text-sm font-bold text-white shadow-xl transition hover:bg-[#066b60] focus:outline-none focus:ring-4 focus:ring-[#128c7e]/25"
            data-testid="button-select-recipient"
          >
            {recipientReturnSection === "notifications"
              ? "Use for notification"
              : "Use for message"}
          </button>
        </div>
      )}
    </main>
  );
}

function AdminPlaceholder({
  icon: Icon,
  title,
  description,
  details,
}: {
  icon: typeof Settings;
  title: string;
  description: string;
  details: string;
}) {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#128c7e]">
          Administration
        </p>

        <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          {title}
        </h2>

        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#829895]">
          {description}
        </p>
      </div>

      <section className="overflow-hidden rounded-2xl border border-[#e1e9e8] bg-white px-6 py-16 text-center dark:border-[#294143] dark:bg-[#172526]">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#eaf5f2] text-[#128c7e] dark:bg-[#203d3a]">
          <Icon className="h-7 w-7" />
        </div>

        <span className="mt-5 inline-flex rounded-full bg-[#f0f4f3] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#829895] dark:bg-[#203334]">
          Not connected yet
        </span>

        <h3 className="mt-4 text-lg font-bold">{title}</h3>

        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#829895]">
          {details}
        </p>
      </section>
    </div>
  );
}

const labelClass =
  "mb-1.5 block text-xs font-bold text-[#627b77] dark:text-[#b0c8c4]";

const inputClass =
  "w-full rounded-xl border border-[#dce7e5] bg-[#f8fbfa] px-3.5 py-3 text-sm text-[#183332] outline-none transition placeholder:text-[#a0b2af] focus:border-[#128c7e] focus:ring-2 focus:ring-[#128c7e]/15 dark:border-[#355052] dark:bg-[#122021] dark:text-[#e3efed] dark:placeholder:text-[#6f8984]";

const primaryButtonClass =
  "inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#087f72] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#066b60] disabled:cursor-not-allowed disabled:opacity-50";
