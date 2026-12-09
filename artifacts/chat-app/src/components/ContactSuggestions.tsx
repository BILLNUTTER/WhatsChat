
import { useEffect, useState } from "react";
import { MessageCircle, Plus, X, Users } from "lucide-react";
import { Avatar } from "./Avatar";
import { useAuth } from "@/contexts/AuthContext";
import { useContacts } from "@/hooks/useContacts";
import { useToast } from "@/hooks/use-toast";
import type { DBUser } from "@/lib/database.types";

interface ContactSuggestionsProps {
  variant: "welcome" | "compact";
}

export function ContactSuggestions({ variant }: ContactSuggestionsProps) {
  const { user, dbUser } = useAuth();
  const { searchUsers, addContact, acceptContact } = useContacts();
  const { toast } = useToast();

  const [suggestions, setSuggestions] = useState<DBUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);

  const storageKey = user?.id
    ? `chatweaver_contact_suggestions_dismissed_${user.id}`
    : null;

  useEffect(() => {
    if (!storageKey) {
      setDismissed(false);
      return;
    }

    const legacyStorageKey = storageKey.replace(
      "chatweaver_",
      "whatschat_",
    );

    setDismissed(
      window.localStorage.getItem(storageKey) === "1" ||
      window.localStorage.getItem(legacyStorageKey) === "1",
    );
  }, [storageKey]);

  useEffect(() => {
    if (!user || !dbUser) {
      setSuggestions([]);
      setLoading(false);
      return;
    }

    let cancelled = false;

    const loadSuggestions = async () => {
      setLoading(true);

      try {
        const users = await searchUsers("");

        if (cancelled) return;

        setSuggestions(users.slice(0, 5));
      } catch (error) {
        console.warn("Could not load contact suggestions:", error);

        if (!cancelled) {
          setSuggestions([]);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadSuggestions();

    return () => {
      cancelled = true;
    };
  }, [user?.id, dbUser?.id, searchUsers]);

  const dismiss = () => {
    if (storageKey) {
      window.localStorage.setItem(storageKey, "1");
    }

    setDismissed(true);
  };

  const hideSuggestion = (personId: string) => {
    setHiddenIds(previous =>
      previous.includes(personId)
        ? previous
        : [...previous, personId],
    );
  };

  const handleAdd = async (person: DBUser) => {
    if (addingId) return;

    setAddingId(person.id);

    try {
      const result = await addContact(person.id);

      if (result.error) {
        toast({
          title: "Request not sent",
          description: result.error,
          variant: "destructive",
        });
        return;
      }

      if (result.status === "sent") {
        toast({
          title: "Request sent",
          description: "They’ll become a contact after accepting.",
        });

        hideSuggestion(person.id);
      } else if (result.status === "contact") {
        hideSuggestion(person.id);
      }
    } catch {
      toast({
        title: "Request not sent",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      setAddingId(null);
    }
  };

  const handleAccept = async (person: DBUser) => {
    if (addingId) return;

    setAddingId(person.id);

    try {
      const result = await acceptContact(person.id);

      if (result.error) {
        toast({
          title: "Request not accepted",
          description: result.error,
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Contact added",
        description: "You can now find each other in My Contacts.",
      });

      hideSuggestion(person.id);
    } catch {
      toast({
        title: "Request not accepted",
        description: "Please try again.",
        variant: "destructive",
      });
    } finally {
      setAddingId(null);
    }
  };

  if (dismissed || !user || !dbUser) return null;

  const visibleSuggestions = suggestions.filter(
    person => !hiddenIds.includes(person.id),
  );

  const compact = variant === "compact";

  return (
    <section
      className={
        compact
          ? "mx-3 my-3 overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900"
          : "w-full max-w-2xl px-5 py-6"
      }
    >
      <div
        className={`flex items-start justify-between gap-3 ${
          compact ? "px-3 pt-3" : "mb-5"
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {compact ? (
              <Users className="h-4 w-4 text-[#128C7E]" />
            ) : (
              <MessageCircle className="h-6 w-6 text-[#128C7E]" />
            )}

            <h3
              className={`font-semibold text-gray-900 dark:text-white ${
                compact ? "text-sm" : "text-xl"
              }`}
            >
              {compact
                ? "People you may know"
                : "Find people to chat with"}
            </h3>
          </div>

          <p
            className={`text-gray-500 dark:text-gray-400 ${
              compact ? "mt-1 text-xs" : "mt-2 text-sm"
            }`}
          >
            {compact
              ? "Add people to start a conversation."
              : "Connect with people on ChatWeaver and start a conversation."}
          </p>
        </div>

        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss contact suggestions"
          title="Dismiss suggestions"
          className="shrink-0 rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {loading ? (
        <div className="space-y-3 py-3">
          {[1, 2, 3].map(item => (
            <div
              key={item}
              className="flex animate-pulse items-center gap-3"
            >
              <div className="h-10 w-10 rounded-full bg-gray-200 dark:bg-gray-700" />

              <div className="flex-1 space-y-2">
                <div className="h-3 w-1/3 rounded bg-gray-200 dark:bg-gray-700" />
                <div className="h-2.5 w-1/2 rounded bg-gray-100 dark:bg-gray-800" />
              </div>
            </div>
          ))}
        </div>
      ) : visibleSuggestions.length === 0 ? (
        <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">
          No new people to suggest right now.
        </p>
      ) : (
        <div className={compact ? "mt-2" : "grid gap-3 sm:grid-cols-2"}>
          {visibleSuggestions.map(person => {
            const hasIncoming =
              dbUser.friend_requests?.includes(person.id) ?? false;

            const requestSent =
              dbUser.sent_requests?.includes(person.id) ?? false;

            return (
              <div
                key={person.id}
                className={`flex min-w-0 items-center gap-3 ${
                  compact
                    ? "border-t border-gray-100 px-3 py-2.5 dark:border-gray-800"
                    : "rounded-xl border border-gray-200 p-3 dark:border-gray-700"
                }`}
              >
                <Avatar
                  src={person.profile_picture}
                  name={person.name}
                  size="md"
                />

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                    {person.name}
                  </p>

                  <p className="truncate text-xs text-gray-500 dark:text-gray-400">
                    @{person.username}
                  </p>
                </div>

                {hasIncoming ? (
                  <button
                    type="button"
                    onClick={() => void handleAccept(person)}
                    disabled={addingId !== null}
                    className="shrink-0 rounded-lg bg-[#128C7E] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#0f7066] disabled:opacity-50"
                  >
                    {addingId === person.id ? "…" : "Accept"}
                  </button>
                ) : requestSent ? (
                  <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">
                    Request sent
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleAdd(person)}
                    disabled={addingId !== null}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-[#128C7E] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#0f7066] disabled:opacity-50"
                  >
                    {addingId === person.id ? (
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
          })}
        </div>
      )}
    </section>
  );
}
