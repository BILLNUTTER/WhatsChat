
import type { Dispatch, SetStateAction } from "react";
import {
  ArrowLeft,
  AlertTriangle,
  Check,
  ChevronDown,
  Image as ImageIcon,
  Share2,
  Trash2,
  X,
} from "lucide-react";

import type { DBUser } from "@/lib/database.types";
import { Avatar } from "../Avatar";

export interface SystemAvatar {
  id: string;
  label: string;
  imageUrl: string;
}

interface SidebarSettingsProps {
  dbUser: DBUser | null;
  contactsCount: number;

  profilePicture: string;
  setProfilePicture: Dispatch<SetStateAction<string>>;

  profileUsername: string;
  setProfileUsername: Dispatch<SetStateAction<string>>;

  profileStatus: string;
  setProfileStatus: Dispatch<SetStateAction<string>>;

  profilePictureUrl: string;
  setProfilePictureUrl: Dispatch<SetStateAction<string>>;

  showAvatarPicker: boolean;
  setShowAvatarPicker: Dispatch<SetStateAction<boolean>>;

  profileSaving: boolean;
  handleSaveProfile: () => void;

  // Accepts both mutable arrays and readonly arrays declared with `as const`.
  systemAvatars: readonly SystemAvatar[];

  handleShareApp: () => void;
  handleShareProfile: () => void;

  showDeleteConfirm: boolean;
  setShowDeleteConfirm: Dispatch<SetStateAction<boolean>>;

  deleteCodeSent: boolean;
  setDeleteCodeSent: Dispatch<SetStateAction<boolean>>;

  deleteCode: string;
  setDeleteCode: Dispatch<SetStateAction<string>>;

  deleteError: string;
  setDeleteError: Dispatch<SetStateAction<string>>;

  deleteLoading: boolean;
  handleRequestDeletionCode: () => void;
  handleCancelAccountDeletion: () => void;
  handleConfirmAccountDeletion: () => void;

  onClose: () => void;
}

