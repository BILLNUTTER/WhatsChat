
import type { Dispatch, SetStateAction } from "react";
import {
  Check,
  Plus,
  Search,
  UserSearch,
  Users,
  X,
} from "lucide-react";

import type { DBUser } from "@/lib/database.types";
import { Avatar } from "../Avatar";

type ContactTab = "find" | "my" | "requests";

interface PersonProfile {
  id: string;
  name: string;
  username: string;
  profile_picture?: string | null;
  last_seen?: string | null;
}

interface SidebarPeopleProps {
  contactTab: ContactTab;
  setContactTab: Dispatch<SetStateAction<ContactTab>>;

  contacts: PersonProfile[];
  incomingRequests: PersonProfile[];
  findResults: PersonProfile[];

  findQuery: string;
  setFindQuery: Dispatch<SetStateAction<string>>;

  findLoading: boolean;
  contactsLoading: boolean;
  requestsLoading: boolean;

  dbUser: DBUser | null;
  addingId: string | null;

  onlineProp: (lastSeen?: string | null) => boolean | undefined;
  acceptedContact: (userId: string) => boolean;

  handleUserClick: (user: Pick<PersonProfile, "username">) => void;
  handleAddContact: (userId: string) => void;
  handleAcceptRequest: (userId: string) => void;
  handleRemoveRequest: (userId: string) => void;
}

