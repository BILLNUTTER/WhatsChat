
import { useEffect, useState } from "react";

import { Sidebar } from "@/components/Sidebar";
import { ChatWindow } from "@/components/ChatWindow";
import { WhatsChatSystemWindow } from "@/components/WhatsChatSystemWindow";
import { EmptyState } from "@/components/EmptyState";
import { useConversations } from "@/hooks/useConversations";

export default function ChatPage() {
  const [selectedConversationId, setSelectedConversationId] =
    useState<string | null>(null);

  const [selectedAdminChatId, setSelectedAdminChatId] =
    useState<string | null>(null);

  const {
    conversations,
    allConversations,
    archivedConversations,
    loading,
    refetch,
    markConversationRead,
    unarchiveConversation,
    updateConversationPreview,
  } = useConversations();

  // Restore a conversation opened from another part of the application.
  useEffect(() => {
    const pendingConversationId = window.sessionStorage.getItem(
      "whatschat_open_conversation",
    );

    if (!pendingConversationId) return;

    window.sessionStorage.removeItem("whatschat_open_conversation");

    setSelectedAdminChatId(null);
    setSelectedConversationId(pendingConversationId);
  }, []);

  // Keep the layout synchronized with the available mobile viewport.
  useEffect(() => {
    const viewport = window.visualViewport;

    const updateViewport = () => {
      document.documentElement.style.setProperty(
        "--chat-viewport-height",
        `${viewport?.height ?? window.innerHeight}px`,
      );

      document.documentElement.style.setProperty(
        "--chat-viewport-top",
        `${viewport?.offsetTop ?? 0}px`,
      );
    };

    updateViewport();

    viewport?.addEventListener("resize", updateViewport);
    viewport?.addEventListener("scroll", updateViewport);
    window.addEventListener("resize", updateViewport);

    return () => {
      viewport?.removeEventListener("resize", updateViewport);
      viewport?.removeEventListener("scroll", updateViewport);
      window.removeEventListener("resize", updateViewport);

      document.documentElement.style.removeProperty(
        "--chat-viewport-height",
      );

      document.documentElement.style.removeProperty(
        "--chat-viewport-top",
      );
    };
  }, []);

  const handleSelectConversation = (id: string) => {
    setSelectedAdminChatId(null);
    setSelectedConversationId(id);
  };

  const handleSelectAdminChat = (id: string) => {
    setSelectedConversationId(null);
    setSelectedAdminChatId(id);
  };

  // Close both regular and system chats.
  const handleBack = () => {
    setSelectedConversationId(null);
    setSelectedAdminChatId(null);
  };

  // Used when switching to People, Updates, or Settings.
  const handleCloseConversation = () => {
    setSelectedConversationId(null);
    setSelectedAdminChatId(null);
  };

  const hasSelectedChat = Boolean(
    selectedConversationId || selectedAdminChatId,
  );

  return (
    <div
      className="
        fixed inset-x-0
        flex h-full min-h-0 min-w-0 w-full
        overflow-hidden overscroll-none
        box-border
        bg-white
        transition-colors duration-200
        dark:bg-gray-900
      "
      style={{
        top: "var(--chat-viewport-top, 0px)",
        height: "var(--chat-viewport-height, 100dvh)",
      }}
    >
      {/* SIDEBAR */}
      <aside
        className={`
          relative
          box-border
          h-full min-h-0 min-w-0
          shrink-0
          overflow-hidden
          border-r border-gray-200
          bg-white
          dark:border-gray-800 dark:bg-gray-900
          ${
            hasSelectedChat
              ? "hidden md:flex"
              : "flex w-full"
          }
          md:w-[340px]
          md:flex-none
        `}
      >
        <div className="flex h-full min-h-0 min-w-0 w-full overflow-hidden">
          <Sidebar
            selectedConversationId={selectedConversationId}
            selectedAdminChatId={selectedAdminChatId}
            onSelectConversation={handleSelectConversation}
            onSelectAdminChat={handleSelectAdminChat}
            onCloseConversation={handleCloseConversation}
            conversations={conversations}
            archivedConversations={archivedConversations}
            conversationsLoading={loading}
            markConversationRead={markConversationRead}
            unarchiveConversation={unarchiveConversation}
            refetchConversations={refetch}
          />
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main
        className={`
          relative
          flex-1
          h-full min-h-0 min-w-0
          overflow-hidden
          bg-white
          dark:bg-gray-900
          ${
            hasSelectedChat
              ? "flex"
              : "hidden md:flex"
          }
        `}
      >
        {selectedAdminChatId ? (
          <WhatsChatSystemWindow
            threadId={selectedAdminChatId}
            onBack={handleBack}
          />
        ) : selectedConversationId ? (
          <ChatWindow
            conversationId={selectedConversationId}
            conversation={
              allConversations.find(
                conversation =>
                  conversation.id === selectedConversationId,
              ) ?? null
            }
            onConversationActivity={updateConversationPreview}
            onBack={handleBack}
          />
        ) : (
          <EmptyState
            showContactSuggestions={conversations.length === 0}
          />
        )}
      </main>
    </div>
  );
}
