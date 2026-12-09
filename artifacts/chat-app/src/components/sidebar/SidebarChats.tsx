
import { useMemo, useState, type ReactNode } from "react";
import {
  Search,
  X,
  Plus,
  Check,
  Circle,
  CheckCircle2,
  MoreVertical,
  CheckCheck,
  Archive,
  Trash2,
  RotateCcw,
  ArrowLeft,
} from "lucide-react";
import { Avatar } from "../Avatar";
import { WhatsChatAvatar } from "../WhatsChatAvatar";
import { ContactSuggestions } from "@/components/ContactSuggestions";
import type { ConversationWithDetails } from "@/hooks/useConversations";
import type { DBUser } from "@/lib/database.types";
import type { MyAdminChatThread } from "@workspace/api-client-react";

type GlobalResults = {
  chats: ConversationWithDetails[];
  systemChats: MyAdminChatThread[];
  contacts: DBUser[];
  others: DBUser[];
};

type ChatEntry =
  | {
      kind: "chat";
      conversation: ConversationWithDetails;
      sortAt: string;
    }
  | {
      kind: "system";
      thread: MyAdminChatThread;
      sortAt: string;
    };

interface SidebarChatsProps {
  selectedConversationId: string | null;
  selectedAdminChatId: string | null;
  onSelectConversation: (id: string) => void;
  onSelectAdminChat: (id: string) => void;

  conversations: ConversationWithDetails[];
  archivedConversations: ConversationWithDetails[];
  conversationsLoading: boolean;

  adminChats: MyAdminChatThread[];
  adminChatsLoading: boolean;

  markConversationRead: (id: string) => Promise<void>;
  unarchiveConversation: (id: string) => Promise<void>;
  refetchConversations: () => Promise<void>;

  search: string;
  setSearch: (value: string) => void;
  globalResults: GlobalResults | null;
  searchLoading: boolean;
  searchError: boolean;

  selectedConversationIds: string[];
  selectionMode: boolean;
  allSelectedUnread: boolean;
  bulkActionLoading: boolean;
  showBulkMenu: boolean;
  setShowBulkMenu: React.Dispatch<React.SetStateAction<boolean>>;
  bulkMenuRef: React.RefObject<HTMLDivElement | null>;

  toggleConversationSelection: (id: string) => void;
  clearConversationSelection: () => void;
  handleBulkReadStatus: () => Promise<void>;
  handleBulkArchive: () => Promise<void>;
  handleBulkDelete: () => Promise<void>;

  dbUser: DBUser | null;
  addingId: string | null;
  onlineProp: (lastSeen?: string | null) => boolean | undefined;

