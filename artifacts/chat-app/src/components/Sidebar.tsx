
import { useState, useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "wouter";
import {
  MessageCircle,
  Users,
  Settings,
  Moon,
  Sun,
  LogOut,
  BellRing,
} from "lucide-react";

import { Avatar } from "./Avatar";
import StatusUpdates from "@/components/StatusUpdates";

import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useContacts } from "@/hooks/useContacts";
import { useToast } from "@/hooks/use-toast";
import type { ConversationWithDetails } from "@/hooks/useConversations";

import type { DBUser } from "@/lib/database.types";
import {
  archiveConversation,
  deleteConversation,
  setConversationReadStatus,
} from "@/lib/storage";

import {
  getGetMyAdminChatsQueryKey,
  getGetMyNotificationsQueryKey,
  useGetMyAdminChats,
  useGetMyNotifications,
  useUpdateMyProfile,
} from "@workspace/api-client-react";

import type { MyAdminChatThread } from "@workspace/api-client-react";
import {
  SYSTEM_AVATARS,
  isValidProfilePicture,
} from "@/lib/profile-avatars";

import { SidebarChats } from "./sidebar/SidebarChats";
import { SidebarPeople } from "./sidebar/SidebarPeople";
import { SidebarSettings } from "./sidebar/SidebarSettings";

type Panel = "chats" | "contacts" | "updates" | "settings";
type ContactTab = "my" | "find" | "requests";

interface SidebarProps {
  selectedConversationId: string | null;
  selectedAdminChatId: string | null;
  onSelectConversation: (id: string) => void;
  onSelectAdminChat: (id: string) => void;

  // Clears the active conversation when switching to another section.
  onCloseConversation?: () => void;

  conversations: ConversationWithDetails[];
  archivedConversations: ConversationWithDetails[];
  conversationsLoading: boolean;
  markConversationRead: (id: string) => Promise<void>;
  unarchiveConversation: (id: string) => Promise<void>;
  refetchConversations: () => Promise<void>;
}

interface GlobalResults {
  chats: ConversationWithDetails[];
  systemChats: MyAdminChatThread[];
  contacts: DBUser[];
  others: DBUser[];
}

