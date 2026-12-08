
import type { BaseSyntheticEvent } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { AdminUser } from "@workspace/api-client-react";
import { Avatar } from "@/components/Avatar";
import { AdminNotificationResponses } from "@/components/AdminNotificationResponses";
import {
  AlertTriangle,
  BellRing,
  MessageCircle,
} from "lucide-react";
import {
  PageHeading,
  FormField,
  FieldError,
  inputClass,
  panelClass,
} from "./AdminDashboard";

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

export function AdminNotifications({
  form,
  selectedUser,
  sending,
  onSubmit,
  onNavigateUsers,
  onClearRecipient,
}: {
  form: UseFormReturn<NoticeValues>;
  selectedUser: AdminUser | null;
  sending: boolean;
  onSubmit: (event?: BaseSyntheticEvent) => Promise<void>;
  onNavigateUsers: () => void;
  onClearRecipient: () => void;
}) {
  const audience = form.watch("audience");
  const type = form.watch("type");
  const content = form.watch("content");

  return (
    <div className="space-y-6" data-testid="admin-notifications-section">
      <PageHeading
        eyebrow="Communication"
        title="Notifications"
        description="Send platform announcements and review private replies from users."
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.9fr)]">
        <section className={panelClass}>
          <div className="border-b border-[#edf1f0] px-5 py-5 dark:border-[#294143]">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#eaf5f2] text-[#128c7e] dark:bg-[#203d3a]">
                <BellRing className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-bold">Create notification</h3>
                <p className="mt-1 text-xs text-[#91a5a2]">
                  Send to everyone or one selected account.
                </p>
              </div>
            </div>
          </div>

          <form
            onSubmit={onSubmit}
            className="space-y-4 p-5"
            data-testid="form-admin-notice"
          >
            <FormField label="Audience">
              <select
                {...form.register("audience")}
                className={inputClass}
                data-testid="select-notice-audience"
              >
                <option value="all">Everyone</option>
                <option value="user">One selected user</option>
              </select>
            </FormField>

            {audience === "user" &&
              (selectedUser ? (
                <SelectedRecipient
                  user={selectedUser}
                  onClear={onClearRecipient}
                />
              ) : (
                <RecipientPrompt onClick={onNavigateUsers} />
              ))}

            <FormField label="Notification type">
              <select
                {...form.register("type")}
                className={inputClass}
                data-testid="select-notice-type"
              >
                <option value="update">Update</option>
                <option value="warning">Warning</option>
              </select>
            </FormField>

            <FormField label="Title">
              <input
                maxLength={120}
                {...form.register("title", {
                  required: "A title is required.",
                  maxLength: 120,
                })}
                placeholder="A short, clear headline"
                className={inputClass}
                data-testid="input-notice-title"
              />
              {form.formState.errors.title && (
                <FieldError message="A title is required (up to 120 characters)." />
              )}
            </FormField>

            <FormField label="Message">
              <textarea
                rows={5}
                maxLength={2000}
                {...form.register("content", {
                  required: "A message is required.",
                  maxLength: 2000,
                })}
                placeholder="Write the details users need to know..."
                className={`${inputClass} resize-y`}
                data-testid="input-notice-content"
              />
              <p className="text-right text-[10px] text-[#91a5a2]">
                {content.length}/2000
              </p>
              {form.formState.errors.content && (
                <FieldError message="A message is required." />
              )}
            </FormField>

            <label className="flex items-start gap-3 rounded-xl bg-[#f3f8f6] p-3 text-sm dark:bg-[#203334]">
              <input
                type="checkbox"
                {...form.register("allow_replies")}
                className="mt-0.5 h-4 w-4 accent-[#128c7e]"
                data-testid="checkbox-notification-replies"
              />
              <span>
                <span className="font-bold">Allow replies</span>
                <span className="mt-1 block text-xs leading-5 text-[#829895]">
                  Responses are private to the recipient and administrators.
                </span>
              </span>
            </label>

            {type === "warning" && (
              <div className="flex gap-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Use warning notifications for important account or safety
                information.
              </div>
            )}

            <button
              type="submit"
              disabled={sending || (audience === "user" && !selectedUser)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#087f72] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#066b60] disabled:cursor-not-allowed disabled:opacity-50"
              data-testid="button-send-notice"
            >
              {sending
                ? "Sending..."
                : audience === "all"
                  ? "Send to everyone"
                  : "Send notification"}
            </button>
          </form>
        </section>

        <section className={panelClass}>
          <div className="border-b border-[#edf1f0] px-5 py-5 dark:border-[#294143]">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#eaf5f2] text-[#128c7e] dark:bg-[#203d3a]">
                <MessageCircle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-bold">User replies</h3>
                <p className="mt-1 text-xs text-[#91a5a2]">
                  Responses to notifications that allow replies.
                </p>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-5">
            <AdminNotificationResponses />
          </div>
        </section>
      </div>
    </div>
  );
}

