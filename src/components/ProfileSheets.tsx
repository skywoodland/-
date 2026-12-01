"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import type { TasteProfile } from "@/lib/types";
import { BottomSheet } from "./ui";
import { ProfileAvatar } from "./ProfileAvatar";

export function ReorderSheet({
  open,
  profiles,
  onClose,
  onSave,
}: {
  open: boolean;
  profiles: TasteProfile[];
  onClose: () => void;
  onSave: (p: TasteProfile[]) => void | Promise<void>;
}) {
  const [list, setList] = useState(profiles);
  useEffect(() => {
    if (open) setList(profiles);
  }, [open, profiles]);

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
  };

  return (
    <BottomSheet open={open} onClose={onClose} title="프로필 순서 바꾸기">
      <ul className="px-5">
        {list.map((p, i) => (
          <li key={p.id} className="flex items-center gap-3 border-b border-gray-50 py-3">
            <ProfileAvatar emoji={p.emoji} url={p.avatarUrl} className="h-10 w-10 bg-gray-100 text-xl" />
            <span className="flex-1 font-medium">{p.name}</span>
            <button aria-label="위로" disabled={i === 0} onClick={() => move(i, -1)} className="rounded-full p-2 text-gray-500 disabled:opacity-25">
              <ArrowUp size={18} />
            </button>
            <button
              aria-label="아래로"
              disabled={i === list.length - 1}
              onClick={() => move(i, 1)}
              className="rounded-full p-2 text-gray-500 disabled:opacity-25"
            >
              <ArrowDown size={18} />
            </button>
          </li>
        ))}
      </ul>
      <div className="px-5 pt-4 pb-5">
        <button onClick={() => onSave(list)} className="w-full rounded-xl bg-primary py-3.5 font-bold text-white">
          완료
        </button>
      </div>
    </BottomSheet>
  );
}
