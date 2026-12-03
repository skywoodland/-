"use client";

import Link from "next/link";
import { useEffect } from "react";
import { cn } from "@/lib/utils";

/** 마지막으로 본 커뮤니티 (하단 [커뮤니티] 탭이 그쪽으로 열려요) */
export const COMMUNITY_MODE_KEY = "mamdaero:community-mode:v1";

export function lastCommunityPath(): string {
  try {
    return localStorage.getItem(COMMUNITY_MODE_KEY) === "office" ? "/community/office" : "/community";
  } catch {
    return "/community";
  }
}

/** 커뮤니티 머리의 [코스] [직장인 점심] 전환 */
export function CommunityTabs({ active }: { active: "course" | "office" }) {
  useEffect(() => {
    try {
      localStorage.setItem(COMMUNITY_MODE_KEY, active);
    } catch {}
  }, [active]);
  const tabs = [
    { key: "course", href: "/community", label: "코스" },
    { key: "office", href: "/community/office", label: "직장인 점심" },
  ] as const;
  return (
    <nav className="flex gap-5" aria-label="커뮤니티 종류">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          replace
          aria-current={active === t.key ? "page" : undefined}
          className={cn(
            "relative pb-1.5 text-[15px] font-bold tracking-[-0.02em] transition-colors",
            active === t.key ? "text-foreground" : "text-stone/60",
          )}
        >
          {t.label}
          {active === t.key && <span className="absolute inset-x-0 -bottom-px h-[2px] rounded-full bg-primary" aria-hidden />}
        </Link>
      ))}
    </nav>
  );
}
