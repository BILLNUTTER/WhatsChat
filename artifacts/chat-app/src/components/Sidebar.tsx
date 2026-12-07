
import { useState, useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "wouter";
import {
  MessageCircle, Users, Settings, Search, Plus, Moon, Sun, LogOut, BellRing, Share2,
  X, Check, Trash2, AlertTriangle, UserSearch, ChevronDown, Image as ImageIcon
} from "lucide-react";
import { Avatar } from "./Avatar";
import { WhatsChatAvatar } from "./WhatsChatAvatar";
import { ContactSuggestions } from "@/components/ContactSuggestions";
import StatusUpdates from "@/components/StatusUpdates";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import type { ConversationWithDetails } from "@/hooks/useConversations";
import { useContacts } from "@/hooks/useContacts";
import { useToast } from "@/hooks/use-toast";
import { format, isToday, isYesterday, isThisWeek } from "date-fns";
import type { DBUser } from "@/lib/database.types";
import {
  getGetMyAdminChatsQueryKey,
  getGetMyNotificationsQueryKey,
  useGetMyAdminChats,
  useGetMyNotifications,
  useUpdateMyProfile,
} from "@workspace/api-client-react";
import type { MyAdminChatThread } from "@workspace/api-client-react";
import { SYSTEM_AVATARS, isValidProfilePicture } from "@/lib/profile-avatars";

type Panel = "chats" | "contacts" | "updates" | "settings";
type ContactTab = "my" | "find" | "requests";

interface SidebarProps {
  selectedConversationId: string | null;
  selectedAdminChatId: string | null;
  onSelectConversation: (id: string) => void;
  onSelectAdminChat: (id: string) => void;
  conversations: ConversationWithDetails[];
  conversationsLoading: boolean;
  markConversationRead: (id: string) => Promise<void>;
  refetchConversations: () => Promise<void>;
}

interface GlobalResults {
  chats: ConversationWithDetails[];
  systemChats: MyAdminChatThread[];
  contacts: DBUser[];
  others: DBUser[];
}

function SystemMessageRow({
  thread,
  selected,
  onClick,
  chatTime,
}: {
  thread: MyAdminChatThread;
  selected: boolean;
  onClick: () => void;
  chatTime: (value: string) => string;
}) {
  return (
    <button
      key={thread.id}
      onClick={onClick}
      className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800 ${selected ? "bg-gray-100 dark:bg-gray-800" : ""}`}
      data-testid={`button-open-chatweaver-message-${thread.id}`}
    >
      <WhatsChatAvatar />
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold text-gray-900 dark:text-white">ChatWeaver</span>
          <time className="shrink-0 text-xs text-gray-400 dark:text-gray-500">{chatTime(thread.last_message_at)}</time>
        </span>
        <span className="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">
          {thread.title ? `${thread.title}: ` : ""}{thread.last_message}
        </span>
      </span>
      {thread.unread_count > 0 && (
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#25D366] px-1 text-[10px] font-bold text-white">
          {thread.unread_count}
        </span>
      )}
    </button>
  );
}

export function Sidebar({
  selectedConversationId,
  selectedAdminChatId,
  onSelectConversation,
  onSelectAdminChat,
  conversations,
  conversationsLoading: convsLoading,
  markConversationRead,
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

  const unreadNotices = noticesQuery.data?.filter(notice => !notice.read).length ?? 0;
  const unreadAdminChats = adminChatsQuery.data?.reduce((total, thread) => total + thread.unread_count, 0) ?? 0;
  const unreadChats = conversations.reduce((total, conversation) => total + conversation.unread_count, 0) + unreadAdminChats;
  const unreadUpdates = unreadNotices;
  const updateProfileMutation = useUpdateMyProfile();

  const [panel, setPanel] = useState<Panel>("chats");
  const [contactTab, setContactTab] = useState<ContactTab>("find");

  const [search, setSearch] = useState("");
  const [globalResults, setGlobalResults] = useState<GlobalResults | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [findQuery, setFindQuery] = useState("");
  const [findResults, setFindResults] = useState<DBUser[]>([]);
  const [findLoading, setFindLoading] = useState(false);
  const findTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [addingId, setAddingId] = useState<string | null>(null);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteCodeSent, setDeleteCodeSent] = useState(false);
  const [deleteCode, setDeleteCode] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const [profileUsername, setProfileUsername] = useState("");
  const [profileStatus, setProfileStatus] = useState("");
  const [profilePicture, setProfilePicture] = useState("");
  const [profilePictureUrl, setProfilePictureUrl] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);

  useEffect(() => {
    if (!dbUser) return;

    setProfileUsername(dbUser.username);
    setProfileStatus(dbUser.status ?? "");
    setProfilePicture(dbUser.profile_picture ?? "");
    setProfilePictureUrl(
      dbUser.profile_picture?.startsWith("avatar:")
        ? ""
        : dbUser.profile_picture ?? ""
    );
  }, [dbUser?.id, dbUser?.profile_picture]);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);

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

        const matchedChats = conversations.filter(conversation => [
          conversation.group_name,
          conversation.other_user?.name,
          conversation.other_user?.username,
          conversation.last_message,
        ].some(value => value?.toLocaleLowerCase().includes(normalizedQuery)));

        const matchedSystemChats = (adminChatsQuery.data ?? []).filter(thread =>
          `chatweaver ${thread.title} ${thread.last_message}`.toLocaleLowerCase().includes(normalizedQuery),
        );

        const allUsers = await searchUsers(q, { includeContacts: true });

        if (cancelled) return;

        const contactIds = new Set(contacts.map(contact => contact.id));
        const matchedContacts = allUsers.filter(person => contactIds.has(person.id));
        const matchedOthers = allUsers.filter(person => !contactIds.has(person.id));

        setGlobalResults({
          chats: matchedChats,
          systemChats: matchedSystemChats,
          contacts: matchedContacts,
          others: matchedOthers,
        });
      } catch (error) {
        if (!cancelled) {
          console.warn("Could not search ChatWeaver", error);
          setGlobalResults({ chats: [], systemChats: [], contacts: [], others: [] });
          setSearchError(true);
        }
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [search, conversations, adminChatsQuery.data, contacts, searchUsers]);

  useEffect(() => {
    if (contactTab !== "find" || panel !== "contacts") return;

    if (findTimer.current) clearTimeout(findTimer.current);

    setFindLoading(true);

    const delay = findQuery.trim().length > 0 ? 350 : 0;

    findTimer.current = setTimeout(async () => {
      const results = await searchUsers(findQuery);
      setFindResults(results);
      setFindLoading(false);
    }, delay);

    return () => {
      if (findTimer.current) clearTimeout(findTimer.current);
    };
  }, [findQuery, contactTab, panel]);

  const handleAddContact = async (userId: string) => {
    setAddingId(userId);
    const result = await addContact(userId);
    setAddingId(null);

    if (result.error) {
      toast({ title: "Request not sent", description: result.error, variant: "destructive" });
    } else if (result.status === "sent") {
      toast({ title: "Request sent", description: "They’ll become a contact after accepting." });
    } else if (result.status === "contact") {
      toast({ title: "Already contacts", description: "You can find them in My Contacts." });
    }
  };

  const handleAcceptRequest = async (userId: string) => {
    setAddingId(userId);

    try {
      const result = await acceptContact(userId);

      if (result.error) {
        toast({ title: "Request not accepted", description: result.error, variant: "destructive" });
      } else {
        toast({ title: "Contact added", description: "You can now find each other in My Contacts." });
      }
    } finally {
      setAddingId(null);
    }
  };

  const handleRemoveRequest = async (userId: string) => {
    setAddingId(userId);

    try {
      const result = await removeFriendRequest(userId);

      if (result.error) {
        toast({ title: "Request not removed", description: result.error, variant: "destructive" });
      }
    } finally {
      setAddingId(null);
    }
  };

  const handleUserClick = (profile: Pick<DBUser, "username">) => {
    if (!profile.username) return;

    navigate(`/u/${encodeURIComponent(profile.username)}`);
    setSearch("");
  };

  const handleRequestDeletionCode = async () => {
    setDeleteLoading(true);
    setDeleteError("");

    const result = await requestAccountDeletionCode();

    setDeleteLoading(false);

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
  };

  const handleConfirmAccountDeletion = async () => {
    const code = deleteCode.trim();

    if (!/^\d{6}$/.test(code)) {
      setDeleteError("Enter the six-digit verification code.");
      return;
    }

    setDeleteLoading(true);
    setDeleteError("");

    const result = await confirmAccountDeletion(code);

    setDeleteLoading(false);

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
  };

  const handleCancelAccountDeletion = () => {
    setShowDeleteConfirm(false);
    setDeleteCodeSent(false);
    setDeleteCode("");
    setDeleteError("");
    setDeleteLoading(false);
  };

  const handleSaveProfile = async () => {
    if (!user) return;

    const picture = profilePicture.trim() || null;

    if (picture && !isValidProfilePicture(picture)) {
      toast({
        title: "Profile picture not saved",
        description: "Choose a system avatar or enter a valid HTTP(S) image link.",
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
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const shareLink = async (url: URL, title: string, text: string) => {
    try {
      if (navigator.share) {
        await navigator.share({ title, text, url: url.toString() });
      } else {
        await navigator.clipboard.writeText(url.toString());
        toast({ title: "Link copied", description: "You can now share it with a friend." });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;

      toast({
        title: "Could not share link",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  const makeShareUrl = (path: string, invite = false) => {
    const base = new URL(import.meta.env.BASE_URL, window.location.origin);

    if (!base.pathname.endsWith("/")) base.pathname += "/";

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

    const profileUrl = makeShareUrl(`u/${encodeURIComponent(dbUser.username)}`);

    void shareLink(
      profileUrl,
      `${dbUser.name} on ChatWeaver`,
      `View ${dbUser.name}'s ChatWeaver profile and connect with them.`,
    );
  };

  const isOnline = (lastSeen?: string | null) => {
    if (!lastSeen) return false;
    return Date.now() - new Date(lastSeen).getTime() < 5 * 60 * 1000;
  };

  const onlineProp = (lastSeen?: string | null): boolean | undefined =>
    lastSeen ? isOnline(lastSeen) : undefined;

  const acceptedContact = (userId: string) =>
    contacts.some(contact => contact.id === userId);

  const chatEntries: (
    | { kind: "chat"; conversation: ConversationWithDetails; sortAt: string }
    | { kind: "system"; thread: MyAdminChatThread; sortAt: string }
  )[] = [
    ...conversations.map(conversation => ({
      kind: "chat" as const,
      conversation,
      sortAt: conversation.last_message_at ?? conversation.updated_at,
    })),
    ...(adminChatsQuery.data ?? []).map(thread => ({
      kind: "system" as const,
      thread,
      sortAt: thread.last_message_at,
    })),
  ].sort((left, right) =>
    new Date(right.sortAt).getTime() - new Date(left.sortAt).getTime()
  );

  const chatTime = (iso: string) => {
    const d = new Date(iso);

    if (isToday(d)) return format(d, "HH:mm");
    if (isYesterday(d)) return "Yesterday";
    if (isThisWeek(d, { weekStartsOn: 1 })) return format(d, "EEE");

    return format(d, "dd/MM/yy");
  };

  const totalSearchResults = globalResults
    ? globalResults.chats.length +
      globalResults.systemChats.length +
      globalResults.contacts.length +
      globalResults.others.length
    : 0;

  return (
    <div className="flex flex-col md:flex-row h-full min-h-0 w-full overflow-hidden">

      {/* MOBILE TOP BAR */}
      <div className="md:hidden flex-shrink-0 sticky top-0 z-20 bg-[#128C7E] dark:bg-gray-900 transition-colors">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <Avatar src={dbUser?.profile_picture} name={dbUser?.name ?? "U"} size="sm" online />
            <span className="text-white font-bold text-lg tracking-tight">ChatWeaver</span>
          </div>

          <div className="flex items-center gap-0.5">
            <button
              onClick={toggleTheme}
              className="w-9 h-9 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors"
            >
              {theme === "dark" ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>

            <button
              onClick={signOut}
              className="w-9 h-9 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* DESKTOP ICON RAIL */}
      <div className="hidden md:flex flex-col items-center w-14 bg-[#128C7E] dark:bg-gray-900 py-3 gap-1 flex-shrink-0 transition-colors duration-200">
        <div className="mb-3">
          <Avatar src={dbUser?.profile_picture} name={dbUser?.name ?? "U"} size="sm" online />
        </div>

        <NavBtn active={panel === "chats"} onClick={() => setPanel("chats")} title={unreadChats ? `Chats (${unreadChats} unread)` : "Chats"}>
          <MessageCircle className="w-5 h-5" />
        </NavBtn>

        <NavBtn active={panel === "contacts"} onClick={() => setPanel("contacts")} title="People">
          <Users className="w-5 h-5" />
        </NavBtn>

        <NavBtn active={panel === "updates"} onClick={() => setPanel("updates")} title={unreadUpdates ? `Updates (${unreadUpdates} unread)` : "Updates"}>
          <BellRing className="w-5 h-5" />
          {unreadUpdates > 0 && (
            <span className="absolute -right-1 -top-1 min-w-4 h-4 rounded-full bg-red-500 px-1 text-[9px] font-bold leading-4 text-white">
              {unreadUpdates > 9 ? "9+" : unreadUpdates}
            </span>
          )}
        </NavBtn>

        <div className="flex-1" />

        <NavBtn active={false} onClick={toggleTheme} title={theme === "dark" ? "Light mode" : "Dark mode"}>
          {theme === "dark" ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
        </NavBtn>

        <NavBtn active={panel === "settings"} onClick={() => setPanel("settings")} title="Settings">
          <Settings className="w-5 h-5" />
        </NavBtn>

        <NavBtn active={false} onClick={signOut} title="Sign out">
          <LogOut className="w-5 h-5" />
        </NavBtn>
      </div>

      {/* PANEL CONTENT */}
      <div className="flex flex-col flex-1 min-h-0 min-w-0 bg-white dark:bg-gray-900 md:border-r border-gray-200 dark:border-gray-800 transition-colors duration-200 overflow-hidden">

        {/* CHATS */}
        {panel === "chats" && (
          <>
            <div className="px-4 pt-4 pb-3">
              <h2 className="hidden md:block text-base font-bold text-gray-900 dark:text-white mb-3">Chats</h2>

              <div className="relative">
                <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-gray-400" />

                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search chats, contacts, people…"
                  className="w-full pl-9 pr-8 py-2 text-sm rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#128C7E] border-none transition-colors duration-200"
                />

                {search && (
                  <button
                    onClick={() => setSearch("")}
                    className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {search.trim() ? (
                searchLoading ? (
                  <LoadingList />
                ) : searchError ? (
                  <EmptyHint icon={<Search className="w-8 h-8" />} text="Search is unavailable. Try again." />
                ) : totalSearchResults === 0 ? (
                  <EmptyHint icon={<Search className="w-8 h-8" />} text="No results found" />
                ) : (
                  <>
                    {globalResults!.chats.length > 0 && (
                      <section>
                        <SectionLabel>Chats</SectionLabel>

                        {globalResults!.chats.map(conv => {
                          const name = conv.is_group
                            ? (conv.group_name ?? "Group")
                            : (conv.other_user?.name ?? "Unknown");

                          const pic = conv.is_group
                            ? conv.group_photo
                            : conv.other_user?.profile_picture;

                          const online = !conv.is_group
                            ? onlineProp(conv.other_user?.last_seen)
                            : undefined;

                          return (
                            <button
                              key={conv.id}
                              onClick={() => {
                                markConversationRead(conv.id);
                                onSelectConversation(conv.id);
                                setSearch("");
                              }}
                              className={`w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors text-left ${selectedConversationId === conv.id ? "bg-gray-100 dark:bg-gray-800" : ""}`}
                            >
                              <Avatar src={pic} name={name} size="md" online={online} />

                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-gray-900 dark:text-white text-sm truncate">{name}</span>

                                  {conv.last_message_at && (
                                    <span className="text-xs text-gray-400 ml-2 flex-shrink-0">
                                      {chatTime(conv.last_message_at)}
                                    </span>
                                  )}
                                </div>

                                <span className="text-xs text-gray-500 dark:text-gray-400 truncate block max-w-[180px]">
                                  {conv.last_message ?? "Start a conversation"}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </section>
                    )}

                    {globalResults!.systemChats.length > 0 && (
                      <section>
                        <SectionLabel>ChatWeaver</SectionLabel>

                        {globalResults!.systemChats.map(thread => (
                          <SystemMessageRow
                            key={thread.id}
                            thread={thread}
                            selected={selectedAdminChatId === thread.id}
                            onClick={() => {
                              onSelectAdminChat(thread.id);
                              setSearch("");
                            }}
                            chatTime={chatTime}
                          />
                        ))}
                      </section>
                    )}

                    {globalResults!.contacts.length > 0 && (
                      <section>
                        <SectionLabel>Contacts</SectionLabel>

                        {globalResults!.contacts.map(u => (
                          <UserRow
                            key={u.id}
                            u={u}
                            isFriend
                            requestSent={false}
                            hasIncoming={false}
                            online={onlineProp(u.last_seen)}
                            onChat={() => handleUserClick(u)}
                            onAdd={() => handleAddContact(u.id)}
                            onAccept={() => handleAcceptRequest(u.id)}
                            adding={addingId === u.id}
                          />
                        ))}
                      </section>
                    )}

                    {globalResults!.others.length > 0 && (
                      <section>
                        <SectionLabel>People on this app</SectionLabel>

                        {globalResults!.others.map(u => (
                          <UserRow
                            key={u.id}
                            u={u}
                            isFriend={false}
                            requestSent={dbUser?.sent_requests?.includes(u.id) ?? false}
                            hasIncoming={dbUser?.friend_requests?.includes(u.id) ?? false}
                            online={onlineProp(u.last_seen)}
                            onChat={() => handleUserClick(u)}
                            onAdd={() => handleAddContact(u.id)}
                            onAccept={() => handleAcceptRequest(u.id)}
                            adding={addingId === u.id}
                          />
                        ))}
                      </section>
                    )}
                  </>
                )
              ) : convsLoading && conversations.length === 0 && adminChatsQuery.isLoading ? (
                <LoadingList />
              ) : (
                <>
                  {chatEntries.length > 0 && (
                    <section>
                      {chatEntries.map(entry => {
                        if (entry.kind === "system") {
                          return (
                            <SystemMessageRow
                              key={entry.thread.id}
                              thread={entry.thread}
                              selected={selectedAdminChatId === entry.thread.id}
                              onClick={() => onSelectAdminChat(entry.thread.id)}
                              chatTime={chatTime}
                            />
                          );
                        }

                        const conv = entry.conversation;

                        const name = conv.is_group
                          ? (conv.group_name ?? "Group")
                          : (conv.other_user?.name ?? "Unknown");

                        const pic = conv.is_group
                          ? conv.group_photo
                          : conv.other_user?.profile_picture;

                        const online = !conv.is_group
                          ? onlineProp(conv.other_user?.last_seen)
                          : undefined;

                        return (
                          <button
                            key={conv.id}
                            onClick={() => {
                              markConversationRead(conv.id);
                              onSelectConversation(conv.id);
                            }}
                            className={`w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors text-left ${selectedConversationId === conv.id ? "bg-gray-100 dark:bg-gray-800" : ""}`}
                          >
                            <Avatar src={pic} name={name} size="md" online={online} />

                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-gray-900 dark:text-white text-sm truncate">{name}</span>

                                {conv.last_message_at && (
                                  <span className="text-xs text-gray-400 dark:text-gray-500 ml-2 flex-shrink-0">
                                    {chatTime(conv.last_message_at)}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center justify-between mt-0.5">
                                <span className="text-xs text-gray-500 dark:text-gray-400 truncate max-w-[160px]">
                                  {conv.last_message}
                                </span>

                                {conv.unread_count > 0 && conv.id !== selectedConversationId && (
                                  <span className="ml-2 flex-shrink-0 w-5 h-5 rounded-full bg-[#25D366] flex items-center justify-center text-white text-[10px] font-bold">
                                    {conv.unread_count}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </section>
                  )}

                  {conversations.length === 0 && (
                    <div className="md:hidden">
                      <ContactSuggestions variant="welcome" />
                    </div>
                  )}

                  {conversations.length > 0 && conversations.length < 5 && (
                    <ContactSuggestions variant="compact" />
                  )}
                </>
              )}
            </div>
          </>
        )}

        {/* PEOPLE / CONTACTS */}
        {panel === "contacts" && (
          <>
            <div className="px-4 pt-4 pb-3">
              <h2 className="hidden md:block text-base font-bold text-gray-900 dark:text-white mb-3">People</h2>

              <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                Contacts appear after the other person accepts your request.
              </p>

              <div className="grid grid-cols-3 rounded-lg bg-gray-100 dark:bg-gray-800 p-0.5 mb-3 transition-colors duration-200">
                <button
                  onClick={() => setContactTab("find")}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${contactTab === "find" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"}`}
                >
                  Find People
                </button>

                <button
                  onClick={() => setContactTab("my")}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${contactTab === "my" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"}`}
                >
                  My Contacts ({contacts.length})
                </button>

                <button
                  onClick={() => setContactTab("requests")}
                  className={`flex items-center justify-center gap-1 py-1.5 text-xs font-medium rounded-md transition-colors ${contactTab === "requests" ? "bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm" : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"}`}
                >
                  Requests
                  {incomingRequests.length > 0 && (
                    <span className="rounded-full bg-[#25D366] px-1.5 text-[9px] font-bold text-white">
                      {incomingRequests.length}
                    </span>
                  )}
                </button>
              </div>

              {contactTab === "find" && (
                <div className="relative">
                  <UserSearch className="absolute left-3 top-2.5 w-3.5 h-3.5 text-gray-400" />

                  <input
                    value={findQuery}
                    onChange={e => setFindQuery(e.target.value)}
                    placeholder="Search by name or username…"
                    className="w-full pl-9 pr-8 py-2 text-sm rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#128C7E] border-none transition-colors duration-200"
                    autoFocus
                  />

                  {findQuery && (
                    <button
                      onClick={() => setFindQuery("")}
                      className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {contactTab === "my" && (
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-gray-400" />

                  <input
                    value={findQuery}
                    onChange={e => setFindQuery(e.target.value)}
                    placeholder="Search your contacts…"
                    className="w-full pl-9 pr-8 py-2 text-sm rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#128C7E] border-none transition-colors duration-200"
                  />

                  {findQuery && (
                    <button
                      onClick={() => setFindQuery("")}
                      className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {contactTab === "find" && (
                findLoading ? (
                  <LoadingList />
                ) : findResults.length === 0 ? (
                  <EmptyHint
                    icon={<UserSearch className="w-8 h-8" />}
                    text={findQuery ? "No users found" : "No other users registered yet"}
                  />
                ) : findResults.map(u => (
                  <div key={u.id} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
                    <button onClick={() => handleUserClick(u)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                      <Avatar src={u.profile_picture} name={u.name} size="md" online={onlineProp(u.last_seen)} />

                      <div className="flex-1 min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-white text-sm truncate">{u.name}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-xs text-gray-400 dark:text-gray-500">@{u.username}</span>
                        </div>
                      </div>
                    </button>

                    {acceptedContact(u.id) ? (
                      <span className="flex items-center gap-1 text-xs text-[#128C7E] flex-shrink-0">
                        <Check className="w-3.5 h-3.5" /> Added
                      </span>
                    ) : dbUser?.friend_requests?.includes(u.id) ? (
                      <button
                        onClick={() => handleAcceptRequest(u.id)}
                        disabled={addingId === u.id}
                        className="rounded-lg bg-[#128C7E] px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                      >
                        Accept
                      </button>
                    ) : dbUser?.sent_requests?.includes(u.id) ? (
                      <span className="flex-shrink-0 text-xs text-gray-500 dark:text-gray-400">Request sent</span>
                    ) : (
                      <button
                        onClick={() => handleAddContact(u.id)}
                        disabled={addingId === u.id}
                        className="flex items-center gap-1 text-xs bg-[#128C7E] hover:bg-[#0f7066] text-white px-2.5 py-1.5 rounded-lg font-medium disabled:opacity-50 flex-shrink-0 transition-colors"
                      >
                        {addingId === u.id ? "…" : <><Plus className="w-3 h-3" />Add</>}
                      </button>
                    )}
                  </div>
                ))
              )}

              {contactTab === "my" && (
                contactsLoading ? (
                  <LoadingList />
                ) : contacts.filter(c =>
                  !findQuery ||
                  c.name.toLowerCase().includes(findQuery.toLowerCase()) ||
                  c.username.toLowerCase().includes(findQuery.toLowerCase())
                ).length === 0 ? (
                  <EmptyHint
                    icon={<Users className="w-8 h-8" />}
                    text={findQuery ? "No matching contacts" : "No contacts yet — use Find People to add someone"}
                  />
                ) : contacts.filter(c =>
                  !findQuery ||
                  c.name.toLowerCase().includes(findQuery.toLowerCase()) ||
                  c.username.toLowerCase().includes(findQuery.toLowerCase())
                ).map(contact => (
                  <button
                    key={contact.id}
                    onClick={() => handleUserClick(contact)}
                    className="w-full flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors text-left"
                  >
                    <Avatar src={contact.profile_picture} name={contact.name} size="md" online={onlineProp(contact.last_seen)} />

                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-gray-900 dark:text-white text-sm">{contact.name}</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">@{contact.username}</p>
                    </div>

                    {contact.last_seen && isOnline(contact.last_seen) && (
                      <span className="text-xs text-green-500 flex-shrink-0">online</span>
                    )}
                  </button>
                ))
              )}

              {contactTab === "requests" && (
                requestsLoading ? (
                  <LoadingList />
                ) : incomingRequests.length === 0 ? (
                  <EmptyHint icon={<Users className="w-8 h-8" />} text="No friend requests yet" />
                ) : incomingRequests.map(request => (
                  <div key={request.id} className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800">
                    <button
                      onClick={() => handleUserClick(request)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <Avatar src={request.profile_picture} name={request.name} size="md" online={onlineProp(request.last_seen)} />

                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-gray-900 dark:text-white">{request.name}</span>
                        <span className="block truncate text-xs text-gray-500 dark:text-gray-400">@{request.username}</span>
                      </span>
                    </button>

                    <button
                      onClick={() => handleAcceptRequest(request.id)}
                      disabled={addingId === request.id}
                      className="rounded-lg bg-[#128C7E] px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      Accept
                    </button>

                    <button
                      onClick={() => handleRemoveRequest(request.id)}
                      disabled={addingId === request.id}
                      className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 dark:border-gray-700 dark:text-gray-300"
                    >
                      Decline
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {/* UPDATES / STATUS FEED */}
        {panel === "updates" && <StatusUpdates />}

        {/* SETTINGS */}
        {panel === "settings" && (
          <div className="flex-1 min-h-0 overflow-y-auto">
            {dbUser && (
              <div className="mx-auto w-full max-w-2xl space-y-5 p-4 sm:p-6">

                {/* SETTINGS HEADER */}
                <div className="pb-2">
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                    Settings
                  </h2>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Manage your profile and account preferences.
                  </p>
                </div>

                {/* PROFILE SUMMARY */}
                <section className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800/50">
                  <div className="flex items-center gap-4">
                    <Avatar src={profilePicture || null} name={dbUser.name} size="xl" online />

                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-base font-semibold text-gray-900 dark:text-white">
                        {dbUser.name}
                      </h3>
                      <p className="truncate text-sm text-gray-500 dark:text-gray-400">
                        @{dbUser.username}
                      </p>

                      {dbUser.is_verified && (
                        <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#128C7E]">
                          <Check className="h-3.5 w-3.5" /> Verified account
                        </span>
                      )}
                    </div>
                  </div>
                </section>

                {/* ACCOUNT INFORMATION */}
                <section className="rounded-2xl border border-gray-200 p-4 dark:border-gray-700">
                  <div className="mb-3">
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                      Account information
                    </h3>
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      Your registered contact details.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                    <SettingRow label="Email" value={dbUser.email} />
                    <SettingRow label="Phone" value={dbUser.phone} />
                  </div>
                </section>

                {/* PROFILE DETAILS */}
                <section className="space-y-4 rounded-2xl border border-gray-200 p-4 dark:border-gray-700">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                      Profile details
                    </h3>
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      Update how people see you on ChatWeaver.
                    </p>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-gray-600 dark:text-gray-300" htmlFor="profile-username">
                      Username
                    </label>
                    <input
                      id="profile-username"
                      value={profileUsername}
                      onChange={e => setProfileUsername(e.target.value)}
                      placeholder="your_username"
                      className="mt-1.5 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-[#128C7E] focus:ring-2 focus:ring-[#128C7E]/15 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-xs font-medium text-gray-600 dark:text-gray-300" htmlFor="profile-status">
                        Status
                      </label>
                      <span className="text-[11px] text-gray-400">
                        {profileStatus.length}/140
                      </span>
                    </div>

                    <textarea
                      id="profile-status"
                      value={profileStatus}
                      onChange={e => setProfileStatus(e.target.value)}
                      maxLength={140}
                      rows={3}
                      placeholder="Hey there! I am using ChatWeaver."
                      className="w-full resize-none rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-[#128C7E] focus:ring-2 focus:ring-[#128C7E]/15 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                </section>

                {/* PROFILE PICTURE */}
                <section className="space-y-4 rounded-2xl border border-gray-200 p-4 dark:border-gray-700">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                      Profile picture
                    </h3>
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      Choose an illustrated avatar or use an image link.
                    </p>
                  </div>

                  {/* CURRENT AVATAR AND PICKER BUTTON */}
                  <div className="flex items-center gap-3 rounded-xl bg-gray-50 p-3 dark:bg-gray-800">
                    <Avatar src={profilePicture || null} name={dbUser.name} size="lg" />

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        Current profile picture
                      </p>
                      <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                        {SYSTEM_AVATARS.some(avatar => avatar.id === profilePicture)
                          ? "Illustrated avatar selected"
                          : profilePicture
                            ? "Custom image selected"
                            : "Default profile picture"}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowAvatarPicker(value => !value)}
                      aria-expanded={showAvatarPicker}
                      className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[#128C7E] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0f7066]"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      {showAvatarPicker ? "Close" : "Pick avatar"}
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showAvatarPicker ? "rotate-180" : ""}`} />
                    </button>
                  </div>

                  {/* AVATAR GALLERY */}
                  {showAvatarPicker && (
                    <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/60">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-gray-900 dark:text-white">
                            Choose your avatar
                          </p>
                          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                            Tap an avatar to select it.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowAvatarPicker(false)}
                          aria-label="Close avatar picker"
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-gray-500 transition-colors hover:bg-gray-200 hover:text-gray-800 dark:hover:bg-gray-700 dark:hover:text-white"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      <div
                        className="grid grid-cols-4 gap-2 sm:grid-cols-5"
                        role="group"
                        aria-label="Choose a profile avatar"
                      >
                        {SYSTEM_AVATARS.map(avatar => {
                          const selected = profilePicture === avatar.id;

                          return (
                            <button
                              key={avatar.id}
                              type="button"
                              onClick={() => {
                                setProfilePicture(avatar.id);
                                setProfilePictureUrl("");
                                setShowAvatarPicker(false);
                              }}
                              aria-label={`Choose ${avatar.label} avatar`}
                              aria-pressed={selected}
                              className={`flex min-w-0 flex-col items-center gap-1.5 rounded-xl border p-2 transition-all ${
                                selected
                                  ? "border-[#128C7E] bg-[#e6f3f0] ring-2 ring-[#128C7E]/20 dark:bg-[#203d3a]"
                                  : "border-gray-200 bg-white hover:border-[#128C7E]/60 dark:border-gray-700 dark:bg-gray-800"
                              }`}
                            >
                              <span className="relative block">
                                <img
                                  src={avatar.imageUrl}
                                  alt={avatar.label}
                                  loading="lazy"
                                  className={`h-11 w-11 rounded-full bg-white object-cover transition-transform hover:scale-105 ${
                                    selected
                                      ? "ring-2 ring-[#128C7E] ring-offset-2 dark:ring-offset-[#203d3a]"
                                      : "ring-1 ring-gray-200 dark:ring-gray-600"
                                  }`}
                                />

                                {selected && (
                                  <span className="absolute -right-1 -top-1 grid h-5 w-5 place-items-center rounded-full bg-[#128C7E] text-white shadow">
                                    <Check className="h-3 w-3" />
                                  </span>
                                )}
                              </span>

                              <span className={`w-full truncate text-center text-[10px] font-medium ${
                                selected
                                  ? "text-[#075E54] dark:text-[#46cfc0]"
                                  : "text-gray-500 dark:text-gray-400"
                              }`}>
                                {avatar.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* CUSTOM IMAGE URL */}
                  <div className="border-t border-gray-100 pt-3 dark:border-gray-800">
                    <label
                      className="block text-xs font-medium text-gray-600 dark:text-gray-300"
                      htmlFor="profile-picture-url"
                    >
                      Use your own image link
                    </label>

                    <input
                      id="profile-picture-url"
                      type="url"
                      value={profilePictureUrl}
                      onChange={event => {
                        const value = event.target.value;
                        setProfilePictureUrl(value);
                        setProfilePicture(value.trim());
                        if (value.trim()) setShowAvatarPicker(false);
                      }}
                      placeholder="https://example.com/profile.jpg"
                      className="mt-1.5 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-900 outline-none transition focus:border-[#128C7E] focus:ring-2 focus:ring-[#128C7E]/15 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                      data-testid="input-profile-picture-url"
                    />

                    <p className="mt-1.5 text-[11px] leading-5 text-gray-400 dark:text-gray-500">
                      Enter a public HTTP(S) image link. Direct file uploads aren’t supported.
                    </p>
                  </div>
                </section>

                {/* SAVE PROFILE */}
                <button
                  onClick={handleSaveProfile}
                  disabled={profileSaving || !profileUsername.trim()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#128C7E] py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#0f7066] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {profileSaving ? "Saving changes…" : <><Check className="h-4 w-4" /> Save profile changes</>}
                </button>

                {/* SHARING */}
                <section className="space-y-3 rounded-2xl border border-gray-200 p-4 dark:border-gray-700">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                      Share ChatWeaver
                    </h3>
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      Invite people or share your profile.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <button
                      onClick={handleShareApp}
                      className="flex items-center justify-center gap-2 rounded-xl border border-[#d6e5e2] px-3 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                      data-testid="button-share-app"
                    >
                      <Share2 className="h-4 w-4 text-[#128C7E]" />
                      Invite a friend
                    </button>

                    <button
                      onClick={handleShareProfile}
                      disabled={!dbUser.username}
                      className="flex items-center justify-center gap-2 rounded-xl border border-[#d6e5e2] px-3 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                      data-testid="button-share-profile"
                    >
                      <Share2 className="h-4 w-4 text-[#128C7E]" />
                      Share profile
                    </button>
                  </div>
                </section>

                {/* CONTACTS SUMMARY */}
                <section className="rounded-2xl border border-gray-200 p-4 dark:border-gray-700">
                  <SettingRow label="Contacts" value={`${contacts.length} people`} />
                </section>

                {/* DANGER ZONE */}
                <section className="space-y-3 rounded-2xl border border-red-200 p-4 dark:border-red-900/70">
                  <div>
                    <h3 className="text-sm font-semibold text-red-600 dark:text-red-400">
                      Account management
                    </h3>
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      Permanently remove your ChatWeaver account.
                    </p>
                  </div>

                  {!showDeleteConfirm ? (
                    <button
                      onClick={() => {
                        setShowDeleteConfirm(true);
                        setDeleteCodeSent(false);
                        setDeleteCode("");
                        setDeleteError("");
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 py-2.5 text-sm font-medium text-red-500 transition-colors hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete my account
                    </button>
                  ) : (
                    <div className="rounded-xl bg-red-50 p-3 dark:bg-red-950/20">
                      <div className="mb-3 flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />

                        <div>
                          <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                            {deleteCodeSent ? "Verify your email" : "Delete account?"}
                          </p>

                          <p className="mt-0.5 text-xs leading-5 text-red-600 dark:text-red-500">
                            {deleteCodeSent
                              ? `We've sent a six-digit verification code to ${dbUser.email}. Enter it below to permanently delete your account.`
                              : "This permanently removes your profile and account data. You must verify your registered email before deletion. This cannot be undone."}
                          </p>
                        </div>
                      </div>

                      {deleteError && (
                        <p className="mb-3 rounded-lg bg-red-100 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
                          {deleteError}
                        </p>
                      )}

                      {deleteCodeSent && (
                        <div className="mb-3">
                          <label
                            htmlFor="account-deletion-code"
                            className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300"
                          >
                            Six-digit email verification code
                          </label>

                          <input
                            id="account-deletion-code"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            pattern="[0-9]*"
                            maxLength={6}
                            value={deleteCode}
                            onChange={event => {
                              setDeleteCode(
                                event.target.value.replace(/\D/g, "").slice(0, 6),
                              );
                              setDeleteError("");
                            }}
                            placeholder="Enter 6-digit code"
                            disabled={deleteLoading}
                            className="w-full rounded-lg border border-red-200 bg-white px-3 py-3 text-center text-lg font-semibold tracking-[0.4em] text-gray-900 outline-none transition focus:border-red-400 focus:ring-2 focus:ring-red-200 disabled:opacity-60 dark:border-red-900 dark:bg-gray-900 dark:text-white dark:focus:ring-red-900"
                          />

                          <button
                            type="button"
                            onClick={handleRequestDeletionCode}
                            disabled={deleteLoading}
                            className="mt-2 text-xs font-medium text-[#128C7E] hover:underline disabled:opacity-50"
                          >
                            Resend verification code
                          </button>
                        </div>
                      )}

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleCancelAccountDeletion}
                          disabled={deleteLoading}
                          className="flex-1 rounded-lg border border-gray-200 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                        >
                          Cancel
                        </button>

                        {!deleteCodeSent ? (
                          <button
                            type="button"
                            onClick={handleRequestDeletionCode}
                            disabled={deleteLoading}
                            className="flex-1 rounded-lg bg-red-500 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600 disabled:opacity-60"
                          >
                            {deleteLoading ? "Sending…" : "Send verification code"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleConfirmAccountDeletion}
                            disabled={deleteLoading || deleteCode.length !== 6}
                            className="flex-1 rounded-lg bg-red-500 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {deleteLoading ? "Verifying…" : "Verify and delete"}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MOBILE NAVIGATION */}
      <nav
        className="md:hidden flex flex-shrink-0 border-t border-gray-200 bg-[#fbfefd] px-1 pt-1 dark:border-gray-800 dark:bg-gray-900 pb-[env(safe-area-inset-bottom)]"
        aria-label="Main navigation"
      >
        <MobileTabBtn
          label="Chats"
          active={panel === "chats"}
          onClick={() => setPanel("chats")}
          icon={<MessageCircle className="h-5 w-5" />}
          badge={unreadChats}
        />

        <MobileTabBtn
          label="People"
          active={panel === "contacts"}
          onClick={() => setPanel("contacts")}
          icon={<Users className="h-5 w-5" />}
        />

        <MobileTabBtn
          label="Updates"
          active={panel === "updates"}
          onClick={() => setPanel("updates")}
          icon={<BellRing className="h-5 w-5" />}
          badge={unreadUpdates}
        />

        <MobileTabBtn
          label="Settings"
          active={panel === "settings"}
          onClick={() => setPanel("settings")}
          icon={<Settings className="h-5 w-5" />}
        />
      </nav>
    </div>
  );
}

// SUB-COMPONENTS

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

interface UserRowProps {
  u: DBUser;
  isFriend: boolean;
  requestSent: boolean;
  hasIncoming: boolean;
  online: boolean | undefined;
  onChat: () => void;
  onAdd: () => void;
  onAccept: () => void;
  adding: boolean;
}

function UserRow({
  u,
  isFriend,
  requestSent,
  hasIncoming,
  online,
  onChat,
  onAdd,
  onAccept,
  adding,
}: UserRowProps) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors">
      <button onClick={onChat} className="flex items-center gap-3 flex-1 min-w-0 text-left">
        <Avatar src={u.profile_picture} name={u.name} size="md" online={online} />

        <div className="flex-1 min-w-0">
          <p className="font-semibold text-gray-900 dark:text-white text-sm truncate">{u.name}</p>
          <p className="text-xs text-gray-400 dark:text-gray-500 truncate">
            {u.username ? `@${u.username}` : ""}
          </p>
        </div>
      </button>

      {isFriend ? (
        <span className="flex items-center gap-1 text-xs text-[#128C7E] flex-shrink-0">
          <Check className="w-3.5 h-3.5" /> Contact
        </span>
      ) : hasIncoming ? (
        <button
          onClick={onAccept}
          disabled={adding}
          className="flex items-center gap-1 text-xs bg-[#128C7E] hover:bg-[#0f7066] text-white px-2.5 py-1.5 rounded-lg font-medium disabled:opacity-50 flex-shrink-0 transition-colors"
        >
          {adding ? "…" : "Accept"}
        </button>
      ) : requestSent ? (
        <span className="flex-shrink-0 text-xs text-gray-500 dark:text-gray-400">Request sent</span>
      ) : (
        <button
          onClick={onAdd}
          disabled={adding}
          className="flex items-center gap-1 text-xs bg-[#128C7E] hover:bg-[#0f7066] text-white px-2.5 py-1.5 rounded-lg font-medium disabled:opacity-50 flex-shrink-0 transition-colors"
        >
          {adding ? "…" : <><Plus className="w-3 h-3" />Add</>}
        </button>
      )}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-4 py-1.5 bg-gray-50 dark:bg-gray-800/50 border-y border-gray-100 dark:border-gray-800">
      <span className="text-[11px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
        {children}
      </span>
    </div>
  );
}

function NavBtn({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title: string;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
        active
          ? "bg-white/20 text-white"
          : "text-white/60 hover:bg-white/10 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function SettingRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 py-2.5 border-b border-gray-100 dark:border-gray-800 last:border-0">
      <span className="text-xs text-gray-400 dark:text-gray-500 uppercase tracking-wide">{label}</span>
      <span className="text-sm text-gray-800 dark:text-gray-200 font-medium">{value}</span>
    </div>
  );
}

function EmptyHint({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 p-8 text-center">
      <div className="text-gray-300 dark:text-gray-600">{icon}</div>
      <p className="text-sm text-gray-400 dark:text-gray-500">{text}</p>
    </div>
  );
}

function LoadingList() {
  return (
    <div className="space-y-1 p-2">
      {[...Array(5)].map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-2 py-2.5 animate-pulse">
          <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-700 flex-shrink-0" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-1/2" />
            <div className="h-2.5 bg-gray-100 dark:bg-gray-800 rounded w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}
