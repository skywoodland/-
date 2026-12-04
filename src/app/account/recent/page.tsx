"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { SubHeader } from "@/components/ui";
import { RecentViewRow } from "@/components/RecentViewRow";
import { dayLabel, useRecentViews, type RecentView } from "@/lib/recentViews";
import { cn } from "@/lib/utils";

type Kind = "all" | "course" | "office";

/** 최근 본 커뮤니티 글 히스토리 (이 기기에만 기억, 날짜별) */
export default function RecentViewsPage() {
  const { list, remove, clear } = useRecentViews();
  const [kind, setKind] = useState<Kind>("all");
  const [confirm, setConfirm] = useState(false);

  const groups = useMemo(() => {
    const out: { day: string; items: RecentView[] }[] = [];
    for (const v of list ?? []) {
      if (kind !== "all" && v.kind !== kind) continue;
      const day = dayLabel(v.at);
      const last = out[out.length - 1];
      if (last?.day === day) last.items.push(v);
      else out.push({ day, items: [v] });
    }
    return out;
  }, [list, kind]);

  return (
    <div>
      <SubHeader
        title="최근 본 글"
        right={
          list && list.length > 0 ? (
            <button
              onClick={() => (confirm ? (clear(), setConfirm(false)) : setConfirm(true))}
              onBlur={() => setConfirm(false)}
              className={cn("h-9 rounded-full px-3 text-[13px] font-semibold", confirm ? "bg-primary text-white" : "text-stone")}
            >
              {confirm ? "모두 지울까요?" : "전체 지우기"}
            </button>
          ) : undefined
        }
      />
      {list === null ? null : list.length === 0 ? (
        <div className="flex flex-col items-center px-8 py-20 text-center">
          <p className="text-4xl">🕘</p>
          <p className="mt-3 text-[15px] font-bold">아직 본 글이 없어요</p>
          <p className="mt-1 text-[13px] leading-relaxed text-stone">커뮤니티에서 코스나 직장인 추천 글을 열면 여기에 차례로 남아요</p>
          <Link href="/community" className="mt-5 flex h-11 items-center rounded-full bg-primary px-5 text-sm font-bold text-white active:bg-primary-strong">
            커뮤니티 둘러보기
          </Link>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2 px-5 pt-4">
            <div className="flex rounded-full bg-sand p-1 text-[13px] font-semibold">
              {(
                [
                  ["all", "전체"],
                  ["course", "코스"],
                  ["office", "직장인"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setKind(k)}
                  aria-pressed={kind === k}
                  className={cn("rounded-full px-3 py-1.5 transition", kind === k ? "bg-surface text-foreground shadow-sm" : "text-stone")}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="ml-auto text-[12px] text-stone">이 기기에만 저장돼요</p>
          </div>
          {groups.length === 0 ? (
            <p className="py-20 text-center text-sm text-stone">이 종류로 본 글이 없어요</p>
          ) : (
            <div className="flex flex-col gap-5 px-4 pt-4 pb-10">
              {groups.map((g) => (
                <section key={g.day}>
                  <h2 className="mb-1 flex items-center gap-2 px-1 text-[13px] font-bold text-stone">
                    <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
                    {g.day}
                  </h2>
                  <ul className="card divide-y divide-line px-3">
                    {g.items.map((v) => (
                      <li key={v.key}>
                        <RecentViewRow v={v} onRemove={() => remove(v.key)} />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