export function SidebarSettings({
  dbUser,
  contactsCount,
  profilePicture,
  setProfilePicture,
  profileUsername,
  setProfileUsername,
  profileStatus,
  setProfileStatus,
  profilePictureUrl,
  setProfilePictureUrl,
  showAvatarPicker,
  setShowAvatarPicker,
  profileSaving,
  handleSaveProfile,
  systemAvatars,
  handleShareApp,
  handleShareProfile,
  showDeleteConfirm,
  setShowDeleteConfirm,
  deleteCodeSent,
  setDeleteCodeSent,
  deleteCode,
  setDeleteCode,
  deleteError,
  setDeleteError,
  deleteLoading,
  handleRequestDeletionCode,
  handleCancelAccountDeletion,
  handleConfirmAccountDeletion,
  onClose,
}: SidebarSettingsProps) {
  return (
    <div className="fixed inset-0 z-[100] flex h-[100dvh] w-full flex-col overflow-hidden bg-[#fbfefd] text-gray-900 dark:bg-gray-900 dark:text-white">
      {/* FULL-PAGE HEADER */}
      <header className="relative z-20 flex h-16 shrink-0 items-center gap-3 border-b border-gray-200 bg-white/95 px-4 backdrop-blur-md dark:border-gray-800 dark:bg-gray-900/95 sm:px-6">
        <button
          type="button"
          onClick={onClose}
          aria-label="Back to chats"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-gray-600 transition-colors hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold tracking-tight">Settings</h1>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Manage your profile and account preferences.
          </p>
        </div>

        <span className="hidden rounded-full bg-[#128C7E]/10 px-3 py-1.5 text-xs font-semibold text-[#128C7E] dark:text-[#46cfc0] sm:inline-flex">
          ChatWeaver
        </span>
      </header>

      {/* PAGE CONTENT */}
      <main className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        {dbUser ? (
          <div className="mx-auto w-full min-w-0 max-w-4xl space-y-5 px-4 py-5 pb-10 sm:px-6 sm:py-7 lg:px-8">
            {/* PROFILE SUMMARY */}
            <section className="min-w-0 rounded-2xl border border-gray-200 bg-white/90 p-4 dark:border-gray-700 dark:bg-gray-800/70 sm:p-5">
              <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                <Avatar
                  src={profilePicture || null}
                  name={dbUser.name}
                  size="xl"
                  online
                />

                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-base font-semibold text-gray-900 dark:text-white sm:text-lg">
                    {dbUser.name}
                  </h2>

                  <p className="truncate text-sm text-gray-500 dark:text-gray-400">
                    @{dbUser.username}
                  </p>

                  {dbUser.is_verified && (
                    <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#128C7E] dark:text-[#46cfc0]">
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      Verified account
                    </span>
                  )}
                </div>

                <div className="shrink-0 rounded-xl bg-[#128C7E]/10 px-3 py-2.5 dark:bg-[#128C7E]/15">
                  <p className="text-[10px] font-medium text-gray-500 dark:text-gray-400">
                    Contacts
                  </p>
                  <p className="mt-0.5 text-lg font-bold text-[#128C7E] dark:text-[#46cfc0]">
                    {contactsCount}
                  </p>
                </div>
              </div>
            </section>

            {/* ACCOUNT INFORMATION */}
            <section className="min-w-0 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900 sm:p-5">
              <div className="mb-2">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  Account information
                </h3>

                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  Your registered contact details.
                </p>
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-x-6 sm:grid-cols-2">
                <SettingRow label="Email" value={dbUser.email} />
                <SettingRow label="Phone" value={dbUser.phone} />
              </div>
            </section>

            {/* PROFILE DETAILS */}
            <section className="min-w-0 space-y-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900 sm:p-5">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  Profile details
                </h3>

                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  Update how people see you on ChatWeaver.
                </p>
              </div>

              <div className="min-w-0">
                <label
                  className="text-xs font-medium text-gray-600 dark:text-gray-300"
                  htmlFor="profile-username"
                >
                  Username
                </label>

                <input
                  id="profile-username"
                  value={profileUsername}
                  onChange={event => setProfileUsername(event.target.value)}
                  placeholder="your_username"
                  className="mt-1.5 w-full min-w-0 rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-900 outline-none transition focus:border-[#128C7E] focus:ring-2 focus:ring-[#128C7E]/15 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </div>

              <div className="min-w-0">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    className="text-xs font-medium text-gray-600 dark:text-gray-300"
                    htmlFor="profile-status"
                  >
                    Status
                  </label>

                  <span className="shrink-0 text-[11px] text-gray-400">
                    {profileStatus.length}/140
                  </span>
                </div>

                <textarea
                  id="profile-status"
                  value={profileStatus}
                  onChange={event => setProfileStatus(event.target.value)}
                  maxLength={140}
                  rows={3}
                  placeholder="Hey there! I am using ChatWeaver."
                  className="w-full min-w-0 resize-none rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-900 outline-none transition focus:border-[#128C7E] focus:ring-2 focus:ring-[#128C7E]/15 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </div>
            </section>

            {/* PROFILE PICTURE */}
            <section className="min-w-0 space-y-4 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900 sm:p-5">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  Profile picture
                </h3>

                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  Choose an illustrated avatar or use an image link.
                </p>
              </div>

              <div className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl bg-gray-50 p-3 dark:bg-gray-800">
                <Avatar
                  src={profilePicture || null}
                  name={dbUser.name}
                  size="lg"
                />

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    Current profile picture
                  </p>

                  <p className="mt-0.5 break-words text-xs text-gray-500 dark:text-gray-400">
                    {systemAvatars.some(
                      avatar => avatar.id === profilePicture,
                    )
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
                  className="flex shrink-0 items-center gap-1.5 rounded-lg bg-[#128C7E] px-3 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#0f7066]"
                >
                  <ImageIcon className="h-4 w-4" />
                  {showAvatarPicker ? "Close" : "Pick avatar"}

                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      showAvatarPicker ? "rotate-180" : ""
                    }`}
                  />
                </button>
              </div>

              {showAvatarPicker && (
                <div className="min-w-0 space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800/60">
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <div className="min-w-0">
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

                  {systemAvatars.length > 0 ? (
                    <div
                      className="grid grid-cols-4 gap-2 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-7"
                      role="group"
                      aria-label="Choose a profile avatar"
                    >
                      {systemAvatars.map(avatar => {
                        const selected = profilePicture === avatar.id;

                        return (
                          <button
                            type="button"
                            key={avatar.id}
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

                            <span
                              className={`w-full truncate text-center text-[10px] font-medium ${
                                selected
                                  ? "text-[#075E54] dark:text-[#46cfc0]"
                                  : "text-gray-500 dark:text-gray-400"
                              }`}
                            >
                              {avatar.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="rounded-lg bg-white p-4 text-center text-xs text-gray-500 dark:bg-gray-900 dark:text-gray-400">
                      No system avatars are available.
                    </p>
                  )}
                </div>
              )}

              <div className="min-w-0 border-t border-gray-100 pt-3 dark:border-gray-800">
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

                    if (value.trim()) {
                      setShowAvatarPicker(false);
                    }
                  }}
                  placeholder="https://example.com/profile.jpg"
                  className="mt-1.5 w-full min-w-0 rounded-xl border border-gray-200 bg-gray-50 px-3 py-3 text-sm text-gray-900 outline-none transition focus:border-[#128C7E] focus:ring-2 focus:ring-[#128C7E]/15 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  data-testid="input-profile-picture-url"
                />

                <p className="mt-1.5 break-words text-[11px] leading-5 text-gray-400 dark:text-gray-500">
                  Enter a public HTTP(S) image link. Direct file uploads
                  aren’t supported.
                </p>
              </div>
            </section>

            {/* SAVE PROFILE */}
            <button
              type="button"
              onClick={handleSaveProfile}
              disabled={profileSaving || !profileUsername.trim()}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#128C7E] py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#0f7066] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {profileSaving ? (
                "Saving changes…"
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  Save profile changes
                </>
              )}
            </button>

            {/* SHARE CHATWEAVER */}
            <section className="min-w-0 space-y-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900 sm:p-5">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  Share ChatWeaver
                </h3>

                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  Invite people or share your profile.
                </p>
              </div>

              <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleShareApp}
                  className="flex min-w-0 items-center justify-center gap-2 rounded-xl border border-[#d6e5e2] px-3 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                  data-testid="button-share-app"
                >
                  <Share2 className="h-4 w-4 shrink-0 text-[#128C7E]" />
                  <span className="truncate">Invite a friend</span>
                </button>

                <button
                  type="button"
                  onClick={handleShareProfile}
                  disabled={!dbUser.username}
                  className="flex min-w-0 items-center justify-center gap-2 rounded-xl border border-[#d6e5e2] px-3 py-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800"
                  data-testid="button-share-profile"
                >
                  <Share2 className="h-4 w-4 shrink-0 text-[#128C7E]" />
                  <span className="truncate">Share profile</span>
                </button>
              </div>
            </section>

            {/* CONTACT COUNT */}
            <section className="min-w-0 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900 sm:p-5">
              <SettingRow
                label="Contacts"
                value={`${contactsCount} people`}
              />
            </section>

            {/* ACCOUNT DELETION */}
            <section className="min-w-0 space-y-3 rounded-2xl border border-red-200 bg-white p-4 dark:border-red-900/70 dark:bg-gray-900 sm:p-5">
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
                  type="button"
                  onClick={() => {
                    setShowDeleteConfirm(true);
                    setDeleteCodeSent(false);
                    setDeleteCode("");
                    setDeleteError("");
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 py-3 text-sm font-medium text-red-500 transition-colors hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete my account
                </button>
              ) : (
                <div className="min-w-0 rounded-xl bg-red-50 p-3 dark:bg-red-950/20">
                  <div className="mb-3 flex min-w-0 items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />

                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                        {deleteCodeSent
                          ? "Verify your email"
                          : "Delete account?"}
                      </p>

                      <p className="mt-0.5 break-words text-xs leading-5 text-red-600 dark:text-red-500">
                        {deleteCodeSent
                          ? `We've sent a six-digit verification code to ${dbUser.email}. Enter it below to permanently delete your account.`
                          : "This permanently removes your profile and account data. You must verify your registered email before deletion. This cannot be undone."}
                      </p>
                    </div>
                  </div>

                  {deleteError && (
                    <p className="mb-3 break-words rounded-lg bg-red-100 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300">
                      {deleteError}
                    </p>
                  )}

                  {deleteCodeSent && (
                    <div className="mb-3 min-w-0">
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
                        className="w-full min-w-0 rounded-lg border border-red-200 bg-white px-3 py-3 text-center text-lg font-semibold tracking-[0.4em] text-gray-900 outline-none transition focus:border-red-400 focus:ring-2 focus:ring-red-200 disabled:opacity-60 dark:border-red-900 dark:bg-gray-900 dark:text-white dark:focus:ring-red-900"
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

                  <div className="flex min-w-0 flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={handleCancelAccountDeletion}
                      disabled={deleteLoading}
                      className="min-w-0 flex-1 rounded-lg border border-gray-200 py-2.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 disabled:opacity-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                    >
                      Cancel
                    </button>

                    {!deleteCodeSent ? (
                      <button
                        type="button"
                        onClick={handleRequestDeletionCode}
                        disabled={deleteLoading}
                        className="min-w-0 flex-1 rounded-lg bg-red-500 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-600 disabled:opacity-60"
                      >
                        {deleteLoading
                          ? "Sending…"
                          : "Send verification code"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleConfirmAccountDeletion}
                        disabled={deleteLoading || deleteCode.length !== 6}
                        className="min-w-0 flex-1 rounded-lg bg-red-500 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {deleteLoading
                          ? "Verifying…"
                          : "Verify and delete"}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Loading settings...
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

function SettingRow({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 border-b border-gray-100 py-2.5 last:border-0 dark:border-gray-800">
      <span className="text-xs uppercase tracking-wide text-gray-400 dark:text-gray-500">
        {label}
      </span>

      <span className="break-words text-sm font-medium text-gray-800 dark:text-gray-200">
        {value || "Not provided"}
      </span>
    </div>
  );
}
