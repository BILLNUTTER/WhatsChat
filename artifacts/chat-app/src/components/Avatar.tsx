
import { useEffect, useState } from "react";
import { getSystemAvatar } from "@/lib/profile-avatars";

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: "sm" | "md" | "lg" | "xl";
  online?: boolean;
  className?: string;
}

const sizeMap = {
  sm: "w-8 h-8",
  md: "w-10 h-10",
  lg: "w-12 h-12",
  xl: "w-16 h-16",
};

const textSizeMap = {
  sm: "text-xs",
  md: "text-sm",
  lg: "text-base",
  xl: "text-xl",
};

const dotMap = {
  sm: "w-2.5 h-2.5 border-[1.5px]",
  md: "w-3 h-3 border-2",
  lg: "w-3.5 h-3.5 border-2",
  xl: "w-4 h-4 border-2",
};

function getInitials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(part => part[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?"
  );
}

function getColor(name: string) {
  const colors = [
    "bg-[#128C7E]",
    "bg-[#075E54]",
    "bg-purple-500",
    "bg-blue-500",
    "bg-pink-500",
    "bg-orange-500",
    "bg-indigo-500",
    "bg-teal-500",
  ];

  const hash = name
    .split("")
    .reduce((total, character) => total + character.charCodeAt(0), 0);

  return colors[hash % colors.length];
}

export function Avatar({
  src,
  name,
  size = "md",
  online,
  className = "",
}: AvatarProps) {
  const systemAvatar = getSystemAvatar(src);

  const imageSrc =
    systemAvatar?.imageUrl ??
    (src && /^https?:\/\//i.test(src) ? src : null);

  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [imageSrc]);

  const showImage = Boolean(imageSrc && !imageFailed);

  return (
    <div className={`relative inline-flex flex-shrink-0 ${className}`}>
      {showImage ? (
        <img
          src={imageSrc!}
          alt={`${name}'s profile`}
          className={`${sizeMap[size]} rounded-full object-cover bg-[#e8f3f1] dark:bg-[#203334]`}
          loading="lazy"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div
          className={`${sizeMap[size]} ${textSizeMap[size]} ${getColor(name)} flex items-center justify-center rounded-full font-semibold text-white select-none`}
          role="img"
          aria-label={`${name}'s profile avatar`}
        >
          {getInitials(name)}
        </div>
      )}

      {online !== undefined && (
        <span
          className={`absolute bottom-0 right-0 ${dotMap[size]} rounded-full border-white dark:border-gray-900 ${
            online ? "bg-green-500" : "bg-gray-400"
          }`}
          aria-label={online ? "Online" : "Offline"}
          title={online ? "Online" : "Offline"}
        />
      )}
    </div>
  );
}
