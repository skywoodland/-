import { cn } from "@/lib/utils";

/** 취향 프로필 동그라미: 사진·AI 아바타가 있으면 그림, 없으면 이모지 */
export function ProfileAvatar({
  emoji,
  url,
  className,
  alt = "",
}: {
  emoji: string;
  url?: string;
  /** 크기·배경·글자 크기 (예: "h-16 w-16 text-3xl bg-gray-100") */
  className?: string;
  alt?: string;
}) {
  return (
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full", className)}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={alt} className="h-full w-full object-cover" />
      ) : (
        emoji
      )}
    </span>
  );
}