export function Sidebar({
  selectedConversationId,
  selectedAdminChatId,
  onSelectConversation,
  onSelectAdminChat,
  onCloseConversation,
  conversations,
  archivedConversations,
  conversationsLoading: convsLoading,
  markConversationRead,
  unarchiveConversation,
  refetchConversations,
}: SidebarProps) {
  const [, navigate] = useLocation();

  const {
    user,
    dbUser,
    signOut,
    refreshUser,
    requestAccountDeletionCode,
    confirmAccountDeletion,
  } = useAuth();

  const {
    contacts,
    loading: contactsLoading,
    incomingRequests,
    requestsLoading,
    addContact,
    acceptContact,
    removeFriendRequest,
    searchUsers,
  } = useContacts();

  const { theme, toggleTheme } = useTheme();
  const { toast } = useToast();

  const noticesQuery = useGetMyNotifications({
    query: {
      queryKey: getGetMyNotificationsQueryKey(),
      staleTime: 10_000,
      refetchInterval: 30_000,
      refetchOnWindowFocus: true,
    },
  });

  const adminChatsQuery = useGetMyAdminChats({
    query: {
      queryKey: getGetMyAdminChatsQueryKey(),
      staleTime: 10_000,
      refetchInterval: 30_000,
      refetchOnWindowFocus: true,
    },
  });

  const unreadNotices =
    noticesQuery.data?.filter(notice => !notice.read).length ?? 0;

  const unreadAdminChats =
    adminChatsQuery.data?.reduce(
      (total, thread) => total + thread.unread_count,
      0,
    ) ?? 0;

  const unreadChats =
    conversations.reduce(
      (total, conversation) => total + conversation.unread_count,
      0,
    ) + unreadAdminChats;

  const unreadUpdates = unreadNotices;

  const updateProfileMutation = useUpdateMyProfile();

  const [panel, setPanel] = useState<Panel>("chats");
  const [contactTab, setContactTab] = useState<ContactTab>("find");

  /**
   * Switch sections and close the currently open conversation.
   * The Chats section is excluded so returning to Chats can show
   * the conversation list without unnecessarily clearing selection.
   */
  const handlePanelChange = (nextPanel: Panel) => {
    if (nextPanel !== "chats") {
      onCloseConversation?.();
    }

    setPanel(nextPanel);
  };

  // Global chat and people search.
  const [search, setSearch] = useState("");
  const [globalResults, setGlobalResults] =
    useState<GlobalResults | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // People search.
  const [findQuery, setFindQuery] = useState("");
  const [findResults, setFindResults] = useState<DBUser[]>([]);
  const [findLoading, setFindLoading] = useState(false);
  const findTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [addingId, setAddingId] = useState<string | null>(null);

  // Conversation multi-selection and bulk actions.
  const [selectedConversationIds, setSelectedConversationIds] = useState<
    string[]
  >([]);
  const [bulkActionLoading, setBulkActionLoading] = useState(false);
  const [showBulkMenu, setShowBulkMenu] = useState(false);
  const bulkMenuRef = useRef<HTMLDivElement>(null);

  const selectedConversations = conversations.filter(conversation =>
    selectedConversationIds.includes(conversation.id),
  );

  const allSelectedUnread =
    selectedConversations.length > 0 &&
    selectedConversations.every(conversation => conversation.unread_count > 0);

  const selectionMode = selectedConversationIds.length > 0;

  // Account deletion verification.
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteCodeSent, setDeleteCodeSent] = useState(false);
  const [deleteCode, setDeleteCode] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // Profile settings.
  const [profileUsername, setProfileUsername] = useState("");
  const [profileStatus, setProfileStatus] = useState("");
  const [profilePicture, setProfilePicture] = useState("");
  const [profilePictureUrl, setProfilePictureUrl] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);

  useEffect(() => {
    if (!dbUser) return;

    setProfileUsername(dbUser.username ?? "");
    setProfileStatus(dbUser.status ?? "");
    setProfilePicture(dbUser.profile_picture ?? "");

    setProfilePictureUrl(
      dbUser.profile_picture?.startsWith("avatar:")
        ? ""
        : dbUser.profile_picture ?? "",
    );
  }, [
    dbUser?.id,
    dbUser?.username,
    dbUser?.status,
    dbUser?.profile_picture,
  ]);

  // Clear pending timers when the component unmounts.
  useEffect(() => {
    return () => {
      if (searchTimer.current) {
        clearTimeout(searchTimer.current);
      }

      if (findTimer.current) {
        clearTimeout(findTimer.current);
      }
    };
  }, []);

  // Global search.
  useEffect(() => {
    if (searchTimer.current) {
      clearTimeout(searchTimer.current);
    }

    const q = search.trim();

    if (!q) {
      setGlobalResults(null);
      setSearchLoading(false);
      setSearchError(false);
      return;
    }

    let cancelled = false;

    setSearchLoading(true);
    setSearchError(false);

    searchTimer.current = setTimeout(async () => {
      try {
        const normalizedQuery = q.replace(/^@/, "").toLocaleLowerCase();

        const matchedChats = conversations.filter(conversation =>
          [
            conversation.group_name,
            conversation.other_user?.name,
            conversation.other_user?.username,
            conversation.last_message,
          ].some(value =>
            value?.toLocaleLowerCase().includes(normalizedQuery),
          ),
        );

        const matchedSystemChats = (adminChatsQuery.data ?? []).filter(
          thread =>
            `chatweaver ${thread.title} ${thread.last_message}`
              .toLocaleLowerCase()
              .includes(normalizedQuery),
        );

        const allUsers = await searchUsers(q, {
          includeContacts: true,
        });

        if (cancelled) return;

        const contactIds = new Set(contacts.map(contact => contact.id));

        const matchedContacts = allUsers.filter(person =>
          contactIds.has(person.id),
        );

        const matchedOthers = allUsers.filter(
          person => !contactIds.has(person.id),
        );

        setGlobalResults({
          chats: matchedChats,
          systemChats: matchedSystemChats,
          contacts: matchedContacts,
          others: matchedOthers,
        });
      } catch (error) {
        if (!cancelled) {
          console.warn("Could not search ChatWeaver", error);

          setGlobalResults({
            chats: [],
            systemChats: [],
            contacts: [],
            others: [],
          });

          setSearchError(true);
        }
      } finally {
        if (!cancelled) {
          setSearchLoading(false);
        }
      }
    }, 300);

    return () => {
      cancelled = true;

      if (searchTimer.current) {
        clearTimeout(searchTimer.current);
      }
    };
  }, [
    search,
    conversations,
    adminChatsQuery.data,
    contacts,
    searchUsers,
  ]);

  // People search.
  useEffect(() => {
    if (contactTab !== "find" || panel !== "contacts") return;

    if (findTimer.current) {
      clearTimeout(findTimer.current);
    }

    let cancelled = false;

    setFindLoading(true);

    const delay = findQuery.trim().length > 0 ? 350 : 0;

    findTimer.current = setTimeout(async () => {
      try {
        const results = await searchUsers(findQuery);

        if (!cancelled) {
          setFindResults(results);
        }
      } catch (error) {
        if (!cancelled) {
          console.warn("Could not search people", error);
          setFindResults([]);
        }
      } finally {
        if (!cancelled) {
          setFindLoading(false);
        }
      }
    }, delay);

    return () => {
      cancelled = true;

      if (findTimer.current) {
        clearTimeout(findTimer.current);
      }
    };
  }, [findQuery, contactTab, panel, searchUsers]);

  // Remove selected IDs when their conversations disappear from the main list.
  useEffect(() => {
    const availableIds = new Set(
      conversations.map(conversation => conversation.id),
    );

    setSelectedConversationIds(current =>
      current.filter(id => availableIds.has(id)),
    );
  }, [conversations]);

  // Close the bulk menu when clicking outside it.
  useEffect(() => {
    if (!showBulkMenu) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (
        bulkMenuRef.current &&
        !bulkMenuRef.current.contains(event.target as Node)
      ) {
        setShowBulkMenu(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [showBulkMenu]);

  const toggleConversationSelection = (conversationId: string) => {
    setSelectedConversationIds(current =>
      current.includes(conversationId)
        ? current.filter(id => id !== conversationId)
        : [...current, conversationId],
    );

    setShowBulkMenu(false);
  };

  const clearConversationSelection = () => {
    setSelectedConversationIds([]);
    setShowBulkMenu(false);
  };

  // Mark selected conversations as read or unread.
  const handleBulkReadStatus = async () => {
    if (!selectedConversationIds.length || bulkActionLoading) return;

    const ids = [...selectedConversationIds];
    const shouldMarkRead = !allSelectedUnread;

    setBulkActionLoading(true);
    setShowBulkMenu(false);

    try {
      await Promise.all(
        ids.map(id => setConversationReadStatus(id, shouldMarkRead)),
      );

      await refetchConversations();
      clearConversationSelection();

      toast({
        title: shouldMarkRead
          ? "Chats marked as read"
          : "Chats marked as unread",
        description: `${ids.length} conversation(s) updated.`,
      });
    } catch (error) {
      console.warn("Could not update conversation read status", error);

      toast({
        title: "Could not update chats",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      setBulkActionLoading(false);
    }
  };

  // Archive selected conversations for the current user.
  const handleBulkArchive = async () => {
    if (!selectedConversationIds.length || bulkActionLoading) return;

    const ids = [...selectedConversationIds];

    setBulkActionLoading(true);
    setShowBulkMenu(false);

    try {
      await Promise.all(ids.map(id => archiveConversation(id)));

      clearConversationSelection();
      await refetchConversations();

      toast({
        title: "Chats archived",
        description: `${ids.length} conversation(s) moved out of your main chat list.`,
      });
    } catch (error) {
      console.warn("Could not archive conversations", error);

      toast({
        title: "Could not archive chats",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      setBulkActionLoading(false);
    }
  };

  // Delete selected conversations only from the current user's list.
  const handleBulkDelete = async () => {
    if (!selectedConversationIds.length || bulkActionLoading) return;

    const ids = [...selectedConversationIds];

    setShowBulkMenu(false);

    const confirmed = window.confirm(
      `Delete ${ids.length} selected chat${ids.length === 1 ? "" : "s"} from your chat list? This will not delete them for other participants.`,
    );

    if (!confirmed) return;

    setBulkActionLoading(true);

    try {
      await Promise.all(ids.map(id => deleteConversation(id)));

      clearConversationSelection();
      await refetchConversations();

      toast({
        title: "Chats deleted",
        description: "The selected chats were removed from your chat list.",
      });
    } catch (error) {
      console.warn("Could not delete conversations", error);

      toast({
        title: "Could not delete chats",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      setBulkActionLoading(false);
    }
  };

  const handleAddContact = async (userId: string) => {
    setAddingId(userId);

    try {
      const result = await addContact(userId);

      if (result.error) {
        toast({
          title: "Request not sent",
          description: result.error,
          variant: "destructive",
        });
      } else if (result.status === "sent") {
        toast({
          title: "Request sent",
          description: "They’ll become a contact after accepting.",
        });
      } else if (result.status === "contact") {
        toast({
          title: "Already contacts",
          description: "You can find them in My Contacts.",
        });
      }
    } catch (error) {
      console.warn("Could not send contact request", error);

      toast({
        title: "Request not sent",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      setAddingId(null);
    }
  };

  const handleAcceptRequest = async (userId: string) => {
    setAddingId(userId);

    try {
      const result = await acceptContact(userId);

      if (result.error) {
        toast({
          title: "Request not accepted",
          description: result.error,
          variant: "destructive",
        });
      } else {
        toast({
          title: "Contact added",
          description: "You can now find each other in My Contacts.",
        });
      }
    } catch (error) {
      console.warn("Could not accept contact request", error);

      toast({
        title: "Request not accepted",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      setAddingId(null);
    }
  };

  const handleRemoveRequest = async (userId: string) => {
    setAddingId(userId);

    try {
      const result = await removeFriendRequest(userId);

      if (result.error) {
        toast({
          title: "Request not removed",
          description: result.error,
          variant: "destructive",
        });
      }
    } catch (error) {
      console.warn("Could not remove contact request", error);

      toast({
        title: "Request not removed",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      setAddingId(null);
    }
  };

  const handleUserClick = (profile: Pick<DBUser, "username">) => {
    if (!profile.username) return;

    navigate(`/u/${encodeURIComponent(profile.username)}`);
    setSearch("");
  };

  // Account deletion.
  const handleRequestDeletionCode = async () => {
    if (deleteLoading) return;

    setDeleteLoading(true);
    setDeleteError("");

    try {
      const result = await requestAccountDeletionCode();

      if (result.error) {
        setDeleteError(result.error);
        return;
      }

      setDeleteCodeSent(true);
      setDeleteCode("");

      toast({
        title: "Verification code sent",
        description: "Check the email address registered to your account.",
      });
    } catch (error) {
      console.warn("Could not request account deletion code", error);
      setDeleteError("Could not send the verification code. Please try again.");
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleConfirmAccountDeletion = async () => {
    if (deleteLoading) return;

    const code = deleteCode.trim();

    if (!/^\d{6}$/.test(code)) {
      setDeleteError("Enter the six-digit verification code.");
      return;
    }

    setDeleteLoading(true);
    setDeleteError("");

    try {
      const result = await confirmAccountDeletion(code);

      if (result.error) {
        setDeleteError(result.error);
        return;
      }

      setShowDeleteConfirm(false);
      setDeleteCodeSent(false);
      setDeleteCode("");

      toast({
        title: "Account deleted",
        description: "Your ChatWeaver account has been permanently deleted.",
      });
    } catch (error) {
      console.warn("Could not confirm account deletion", error);
      setDeleteError("Could not delete your account. Please try again.");
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleCancelAccountDeletion = () => {
    setShowDeleteConfirm(false);
    setDeleteCodeSent(false);
    setDeleteCode("");
    setDeleteError("");
    setDeleteLoading(false);
  };

  // Profile settings.
  const handleSaveProfile = async () => {
    if (!user || profileSaving) return;

    const picture = profilePicture.trim() || null;

    if (picture && !isValidProfilePicture(picture)) {
      toast({
        title: "Profile picture not saved",
        description:
          "Choose a system avatar or enter a valid HTTP(S) image link.",
        variant: "destructive",
      });

      return;
    }

    setProfileSaving(true);

    try {
      await updateProfileMutation.mutateAsync({
        data: {
          username: profileUsername.trim().toLowerCase(),
          status: profileStatus.trim() || null,
          profile_picture: picture,
        },
      });

      await refreshUser();

      toast({
        title: "Profile updated",
        description: "Your profile details and picture were saved.",
      });
    } catch (error) {
      toast({
        title: "Profile not saved",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setProfileSaving(false);
    }
  };

  // Sharing.
  const shareLink = async (url: URL, title: string, text: string) => {
    try {
      if (navigator.share) {
        await navigator.share({
          title,
          text,
          url: url.toString(),
        });
      } else {
        await navigator.clipboard.writeText(url.toString());

        toast({
          title: "Link copied",
          description: "You can now share it with a friend.",
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }

      toast({
        title: "Could not share link",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  const makeShareUrl = (path: string, invite = false) => {
    const base = new URL(import.meta.env.BASE_URL, window.location.origin);

    if (!base.pathname.endsWith("/")) {
      base.pathname += "/";
    }

    const url = new URL(path, base);

    if (invite && dbUser?.username) {
      url.searchParams.set("invite", dbUser.username);
    }

    return url;
  };

  const handleShareApp = () => {
    const inviteUrl = makeShareUrl("", true);

    void shareLink(
      inviteUrl,
      "Join ChatWeaver",
      "Join ChatWeaver to find friends, chat with your community, and promote your business. Come connect with them.",
    );
  };

  const handleShareProfile = () => {
    if (!dbUser?.username) return;

    const profileUrl = makeShareUrl(
      `u/${encodeURIComponent(dbUser.username)}`,
    );

    void shareLink(
      profileUrl,
      `${dbUser.name} on ChatWeaver`,
      `View ${dbUser.name}'s ChatWeaver profile and connect with them.`,
    );
  };

  // Presence helpers.
  const isOnline = (lastSeen?: string | null) => {
    if (!lastSeen) return false;

    return Date.now() - new Date(lastSeen).getTime() < 5 * 60 * 1000;
  };

  const onlineProp = (
    lastSeen?: string | null,
  ): boolean | undefined => (lastSeen ? isOnline(lastSeen) : undefined);

  const acceptedContact = (userId: string) =>
    contacts.some(contact => contact.id === userId);

  return (
    <div className="relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-[#fbfefd] dark:bg-gray-900 md:flex-row">
      {/* SUBTLE AUTH-STYLE BACKGROUND */}
      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-[#128C7E]/[0.045] via-transparent to-[#075E54]/[0.035] dark:from-[#128C7E]/[0.07] dark:via-gray-900 dark:to-gray-800" />

        <div className="absolute -left-20 -top-20 h-56 w-56 rounded-full bg-[#128C7E]/[0.035] blur-3xl dark:bg-[#128C7E]/[0.05]" />

        <div className="absolute -bottom-24 right-0 h-64 w-64 rounded-full bg-[#075E54]/[0.03] blur-3xl dark:bg-gray-700/[0.08]" />
      </div>

      {/* MOBILE TOP BAR */}
      <div className="relative z-10 flex-shrink-0 bg-[#128C7E] transition-colors dark:bg-gray-900 md:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <Avatar
              src={dbUser?.profile_picture}
              name={dbUser?.name ?? "U"}
              size="sm"
              online
            />

            <span className="text-lg font-bold tracking-tight text-white">
              ChatWeaver
            </span>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Light mode" : "Dark mode"}
              className="flex h-9 w-9 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"
            >
              {theme === "dark" ? (
                <Sun className="h-5 w-5" />
              ) : (
                <Moon className="h-5 w-5" />
              )}
            </button>

            <button
              type="button"
              onClick={signOut}
              aria-label="Sign out"
              className="flex h-9 w-9 items-center justify-center rounded-full text-white/70 transition-colors hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {/* DESKTOP NAVIGATION RAIL */}
      <aside
        className="
          relative z-10 hidden h-full w-14 min-h-0
          flex-shrink-0 flex-col items-center gap-1
          bg-[#128C7E] py-3
          transition-colors duration-200
          dark:bg-gray-900
          md:flex
        "
        aria-label="Main navigation"
      >
        <div className="mb-3 flex-shrink-0">
          <Avatar
            src={dbUser?.profile_picture}
            name={dbUser?.name ?? "U"}
            size="sm"
            online
          />
        </div>

        <NavBtn
          active={panel === "chats"}
          onClick={() => handlePanelChange("chats")}
          title={unreadChats ? `Chats (${unreadChats} unread)` : "Chats"}
        >
          <MessageCircle className="h-5 w-5" />
        </NavBtn>

        <NavBtn
          active={panel === "contacts"}
          onClick={() => handlePanelChange("contacts")}
          title="People"
        >
          <Users className="h-5 w-5" />
        </NavBtn>

        <NavBtn
          active={panel === "updates"}
          onClick={() => handlePanelChange("updates")}
          title={unreadUpdates ? `Updates (${unreadUpdates} unread)` : "Updates"}
        >
          <BellRing className="h-5 w-5" />

          {unreadUpdates > 0 && (
            <span className="absolute -right-1 -top-1 min-h-4 min-w-4 rounded-full bg-red-500 px-1 text-center text-[9px] font-bold leading-4 text-white">
              {unreadUpdates > 9 ? "9+" : unreadUpdates}
            </span>
          )}
        </NavBtn>

        <div className="min-h-4 flex-1" />

        <NavBtn
          active={false}
          onClick={toggleTheme}
          title={theme === "dark" ? "Light mode" : "Dark mode"}
        >
          {theme === "dark" ? (
            <Sun className="h-5 w-5" />
          ) : (
            <Moon className="h-5 w-5" />
          )}
        </NavBtn>

        <NavBtn
          active={panel === "settings"}
          onClick={() => handlePanelChange("settings")}
          title="Settings"
        >
          <Settings className="h-5 w-5" />
        </NavBtn>

        <NavBtn active={false} onClick={signOut} title="Sign out">
          <LogOut className="h-5 w-5" />
        </NavBtn>
      </aside>

      {/* PANEL CONTENT */}
      <div
        className="
          relative z-10 flex h-full min-h-0 min-w-0
          flex-1 flex-col overflow-hidden
          border-gray-200 bg-white/85
          transition-colors duration-200
          dark:border-gray-800 dark:bg-gray-900/85
          md:border-r
        "
      >
        {panel === "chats" && (
          <SidebarChats
            selectedConversationId={selectedConversationId}
            selectedAdminChatId={selectedAdminChatId}
            onSelectConversation={onSelectConversation}
            onSelectAdminChat={onSelectAdminChat}
            conversations={conversations}
            archivedConversations={archivedConversations}
            conversationsLoading={convsLoading}
            adminChats={adminChatsQuery.data ?? []}
            adminChatsLoading={adminChatsQuery.isLoading}
            markConversationRead={markConversationRead}
            unarchiveConversation={unarchiveConversation}
            refetchConversations={refetchConversations}
            search={search}
            setSearch={setSearch}
            globalResults={globalResults}
            searchLoading={searchLoading}
            searchError={searchError}
            selectedConversationIds={selectedConversationIds}
            selectionMode={selectionMode}
            allSelectedUnread={allSelectedUnread}
            bulkActionLoading={bulkActionLoading}
            showBulkMenu={showBulkMenu}
            setShowBulkMenu={setShowBulkMenu}
            bulkMenuRef={bulkMenuRef}
            toggleConversationSelection={toggleConversationSelection}
            clearConversationSelection={clearConversationSelection}
            handleBulkReadStatus={handleBulkReadStatus}
            handleBulkArchive={handleBulkArchive}
            handleBulkDelete={handleBulkDelete}
            dbUser={dbUser}
            addingId={addingId}
            onlineProp={onlineProp}
            handleUserClick={handleUserClick}
            handleAddContact={handleAddContact}
            handleAcceptRequest={handleAcceptRequest}
          />
        )}

        {panel === "contacts" && (
          <SidebarPeople
            contactTab={contactTab}
            setContactTab={setContactTab}
            contacts={contacts}
            incomingRequests={incomingRequests}
            findResults={findResults}
            findQuery={findQuery}
            setFindQuery={setFindQuery}
            findLoading={findLoading}
            contactsLoading={contactsLoading}
            requestsLoading={requestsLoading}
            dbUser={dbUser}
            addingId={addingId}
            onlineProp={onlineProp}
            acceptedContact={acceptedContact}
            handleUserClick={handleUserClick}
            handleAddContact={handleAddContact}
            handleAcceptRequest={handleAcceptRequest}
            handleRemoveRequest={handleRemoveRequest}
          />
        )}

        {panel === "updates" && <StatusUpdates />}

        {panel === "settings" && (
          <SidebarSettings
            dbUser={dbUser}
            contactsCount={contacts.length}
            profilePicture={profilePicture}
            setProfilePicture={setProfilePicture}
            profileUsername={profileUsername}
            setProfileUsername={setProfileUsername}
            profileStatus={profileStatus}
            setProfileStatus={setProfileStatus}
            profilePictureUrl={profilePictureUrl}
            setProfilePictureUrl={setProfilePictureUrl}
            showAvatarPicker={showAvatarPicker}
            setShowAvatarPicker={setShowAvatarPicker}
            profileSaving={profileSaving}
            handleSaveProfile={handleSaveProfile}
            systemAvatars={SYSTEM_AVATARS}
            handleShareApp={handleShareApp}
            handleShareProfile={handleShareProfile}
            showDeleteConfirm={showDeleteConfirm}
            setShowDeleteConfirm={setShowDeleteConfirm}
            deleteCodeSent={deleteCodeSent}
            setDeleteCodeSent={setDeleteCodeSent}
            deleteCode={deleteCode}
            setDeleteCode={setDeleteCode}
            deleteError={deleteError}
            setDeleteError={setDeleteError}
            deleteLoading={deleteLoading}
            handleRequestDeletionCode={handleRequestDeletionCode}
            handleCancelAccountDeletion={handleCancelAccountDeletion}
            handleConfirmAccountDeletion={handleConfirmAccountDeletion}
            onClose={() => handlePanelChange("chats")}
          />
        )}
      </div>

      {/* MOBILE NAVIGATION */}
      <nav
        className="
          relative z-10 flex flex-shrink-0
          border-t border-gray-200
          bg-[#fbfefd]/90 px-1 pt-1
          pb-[env(safe-area-inset-bottom)]
          backdrop-blur-sm
          dark:border-gray-800 dark:bg-gray-900/90
          md:hidden
        "
        aria-label="Main navigation"
      >
        <MobileTabBtn
          label="Chats"
          active={panel === "chats"}
          onClick={() => handlePanelChange("chats")}
          icon={<MessageCircle className="h-5 w-5" />}
          badge={unreadChats}
        />

        <MobileTabBtn
          label="People"
          active={panel === "contacts"}
          onClick={() => handlePanelChange("contacts")}
          icon={<Users className="h-5 w-5" />}
        />

        <MobileTabBtn
          label="Updates"
          active={panel === "updates"}
          onClick={() => handlePanelChange("updates")}
          icon={<BellRing className="h-5 w-5" />}
          badge={unreadUpdates}
        />

        <MobileTabBtn
          label="Settings"
          active={panel === "settings"}
          onClick={() => handlePanelChange("settings")}
          icon={<Settings className="h-5 w-5" />}
        />
      </nav>
    </div>
  );
}

// MOBILE NAVIGATION BUTTON

function MobileTabBtn({
  label,
  active,
  onClick,
  icon,
  badge = 0,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  badge?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium transition-colors ${
        active
          ? "text-[#128c7e] dark:text-[#46cfc0]"
          : "text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-100"
      }`}
    >
      <span className="relative">
        {icon}

        {badge > 0 && (
          <span className="absolute -right-2 -top-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-[#25D366] px-1 text-[9px] font-bold leading-none text-white">
            {badge > 9 ? "9+" : badge}
          </span>
        )}
      </span>

      <span>{label}</span>
    </button>
  );
}

// DESKTOP NAVIGATION BUTTON

function NavBtn({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  title: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-current={active ? "page" : undefined}
      className={`relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl transition-colors ${
        active
          ? "bg-white/20 text-white"
          : "text-white/60 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}
