
import { useEffect, useState } from "react";
import type { CSSProperties, PointerEvent, KeyboardEvent } from "react";

import { Sidebar } from "@/components/Sidebar";
import { ChatWindow } from "@/components/ChatWindow";
import { WhatsChatSystemWindow } from "@/components/WhatsChatSystemWindow";
import { EmptyState } from "@/components/EmptyState";
import { useConversations } from "@/hooks/useConversations";

const MIN_SIDEBAR_WIDTH = 260;
const MAX_SIDEBAR_WIDTH = 520;

function getMaxSidebarWidth() {
  return Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(MAX_SIDEBAR_WIDTH, window.innerWidth * 0.6),
  );
}

function clampSidebarWidth(width: number) {
  return Math.max(
    MIN_SIDEBAR_WIDTH,
    Math.min(getMaxSidebarWidth(), width),
  );
}

export default function ChatPage() {
  const [selectedConversationId, setSelectedConversationId] =
    useState<string | null>(null);

  const [selectedAdminChatId, setSelectedAdminChatId] =
    useState<string | null>(null);

  const [sidebarWidth, setSidebarWidth] = useState(() =>
    typeof window !== "undefined"
      ? getMaxSidebarWidth()
      : MAX_SIDEBAR_WIDTH,
  );

  const [resizing, setResizing] = useState(false);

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

  useEffect(() => {
    const pendingConversationId = window.sessionStorage.getItem(
      "whatschat_open_conversation",
    );

    if (!pendingConversationId) return;

    window.sessionStorage.removeItem("whatschat_open_conversation");
    setSelectedAdminChatId(null);
    setSelectedConversationId(pendingConversationId);
  }, []);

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

      setSidebarWidth((current) => {
        const maximum = getMaxSidebarWidth();

        // Keep the sidebar at maximum width when the viewport changes.
        // If the user has manually reduced it, preserve that choice.
        return Math.min(current, maximum);
      });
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

  useEffect(() => {
    if (!resizing) return;

    const preventSelection = (event: Event) => {
      event.preventDefault();
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    document.addEventListener("selectstart", preventSelection);

    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      document.removeEventListener("selectstart", preventSelection);
    };
  }, [resizing]);

  const handleSelectConversation = (id: string) => {
    setSelectedAdminChatId(null);
    setSelectedConversationId(id);
  };

  const handleSelectAdminChat = (id: string) => {
    setSelectedConversationId(null);
    setSelectedAdminChatId(id);
  };

  const handleBack = () => {
    setSelectedConversationId(null);
    setSelectedAdminChatId(null);
  };

  const hasSelectedChat = Boolean(
    selectedConversationId || selectedAdminChatId,
  );

  const handleResizeStart = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setResizing(true);
  };

  const handleResizeMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!resizing) return;

    setSidebarWidth(clampSidebarWidth(event.clientX));
  };

  const handleResizeEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    setResizing(false);
  };

  const handleResizeKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
  ) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;

    event.preventDefault();

    setSidebarWidth((current) =>
      clampSidebarWidth(
        current + (event.key === "ArrowRight" ? 20 : -20),
      ),
    );
  };

  return (
    <div
      className="fixed inset-x-0 flex min-h-0 min-w-0 overflow-hidden overscroll-none bg-white transition-colors duration-200 dark:bg-gray-900"
      style={{
        top: "var(--chat-viewport-top, 0px)",
        height: "var(--chat-viewport-height, 100dvh)",
      }}
    >
      {/* Sidebar */}
      <div
        className={`
          h-full min-h-0 min-w-0 shrink-0 overflow-hidden
          ${hasSelectedChat ? "hidden md:flex" : "flex w-full"}
          md:w-[var(--sidebar-width)]
        `}
        style={
          {
            "--sidebar-width": `${sidebarWidth}px`,
          } as CSSProperties
        }
      >
        <Sidebar
          selectedConversationId={selectedConversationId}
          selectedAdminChatId={selectedAdminChatId}
          onSelectConversation={handleSelectConversation}
          onSelectAdminChat={handleSelectAdminChat}
          conversations={conversations}
          archivedConversations={archivedConversations}
          conversationsLoading={loading}
          markConversationRead={markConversationRead}
          unarchiveConversation={unarchiveConversation}
          refetchConversations={refetch}
        />
      </div>

      {/* Draggable divider */}
      <div
        role="separator"
        aria-label="Resize sidebar"
        aria-orientation="vertical"
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={getMaxSidebarWidth()}
        aria-valuenow={sidebarWidth}
        tabIndex={0}
        onPointerDown={handleResizeStart}
        onPointerMove={handleResizeMove}
        onPointerUp={handleResizeEnd}
        onPointerCancel={handleResizeEnd}
        onLostPointerCapture={() => setResizing(false)}
        onKeyDown={handleResizeKeyDown}
        className={`
          group relative z-50 hidden h-full w-3 shrink-0
          cursor-col-resize touch-none items-center justify-center
          border-x border-gray-300 bg-gray-100
          transition-colors duration-150
          hover:border-emerald-500 hover:bg-emerald-100
          focus:outline-none focus:bg-emerald-200
          dark:border-gray-700 dark:bg-gray-800
          dark:hover:border-emerald-500 dark:hover:bg-emerald-900
          md:flex
          ${resizing ? "border-emerald-500 bg-emerald-200 dark:bg-emerald-900" : ""}
        `}
      >
        <span
          className={`
            h-16 w-1 rounded-full bg-gray-400
            transition-all duration-150
            group-hover:w-1.5 group-hover:bg-emerald-600
            group-focus:bg-emerald-600
            dark:bg-gray-500 dark:group-hover:bg-emerald-400
            ${resizing ? "w-1.5 bg-emerald-600 dark:bg-emerald-400" : ""}
          `}
        />
      </div>

      {/* Chat area */}
      <div
        className={`
          relative flex h-full min-h-0 min-w-0 flex-1
          overflow-hidden
          ${hasSelectedChat ? "flex" : "hidden md:flex"}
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
                (conversation) =>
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
      </div>
    </div>
  );
}