export function SidebarPeople({
  contactTab,
  setContactTab,
  contacts,
  incomingRequests,
  findResults,
  findQuery,
  setFindQuery,
  findLoading,
  contactsLoading,
  requestsLoading,
  dbUser,
  addingId,
  onlineProp,
  acceptedContact,
  handleUserClick,
  handleAddContact,
  handleAcceptRequest,
  handleRemoveRequest,
}: SidebarPeopleProps) {
  const filteredContacts = contacts.filter(
    contact =>
      !findQuery ||
      contact.name.toLowerCase().includes(findQuery.toLowerCase()) ||
      contact.username.toLowerCase().includes(findQuery.toLowerCase()),
  );

  return (
    <>
      <div className="px-4 pb-3 pt-4">
        <h2 className="mb-3 hidden text-base font-bold text-gray-900 dark:text-white md:block">
          People
        </h2>

        <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
          Contacts appear after the other person accepts your request.
        </p>

        <div className="mb-3 grid grid-cols-3 rounded-lg bg-gray-100 p-0.5 transition-colors duration-200 dark:bg-gray-800">
          <button
            type="button"
            onClick={() => setContactTab("find")}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
              contactTab === "find"
                ? "bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white"
                : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
          >
            Find People
          </button>

          <button
            type="button"
            onClick={() => setContactTab("my")}
            className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
              contactTab === "my"
                ? "bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white"
                : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
          >
            My Contacts ({contacts.length})
          </button>

          <button
            type="button"
            onClick={() => setContactTab("requests")}
            className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-xs font-medium transition-colors ${
              contactTab === "requests"
                ? "bg-white text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white"
                : "text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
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
            <UserSearch className="absolute left-3 top-2.5 h-3.5 w-3.5 text-gray-400" />

            <input
              value={findQuery}
              onChange={event => setFindQuery(event.target.value)}
              placeholder="Search by name or username…"
              className="w-full rounded-lg border-none bg-gray-100 py-2 pl-9 pr-8 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-[#128C7E] dark:bg-gray-800 dark:text-white dark:placeholder:text-gray-500"
              autoFocus
            />

            {findQuery && (
              <button
                type="button"
                onClick={() => setFindQuery("")}
                aria-label="Clear people search"
                className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {contactTab === "my" && (
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-gray-400" />

            <input
              value={findQuery}
              onChange={event => setFindQuery(event.target.value)}
              placeholder="Search your contacts…"
              className="w-full rounded-lg border-none bg-gray-100 py-2 pl-9 pr-8 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-1 focus:ring-[#128C7E] dark:bg-gray-800 dark:text-white dark:placeholder:text-gray-500"
            />

            {findQuery && (
              <button
                type="button"
                onClick={() => setFindQuery("")}
                aria-label="Clear contacts search"
                className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {contactTab === "find" &&
          (findLoading ? (
            <LoadingList />
          ) : findResults.length === 0 ? (
            <EmptyHint
              icon={<UserSearch className="h-8 w-8" />}
              text={
                findQuery
                  ? "No users found"
                  : "No other users registered yet"
              }
            />
          ) : (
            findResults.map(person => (
              <div
                key={person.id}
                className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                <button
                  type="button"
                  onClick={() => handleUserClick(person)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <Avatar
                    src={person.profile_picture}
                    name={person.name}
                    size="md"
                    online={onlineProp(person.last_seen)}
                  />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                      {person.name}
                    </p>

                    <div className="mt-0.5 flex items-center gap-1.5">
                      <span className="text-xs text-gray-400 dark:text-gray-500">
                        @{person.username}
                      </span>
                    </div>
                  </div>
                </button>

                {acceptedContact(person.id) ? (
                  <span className="flex flex-shrink-0 items-center gap-1 text-xs text-[#128C7E]">
                    <Check className="h-3.5 w-3.5" />
                    Added
                  </span>
                ) : dbUser?.friend_requests?.includes(person.id) ? (
                  <button
                    type="button"
                    onClick={() => handleAcceptRequest(person.id)}
                    disabled={addingId === person.id}
                    className="rounded-lg bg-[#128C7E] px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                  >
                    Accept
                  </button>
                ) : dbUser?.sent_requests?.includes(person.id) ? (
                  <span className="flex-shrink-0 text-xs text-gray-500 dark:text-gray-400">
                    Request sent
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleAddContact(person.id)}
                    disabled={addingId === person.id}
                    className="flex flex-shrink-0 items-center gap-1 rounded-lg bg-[#128C7E] px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#0f7066] disabled:opacity-50"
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
            ))
          ))}

        {contactTab === "my" &&
          (contactsLoading ? (
            <LoadingList />
          ) : filteredContacts.length === 0 ? (
            <EmptyHint
              icon={<Users className="h-8 w-8" />}
              text={
                findQuery
                  ? "No matching contacts"
                  : "No contacts yet — use Find People to add someone"
              }
            />
          ) : (
            filteredContacts.map(contact => (
              <button
                type="button"
                key={contact.id}
                onClick={() => handleUserClick(contact)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                <Avatar
                  src={contact.profile_picture}
                  name={contact.name}
                  size="md"
                  online={onlineProp(contact.last_seen)}
                />

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">
                    {contact.name}
                  </p>

                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    @{contact.username}
                  </p>
                </div>

                {onlineProp(contact.last_seen) && (
                  <span className="flex-shrink-0 text-xs text-green-500">
                    online
                  </span>
                )}
              </button>
            ))
          ))}

        {contactTab === "requests" &&
          (requestsLoading ? (
            <LoadingList />
          ) : incomingRequests.length === 0 ? (
            <EmptyHint
              icon={<Users className="h-8 w-8" />}
              text="No friend requests yet"
            />
          ) : (
            incomingRequests.map(request => (
              <div
                key={request.id}
                className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                <button
                  type="button"
                  onClick={() => handleUserClick(request)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <Avatar
                    src={request.profile_picture}
                    name={request.name}
                    size="md"
                    online={onlineProp(request.last_seen)}
                  />

                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-gray-900 dark:text-white">
                      {request.name}
                    </span>

                    <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
                      @{request.username}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleAcceptRequest(request.id)}
                  disabled={addingId === request.id}
                  className="rounded-lg bg-[#128C7E] px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Accept
                </button>

                <button
                  type="button"
                  onClick={() => handleRemoveRequest(request.id)}
                  disabled={addingId === request.id}
                  className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-600 dark:border-gray-700 dark:text-gray-300"
                >
                  Decline
                </button>
              </div>
            ))
          ))}
      </div>
    </>
  );
}

function EmptyHint({
  icon,
  text,
}: {
  icon: React.ReactNode;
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
