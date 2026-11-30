"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check } from "lucide-react";
import { PROFILE_EMOJIS, TASTE_CARDS } from "@/lib/mock";
import type { TasteProfile } from "@/lib/types";
import { BottomSheet } from "./ui";
import { cn } from "@/lib/utils";

export function ProfileEditSheet({
  open,
  profile,
  onClose,
  onSave,
  onDelete,
}: {
  open: boolean;
  profile: TasteProfile | null; // null = 새 프로필
  onClose: () => void;
  onSave: (p: TasteProfile) => void | Promise<void>;
  onDelete?: (id: string) => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => void | Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const [emoji, setEmoji] = useState("🙂");
  const [name, setName] = useState("");
  const [cards, setCards] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setEmoji(profile?.emoji ?? PROFILE_EMOJIS[5]);
    setName(profile?.name ?? "");
    setCards(profile?.tasteCardIds ?? []);
  }, [open, profile]);

  const toggleCard = (id: string) =>
    setCards((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const valid = name.trim().length > 0 && cards.length > 0;

  return (
    <BottomSheet open={open} onClose={onClose} title={profile ? "프로필 편집" : "새 취향 프로필"}>
      <div className="px-5 pb-5">
        <div className="flex flex-col items-center">
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-primary-soft text-4xl">{emoji}</span>
        </div>

        <p className="mt-5 mb-2 text-sm font-semibold">이모지</p>
        <div className="no-scrollbar -mx-5 flex gap-2 overflow-x-auto px-5">
          {PROFILE_EMOJIS.map((e) => (
            <button
              key={e}
              onClick={() => setEmoji(e)}
              className={cn(
                "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl",
                emoji === e ? "bg-primary-soft ring-2 ring-primary" : "bg-gray-100",
              )}
            >
              {e}
            </button>
          ))}
        </div>

        <p className="mt-5 mb-2 text-sm font-semibold">이름</p>
        <input
          value={name}
          maxLength={10}
          onChange={(e) => setName(e.target.value)}
          placeholder="예: 연인이랑, 부모님과"
          className="h-12 w-full rounded-xl bg-gray-100 px-4 text-[15px] outline-none focus:ring-2 focus:ring-primary"
        />

        <p className="mt-5 mb-2 text-sm font-semibold">
          취향 카드 <span className="font-normal text-gray-400">· 여러 개 고를 수 있어요</span>
        </p>
        <div className="grid grid-cols-3 gap-2">
          {TASTE_CARDS.map((t) => {
            const on = cards.includes(t.id);
            return (
              <button
                key={t.id}
                onClick={() => toggleCard(t.id)}
                className={cn(
                  "relative flex flex-col items-center gap-1 rounded-xl border px-1 py-3 text-xs font-medium",
                  on ? "border-primary bg-primary-soft text-primary" : "border-gray-200 text-gray-700",
                )}
              >
                {on && <Check size={14} className="absolute top-1.5 right-1.5" />}
                <span className="text-2xl">{t.emoji}</span>
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          disabled={!valid || busy}
          onClick={() => run(() => onSave({ id: profile?.id ?? "", emoji, name: name.trim(), tasteCardIds: cards }))}
          className="mt-6 h-13 w-full rounded-xl bg-primary py-3.5 font-bold text-white disabled:bg-gray-200 disabled:text-gray-400"
        >
          {busy ? "저장하는 중…" : profile ? "저장하기" : "프로필 만들기"}
        </button>
        {profile && onDelete && (
          <button disabled={busy} onClick={() => run(() => onDelete(profile.id))} className="mt-2 w-full py-2 text-sm text-gray-400 underline">
            이 프로필 삭제
          </button>
        )}
      </div>
    </BottomSheet>
  );
}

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
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-100 text-xl">{p.emoji}</span>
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
