
export const SYSTEM_AVATARS = [
  {
    id: "avatar:wave",
    label: "Alex",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Alex&backgroundColor=b6e3f4",
  },
  {
    id: "avatar:sun",
    label: "Jordan",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Jordan&backgroundColor=ffdfbf",
  },
  {
    id: "avatar:flower",
    label: "Sophia",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Sophia&backgroundColor=d1d4f9",
  },
  {
    id: "avatar:leaf",
    label: "Taylor",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Taylor&backgroundColor=c0aede",
  },
  {
    id: "avatar:moon",
    label: "Morgan",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Morgan&backgroundColor=ffd5dc",
  },
  {
    id: "avatar:star",
    label: "Chris",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Chris&backgroundColor=b1e2ff",
  },
  {
    id: "avatar:cat",
    label: "Jamie",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Jamie&backgroundColor=ffdfbf",
  },
  {
    id: "avatar:dog",
    label: "Riley",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Riley&backgroundColor=c0aede",
  },
  {
    id: "avatar:panda",
    label: "Casey",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Casey&backgroundColor=b6e3f4",
  },
  {
    id: "avatar:lion",
    label: "Sam",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Sam&backgroundColor=ffd5dc",
  },
  {
    id: "avatar:football",
    label: "Drew",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Drew&backgroundColor=d1d4f9",
  },
  {
    id: "avatar:heart",
    label: "Avery",
    imageUrl: "https://api.dicebear.com/9.x/avataaars/svg?seed=Avery&backgroundColor=c0aede",
  },
] as const;

export function getSystemAvatar(value?: string | null) {
  return SYSTEM_AVATARS.find(avatar => avatar.id === value);
}

export function isValidProfilePicture(value: string): boolean {
  if (!value) return true;

  if (getSystemAvatar(value)) return true;

  try {
    const url = new URL(value);

    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      value.length <= 2048
    );
  } catch {
    return false;
  }
}
