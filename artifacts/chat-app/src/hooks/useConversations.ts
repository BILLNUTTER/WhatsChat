import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/contexts/AuthContext";
import type { DBUser, DBConversation } from "@/lib/database.types";
import {
  getConversations,
  getUnreadMessageCounts,
  getUsers,
  archiveConversation as archiveConversationRequest,
  unarchiveConversation as unarchiveConversationRequest,
  deleteConversation as deleteConversationRequest,
  setConversationReadStatus,
} from "@/lib/storage";

export interface ConversationWithDetails extends DBConversation {
  other_user: DBUser | null;
  participants_data: DBUser[];
  unread_count: number;
}

export function useConversations() {
  const { user } = useAuth();

  const [allConversations, setAllConversations] = useState<
    ConversationWithDetails[]
  >([]);

  const [archivedConversations, setArchivedConversations] = useState<
    ConversationWithDetails[]
  >([]);

  const [loading, setLoading] = useState(true);

  const refreshInFlight = useRef(false);

  const conversations = allConversations.filter(conversation =>
    conversation.is_group || Boolean(conversation.last_message?.trim()),
  );

  const visibleArchivedConversations = archivedConversations.filter(
    conversation =>
      conversation.is_group || Boolean(conversation.last_message?.trim()),
  );

  const fetchConversations = useCallback(async () => {
    if (!user) {
      setAllConversations([]);
      setArchivedConversations([]);
      setLoading(false);
      return;
    }

    if (refreshInFlight.current) return;

    refreshInFlight.current = true;

    try {
      const [activeResult, archivedResult] = await Promise.allSettled([
        getConversations(user.id),
        getConversations(user.id, true),
      ]);

      if (activeResult.status === "rejected") {
        throw activeResult.reason;
      }

      const activeConvs = activeResult.value.filter(
        conversation => !conversation.is_admin_chat,
      );

      const archivedConvs = archivedResult.status === "fulfilled"
        ? archivedResult.value.filter(
            conversation => !conversation.is_admin_chat,
          )
        : [];

      const toConversationDetails = (
        conversation: DBConversation,
      ): ConversationWithDetails => ({
        ...conversation,
        other_user: null,
        participants_data: [],
        unread_count: 0,
      });

      const activeBase = activeConvs.map(toConversationDetails);
      const archivedBase = archivedConvs.map(toConversationDetails);

      const previousById = new Map(
        [
          ...allConversations,
          ...archivedConversations,
        ].map(conversation => [conversation.id, conversation]),
      );

      const preserveDetails = (
        items: ConversationWithDetails[],
      ): ConversationWithDetails[] =>
        items.map(conversation => {
          const previous = previousById.get(conversation.id);

          return previous
            ? {
                ...conversation,
                other_user: previous.other_user,
                participants_data: previous.participants_data,
                unread_count: previous.unread_count,
              }
            : conversation;
        });

      const activeWithDetails = preserveDetails(activeBase);
      const archivedWithDetails = preserveDetails(archivedBase);

      setAllConversations(activeWithDetails);
      setArchivedConversations(archivedWithDetails);
      setLoading(false);

      if (archivedResult.status === "rejected") {
        console.warn(
          "Could not refresh archived conversations",
          archivedResult.reason,
        );
      }

      const allIds = [
        ...new Set(
          [...activeConvs, ...archivedConvs].flatMap(
            conversation => conversation.participants,
          ),
        ),
      ];

      const [usersResult, unreadResult] = await Promise.allSettled([
        allIds.length
          ? getUsers({ ids: allIds })
          : Promise.resolve([] as DBUser[]),
        getUnreadMessageCounts(),
      ]);

      const userMap = usersResult.status === "fulfilled"
        ? new Map(usersResult.value.map(profile => [profile.id, profile]))
        : null;

      const unreadMap = unreadResult.status === "fulfilled"
        ? new Map(
            unreadResult.value.map(item => [
              item.conversation_id,
              item.count,
            ]),
          )
        : null;

      if (usersResult.status === "rejected") {
        console.warn(
          "Could not load conversation participant details",
          usersResult.reason,
        );
      }

      if (unreadResult.status === "rejected") {
        console.warn(
          "Could not load unread message counts",
          unreadResult.reason,
        );
      }

      const hydrateConversations = (
        base: ConversationWithDetails[],
        current: ConversationWithDetails[],
      ): ConversationWithDetails[] => {
        const currentById = new Map(
          current.map(conversation => [conversation.id, conversation]),
        );

        return base.map(conversation => {
          const previous = currentById.get(conversation.id)
            ?? previousById.get(conversation.id);

          const otherIds = conversation.participants.filter(
            id => id !== user.id,
          );

          return {
            ...conversation,

            other_user: userMap
              ? otherIds.length === 1
                ? userMap.get(otherIds[0]) ?? null
                : null
              : previous?.other_user ?? null,

            participants_data: userMap
              ? conversation.participants
                  .map(id => userMap.get(id))
                  .filter(Boolean) as DBUser[]
              : previous?.participants_data ?? [],

            unread_count:
              unreadMap?.get(conversation.id) ??
              previous?.unread_count ??
              0,
          };
        });
      };

      setAllConversations(current =>
        hydrateConversations(activeBase, current),
      );

      setArchivedConversations(current =>
        hydrateConversations(archivedBase, current),
      );
    } catch (error) {
      console.warn("Could not refresh conversations", error);
    } finally {
      refreshInFlight.current = false;
      setLoading(false);
    }
  }, [user, allConversations, archivedConversations]);

  /**
   * Mark a conversation as read.
   */
  const markConversationRead = useCallback(async (conversationId: string) => {
    if (!user) return;

    await setConversationReadStatus(conversationId, true);

    const updateList = (
      current: ConversationWithDetails[],
    ) =>
      current.map(conversation =>
        conversation.id === conversationId
          ? {
              ...conversation,
              unread_count: 0,
              unread_by: (conversation.unread_by ?? []).filter(
                id => id !== user.id,
              ),
            }
          : conversation,
      );

    setAllConversations(updateList);
    setArchivedConversations(updateList);
  }, [user]);

  /**
   * Mark a conversation as unread.
   */
  const markConversationUnread = useCallback(async (conversationId: string) => {
    if (!user) return;

    await setConversationReadStatus(conversationId, false);

    const updateList = (
      current: ConversationWithDetails[],
    ) =>
      current.map(conversation =>
        conversation.id === conversationId
          ? {
              ...conversation,
              unread_count: Math.max(1, conversation.unread_count),
              unread_by: [
                ...new Set([
                  ...(conversation.unread_by ?? []),
                  user.id,
                ]),
              ],
            }
          : conversation,
      );

    setAllConversations(updateList);
    setArchivedConversations(updateList);
  }, [user]);

  /**
   * Set read or unread status dynamically.
   */
  const setReadStatus = useCallback(async (
    conversationId: string,
    read: boolean,
  ) => {
    if (read) {
      await markConversationRead(conversationId);
    } else {
      await markConversationUnread(conversationId);
    }
  }, [markConversationRead, markConversationUnread]);

  /**
   * Archive a conversation for the current user.
   */
  const archiveSelectedConversation = useCallback(async (
    conversationId: string,
  ) => {
    await archiveConversationRequest(conversationId);

    const conversation = allConversations.find(
      item => item.id === conversationId,
    );

    setAllConversations(current =>
      current.filter(item => item.id !== conversationId),
    );

    if (conversation) {
      setArchivedConversations(current => [
        conversation,
        ...current.filter(item => item.id !== conversationId),
      ]);
    } else {
      await fetchConversations();
    }
  }, [allConversations, fetchConversations]);

  /**
   * Restore an archived conversation to the current user's chat list.
   */
  const unarchiveSelectedConversation = useCallback(async (
    conversationId: string,
  ) => {
    await unarchiveConversationRequest(conversationId);

    const conversation = archivedConversations.find(
      item => item.id === conversationId,
    );

    setArchivedConversations(current =>
      current.filter(item => item.id !== conversationId),
    );

    if (conversation) {
      setAllConversations(current => [
        conversation,
        ...current.filter(item => item.id !== conversationId),
      ]);
    } else {
      await fetchConversations();
    }
  }, [archivedConversations, fetchConversations]);

  /**
   * Delete a conversation only from the current user's chat list.
   */
  const deleteSelectedConversation = useCallback(async (
    conversationId: string,
  ) => {
    await deleteConversationRequest(conversationId);

    setAllConversations(current =>
      current.filter(item => item.id !== conversationId),
    );

    setArchivedConversations(current =>
      current.filter(item => item.id !== conversationId),
    );
  }, []);

  /**
   * Update the preview when a new message is sent or received.
   */
  const updateConversationPreview = useCallback((
    conversationId: string,
    lastMessage: string,
    lastMessageAt: string,
  ) => {
    const updateList = (
      current: ConversationWithDetails[],
    ) =>
      current.map(conversation =>
        conversation.id === conversationId
          ? {
              ...conversation,
              last_message: lastMessage,
              last_message_at: lastMessageAt,
            }
          : conversation,
      );

    setAllConversations(updateList);
    setArchivedConversations(updateList);
  }, []);

  useEffect(() => {
    void fetchConversations();

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void fetchConversations();
      }
    };

    const timer = window.setInterval(refreshWhenVisible, 15_000);

    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", refreshWhenVisible);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refreshWhenVisible);
    };
  }, [fetchConversations]);

  return {
    conversations,
    allConversations,
    archivedConversations: visibleArchivedConversations,
    loading,
    refetch: fetchConversations,

    markConversationRead,
    markConversationUnread,
    setReadStatus,

    archiveConversation: archiveSelectedConversation,
    unarchiveConversation: unarchiveSelectedConversation,
    deleteConversation: deleteSelectedConversation,

    updateConversationPreview,
  };
}