export function AdminMessages({
  form,
  selectedUser,
  sending,
  onSubmit,
  onNavigateUsers,
  onClearRecipient,
}: {
  form: UseFormReturn<ChatValues>;
  selectedUser: AdminUser | null;
  sending: boolean;
  onSubmit: (event?: BaseSyntheticEvent) => Promise<void>;
  onNavigateUsers: () => void;
  onClearRecipient: () => void;
}) {
  const audience = form.watch("audience");

  return (
    <div className="space-y-6" data-testid="admin-messages-section">
      <PageHeading
        eyebrow="Direct communication"
        title="Admin Messages"
        description="Send official messages that appear in users' ChatWeaver conversations."
      />

      <section className={`${panelClass} max-w-3xl`}>
        <div className="border-b border-[#edf1f0] px-5 py-5 dark:border-[#294143]">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#eaf5f2] text-[#128c7e] dark:bg-[#203d3a]">
              <MessageCircle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold">Compose a message</h3>
              <p className="mt-1 text-xs text-[#91a5a2]">
                Messages are sent from ChatWeaver.
              </p>
            </div>
          </div>
        </div>

        <form
          onSubmit={onSubmit}
          className="space-y-4 p-5"
          data-testid="form-admin-chat"
        >
          <FormField label="Audience">
            <select
              {...form.register("audience")}
              className={inputClass}
              data-testid="select-chat-audience"
            >
              <option value="all">Everyone</option>
              <option value="user">One selected user</option>
            </select>
          </FormField>

          {audience === "user" &&
            (selectedUser ? (
              <SelectedRecipient
                user={selectedUser}
                onClear={onClearRecipient}
              />
            ) : (
              <RecipientPrompt onClick={onNavigateUsers} />
            ))}

          <FormField label="Subject">
            <input
              maxLength={120}
              {...form.register("title", {
                required: true,
                maxLength: 120,
              })}
              placeholder="What is this message about?"
              className={inputClass}
              data-testid="input-admin-chat-title"
            />
          </FormField>

          <FormField label="Message">
            <textarea
              rows={7}
              maxLength={2000}
              {...form.register("content", {
                required: true,
                maxLength: 2000,
              })}
              placeholder="Write your message..."
              className={`${inputClass} resize-y`}
              data-testid="input-admin-chat-content"
            />
          </FormField>

          <button
            type="submit"
            disabled={sending || (audience === "user" && !selectedUser)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#087f72] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#066b60] disabled:cursor-not-allowed disabled:opacity-50"
            data-testid="button-send-admin-chat"
          >
            {sending ? "Sending..." : "Send ChatWeaver message"}
          </button>
        </form>
      </section>
    </div>
  );
}

function RecipientPrompt({ onClick }: { onClick: () => void }) {
  return (
    <div className="rounded-xl border border-dashed border-[#cbded9] bg-[#f6faf9] p-4 dark:border-[#355052] dark:bg-[#203334]">
      <p className="text-xs text-[#6f8984]">
        Search for and select a recipient before sending.
      </p>
      <button
        type="button"
        onClick={onClick}
        className="mt-2 text-xs font-bold text-[#128c7e] hover:underline"
      >
        Find a user
      </button>
    </div>
  );
}

function SelectedRecipient({
  user,
  onClear,
}: {
  user: AdminUser;
  onClear: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl bg-[#edf6f4] p-3 dark:bg-[#203334]">
      <Avatar
        src={user.profile_picture}
        name={user.name}
        size="sm"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{user.name}</p>
        <p className="text-xs text-[#829895]">@{user.username}</p>
      </div>
      <button
        type="button"
        onClick={onClear}
        className="text-xs font-bold text-[#128c7e]"
      >
        Change
      </button>
    </div>
  );
}