  handleUserClick: (profile: Pick<DBUser, "username">) => void;
  handleAddContact: (userId: string) => Promise<void>;
  handleAcceptRequest: (userId: string) => Promise<void>;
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
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800 ${
        selected ? "bg-gray-100 dark:bg-gray-800" : ""
      }`}
      data-testid={`button-open-chatweaver-message-${thread.id}`}
    >
      <WhatsChatAvatar />

      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold text-gray-900 dark:text-white">
            ChatWeaver
          </span>

          <time className="shrink-0 text-xs text-gray-400 dark:text-gray-500">
            {chatTime(thread.last_message_at)}
          </time>
        </span>

        <span className="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">
          {thread.title ? `${thread.title}: ` : ""}
          {thread.last_message}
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

export function SidebarChats({
  selectedConversationId,
  selectedAdminChatId,
  onSelectConversation,
  onSelectAdminChat,
  conversations,
  archivedConversations,
  conversationsLoading,
  adminChats,
  adminChatsLoading,
  markConversationRead,
  unarchiveConversation,
  search,
  setSearch,
  globalResults,
  searchLoading,
  searchError,
  selectedConversationIds,
  selectionMode,
  allSelectedUnread,
  bulkActionLoading,
  showBulkMenu,
  setShowBulkMenu,
  bulkMenuRef,
  toggleConversationSelection,
  clearConversationSelection,
  handleBulkReadStatus,
  handleBulkArchive,
  handleBulkDelete,
  dbUser,
  addingId,
  onlineProp,
  handleUserClick,
  handleAddContact,
  handleAcceptRequest,
}: SidebarChatsProps) {
  const [showArchived, setShowArchived] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const chatEntries = useMemo<ChatEntry[]>(() => {
    return [
      ...conversations.map(conversation => ({
        kind: "chat" as const,
        conversation,
        sortAt: conversation.last_message_at ?? conversation.updated_at,
      })),
      ...adminChats.map(thread => ({
        kind: "system" as const,
        thread,
        sortAt: thread.last_message_at,
      })),
    ].sort(
      (left, right) =>
        new Date(right.sortAt).getTime() - new Date(left.sortAt).getTime(),
    );
  }, [conversations, adminChats]);

  // Only normal, non-archived conversations count toward suggestions.
  // System chats and archived conversations are intentionally excluded.
  const shouldShowContactSuggestions = conversations.length <= 5;

  const chatTime = (iso: string) => {
    const date = new Date(iso);

    if (Number.isNaN(date.getTime())) return "";

    const now = new Date();
    const today =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();

    if (today) {
      return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
    }

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);

    const wasYesterday =
      date.getFullYear() === yesterday.getFullYear() &&
      date.getMonth() === yesterday.getMonth() &&
      date.getDate() === yesterday.getDate();

    if (wasYesterday) return "Yesterday";

    const startOfWeek = new Date(now);
    const day = (now.getDay() + 6) % 7;
    startOfWeek.setDate(now.getDate() - day);
    startOfWeek.setHours(0, 0, 0, 0);

    if (date >= startOfWeek) {
      return date.toLocaleDateString([], { weekday: "short" });
    }

    return date.toLocaleDateString([], {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
    });
  };

  const totalSearchResults = globalResults
    ? globalResults.chats.length +
      globalResults.systemChats.length +
      globalResults.contacts.length +
      globalResults.others.length
    : 0;

  const handleRestoreConversation = async (id: string) => {
    if (restoringId) return;

    setRestoringId(id);

    try {
      await unarchiveConversation(id);
    } finally {
      setRestoringId(null);
    }
  };

  const renderArchivedConversation = (conv: ConversationWithDetails) => {
    const name = conv.is_group
      ? conv.group_name ?? "Group"
      : conv.other_user?.name ?? "Unknown";

    const picture = conv.is_group
      ? conv.group_photo
      : conv.other_user?.profile_picture;

    const isRestoring = restoringId === conv.id;

    return (
      <div
        key={conv.id}
        className="flex items-center gap-3 border-b border-gray-100/70 px-4 py-3 transition-colors hover:bg-gray-50 dark:border-gray-800/70 dark:hover:bg-gray-800"
      >
        <Avatar
          src={picture}
          name={name}
          size="md"
          online={
            !conv.is_group
              ? onlineProp(conv.other_user?.last_seen)
              : undefined
          }
        />

        <div className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-gray-800 dark:text-gray-200">
            {name}
          </span>

          <span className="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">
            {conv.last_message ?? "Archived conversation"}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void handleRestoreConversation(conv.id)}
          disabled={isRestoring || restoringId !== null}
          aria-label={`Restore ${name}`}
          title="Restore chat"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#128C7E] transition-colors hover:bg-[#128C7E]/10 disabled:opacity-50 dark:text-[#46cfc0]"
        >
          {isRestoring ? (
            <span className="text-xs">...</span>
          ) : (
            <RotateCcw className="h-4 w-4" />
          )}
        </button>
      </div>
    );
  };

  return (
    <>
      {showArchived ? (
        <>
          <div className="flex flex-shrink-0 items-center gap-3 border-b border-gray-100 px-4 py-4 dark:border-gray-800">
            <button
              type="button"
              onClick={() => setShowArchived(false)}
              aria-label="Back to chats"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-600 transition-colors hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            <div className="min-w-0 flex-1">
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                Archived
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {archivedConversations.length} archived{" "}
                {archivedConversations.length === 1
                  ? "conversation"
                  : "conversations"}
              </p>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {archivedConversations.length === 0 ? (
              <EmptyHint
                icon={<Archive className="h-8 w-8" />}
                text="You have no archived chats"
              />
            ) : (
              archivedConversations.map(renderArchivedConversation)
            )}
          </div>
        </>
      ) : (
        <>
          <div className="flex-shrink-0 px-4 pb-3 pt-4">
            <h2 className="mb-3 hidden text-base font-bold text-gray-900 dark:text-white md:block">
              Chats
            </h2>

            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-gray-400" />

              <input
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Search chats, contacts, people…"
                className="w-full rounded-lg border-none bg-gray-100 py-2 pl-9 pr-8 text-sm text-gray-900 transition-colors duration-200 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-[#128C7E] dark:bg-gray-800 dark:text-white dark:placeholder:text-gray-500"
              />

              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {selectionMode && !search.trim() && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#128C7E]/20 bg-[#eef8f5] px-3 py-2 dark:border-[#128C7E]/30 dark:bg-[#15332f]">
                <span className="text-xs font-semibold text-[#075E54] dark:text-[#8ce0d4]">
                  {selectedConversationIds.length} selected
                </span>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={clearConversationSelection}
                    disabled={bulkActionLoading}
                    className="flex h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-gray-500 transition-colors hover:bg-white/70 hover:text-gray-800 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancel
                  </button>

                  <div className="relative" ref={bulkMenuRef}>
                    <button
                      type="button"
                      aria-label="Conversation actions"
                      aria-haspopup="menu"
                      aria-expanded={showBulkMenu}
                      onClick={() => setShowBulkMenu(value => !value)}
                      disabled={bulkActionLoading}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-gray-700 transition-colors hover:bg-white/80 disabled:opacity-50 dark:text-gray-200 dark:hover:bg-gray-800"
                    >
                      <MoreVertical className="h-5 w-5" />
                    </button>

                    {showBulkMenu && (
                      <div
                        role="menu"
                        className="absolute right-0 top-11 z-50 w-48 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-xl dark:border-gray-700 dark:bg-gray-800"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handleBulkReadStatus()}
                          disabled={bulkActionLoading}
                          className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:text-gray-200 dark:hover:bg-gray-700"
                        >
                          <CheckCheck className="h-4 w-4 text-gray-500" />
                          {allSelectedUnread
                            ? "Mark as read"
                            : "Mark as unread"}
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handleBulkArchive()}
                          disabled={bulkActionLoading}
                          className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:text-gray-200 dark:hover:bg-gray-700"
                        >
                          <Archive className="h-4 w-4 text-gray-500" />
                          Archive chats
                        </button>

                        <div className="my-1 border-t border-gray-100 dark:border-gray-700" />

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handleBulkDelete()}
                          disabled={bulkActionLoading}
                          className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-4 w-4" />
                          Delete chats
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {search.trim() ? (
              searchLoading ? (
                <LoadingList />
              ) : searchError ? (
                <EmptyHint
                  icon={<Search className="h-8 w-8" />}
                  text="Search is unavailable. Try again."
                />
              ) : totalSearchResults === 0 ? (
                <EmptyHint
                  icon={<Search className="h-8 w-8" />}
                  text="No results found"
                />
              ) : (
                <>
                  {globalResults!.chats.length > 0 && (
                    <section>
                      <SectionLabel>Chats</SectionLabel>

                      {globalResults!.chats.map(conv => {
                        const name = conv.is_group
                          ? conv.group_name ?? "Group"
                          : conv.other_user?.name ?? "Unknown";

                        const picture = conv.is_group
                          ? conv.group_photo
                          : conv.other_user?.profile_picture;

                        const online = !conv.is_group
                          ? onlineProp(conv.other_user?.last_seen)
                          : undefined;

                        return (
                          <button
                            type="button"
                            key={conv.id}
                            onClick={() => {
                              void markConversationRead(conv.id);
                              onSelectConversation(conv.id);
                              setSearch("");
                            }}
                            className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800 ${
                              selectedConversationId === conv.id
                                ? "bg-gray-100 dark:bg-gray-800"
                                : ""
                            }`}
                          >
                            <Avatar
                              src={picture}
                              name={name}
                              size="md"
                              online={online}
                            />

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between">
                                <span className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                                  {name}
                                </span>

                                {conv.last_message_at && (
                                  <span className="ml-2 flex-shrink-0 text-xs text-gray-400">
                                    {chatTime(conv.last_message_at)}
                                  </span>
                                )}
                              </div>

                              <span className="block max-w-[180px] truncate text-xs text-gray-500 dark:text-gray-400">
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

                      {globalResults!.contacts.map(person => (
                        <UserRow
                          key={person.id}
                          u={person}
                          isFriend
                          requestSent={false}
                          hasIncoming={false}
                          online={onlineProp(person.last_seen)}
                          onChat={() => handleUserClick(person)}
                          onAdd={() => handleAddContact(person.id)}
                          onAccept={() => handleAcceptRequest(person.id)}
                          adding={addingId === person.id}
                        />
                      ))}
                    </section>
                  )}

                  {globalResults!.others.length > 0 && (
                    <section>
                      <SectionLabel>People on this app</SectionLabel>

                      {globalResults!.others.map(person => (
                        <UserRow
                          key={person.id}
                          u={person}
                          isFriend={false}
                          requestSent={
                            dbUser?.sent_requests?.includes(person.id) ?? false
                          }
                          hasIncoming={
                            dbUser?.friend_requests?.includes(person.id) ?? false
                          }
                          online={onlineProp(person.last_seen)}
                          onChat={() => handleUserClick(person)}
                          onAdd={() => handleAddContact(person.id)}
                          onAccept={() => handleAcceptRequest(person.id)}
                          adding={addingId === person.id}
                        />
                      ))}
                    </section>
                  )}
                </>
              )
            ) : conversationsLoading &&
              conversations.length === 0 &&
              adminChatsLoading ? (
              <LoadingList />
            ) : (
              <>
                {archivedConversations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowArchived(true)}
                    className="flex w-full items-center gap-3 border-b border-gray-100 bg-gray-50/80 px-4 py-3 text-left transition-colors hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-800/40 dark:hover:bg-gray-800"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#128C7E]/10 text-[#128C7E] dark:bg-[#128C7E]/20 dark:text-[#46cfc0]">
                      <Archive className="h-5 w-5" />
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-gray-800 dark:text-gray-200">
                        Archived
                      </span>
                      <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
                        View your archived conversations
                      </span>
                    </span>

                    <span className="grid h-6 min-w-6 place-items-center rounded-full bg-gray-200 px-2 text-xs font-semibold text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                      {archivedConversations.length}
                    </span>
                  </button>
                )}

                {chatEntries.length > 0 && (
                  <section>
                    {chatEntries.map(entry => {
                      if (entry.kind === "system") {
                        return (
                          <SystemMessageRow
                            key={entry.thread.id}
                            thread={entry.thread}
                            selected={selectedAdminChatId === entry.thread.id}
                            onClick={() =>
                              onSelectAdminChat(entry.thread.id)
                            }
                            chatTime={chatTime}
                          />
                        );
                      }

                      const conv = entry.conversation;

                      const name = conv.is_group
                        ? conv.group_name ?? "Group"
                        : conv.other_user?.name ?? "Unknown";

                      const picture = conv.is_group
                        ? conv.group_photo
                        : conv.other_user?.profile_picture;

                      const online = !conv.is_group
                        ? onlineProp(conv.other_user?.last_seen)
                        : undefined;

                      const isSelected = selectedConversationIds.includes(
                        conv.id,
                      );

                      return (
                        <div
                          key={conv.id}
                          className={`group flex w-full items-center gap-2 border-b border-gray-100/70 px-3 py-2.5 transition-colors dark:border-gray-800/70 ${
                            isSelected
                              ? "bg-[#eaf6f3] dark:bg-[#183b36]"
                              : selectedConversationId === conv.id
                                ? "bg-gray-100 dark:bg-gray-800"
                                : "hover:bg-gray-50 dark:hover:bg-gray-800/80"
                          }`}
                          onClick={() => {
                            if (selectionMode) {
                              toggleConversationSelection(conv.id);
                            }
                          }}
                        >
                          <button
                            type="button"
                            aria-label={
                              isSelected
                                ? `Deselect ${name}`
                                : `Select ${name}`
                            }
                            aria-pressed={isSelected}
                            onClick={event => {
                              event.stopPropagation();
                              toggleConversationSelection(conv.id);
                            }}
                            className={`grid h-8 w-8 flex-shrink-0 place-items-center rounded-full transition-colors ${
                              isSelected
                                ? "text-[#128C7E]"
                                : "text-gray-300 hover:bg-[#128C7E]/10 hover:text-[#128C7E] dark:text-gray-600 dark:hover:text-[#46cfc0]"
                            }`}
                          >
                            {isSelected ? (
                              <CheckCircle2 className="h-5 w-5" />
                            ) : (
                              <Circle className="h-5 w-5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (selectionMode) {
                                toggleConversationSelection(conv.id);
                                return;
                              }

                              void markConversationRead(conv.id);
                              onSelectConversation(conv.id);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-3 py-0.5 text-left"
                          >
                            <Avatar
                              src={picture}
                              name={name}
                              size="md"
                              online={online}
                            />

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                                  {name}
                                </span>

                                {conv.last_message_at && (
                                  <span className="ml-2 flex-shrink-0 text-xs text-gray-400 dark:text-gray-500">
                                    {chatTime(conv.last_message_at)}
                                  </span>
                                )}
                              </div>

                              <div className="mt-0.5 flex items-center justify-between">
                                <span className="max-w-[160px] truncate text-xs text-gray-500 dark:text-gray-400">
                                  {conv.last_message ??
                                    "Start a conversation"}
                                </span>

                                {conv.unread_count > 0 &&
                                  conv.id !== selectedConversationId && (
                                    <span className="ml-2 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-[#25D366] text-[10px] font-bold text-white">
                                      {conv.unread_count}
                                    </span>
                                  )}
                              </div>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </section>
                )}

                {shouldShowContactSuggestions && (
                  <ContactSuggestions
                    variant={conversations.length === 0 ? "welcome" : "compact"}
                  />
                )}

                {chatEntries.length === 0 &&
                  conversations.length === 0 &&
                  archivedConversations.length === 0 && (
                    <EmptyHint
                      icon={<Search className="h-8 w-8" />}
                      text="No chats yet. Find people to start a conversation."
                    />
                  )}
              </>
            )}
          </div>
        </>
      )}
    </>
  );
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
}: {
  u: DBUser;
  isFriend: boolean;
  requestSent: boolean;
  hasIncoming: boolean;
  online: boolean | undefined;
  onChat: () => void;
  onAdd: () => void;
  onAccept: () => void;
  adding: boolean;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-gray-50 dark:hover:bg-gray-800">
      <button
        type="button"
        onClick={onChat}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <Avatar
          src={u.profile_picture}
          name={u.name}
          size="md"
          online={online}
        />

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">
            {u.name}
          </p>
          <p className="truncate text-xs text-gray-400 dark:text-gray-500">
            {u.username ? `@${u.username}` : ""}
          </p>
        </div>
      </button>

      {isFriend ? (
        <span className="flex flex-shrink-0 items-center gap-1 text-xs text-[#128C7E]">
          <Check className="h-3.5 w-3.5" />
          Contact
        </span>
      ) : hasIncoming ? (
        <button
          type="button"
          onClick={onAccept}
          disabled={adding}
          className="flex flex-shrink-0 items-center gap-1 rounded-lg bg-[#128C7E] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#0f7066] disabled:opacity-50"
        >
          {adding ? "…" : "Accept"}
        </button>
      ) : requestSent ? (
        <span className="flex-shrink-0 text-xs text-gray-500 dark:text-gray-400">
          Request sent
        </span>
      ) : (
        <button
          type="button"
          onClick={onAdd}
          disabled={adding}
          className="flex flex-shrink-0 items-center gap-1 rounded-lg bg-[#128C7E] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#0f7066] disabled:opacity-50"
        >
          {adding ? (
            "…"
          ) : (
            <>
              <Plus className="h-3 w-3" />
              Add
            </>
          )}
        </button>
      )}
    </div>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="border-y border-gray-100 bg-gray-50 px-4 py-1.5 dark:border-gray-800 dark:bg-gray-800/50">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
        {children}
      </span>
    </div>
  );
}

function EmptyHint({
  icon,
  text,
}: {
  icon: ReactNode;
  text: string;
}) {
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
      {[...Array(5)].map((_, index) => (
        <div
          key={index}
          className="flex animate-pulse items-center gap-3 px-2 py-2.5"
        >
          <div className="h-10 w-10 flex-shrink-0 rounded-full bg-gray-200 dark:bg-gray-700" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-1/2 rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-2.5 w-3/4 rounded bg-gray-100 dark:bg-gray-800" />
          </div>
        </div>
      ))}
    </div>
  );
}
