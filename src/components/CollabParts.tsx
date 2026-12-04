"use client";

/**
 * 함께 보는 코스 (2026-12-04): 장소별 동의·반대 투표 줄 + 공유 설정·함께 보는 사람·활동 창.
 * 커뮤니티 상세(공유 링크로 연 화면)와 코스 편집 화면이 함께 써요.
 */
import { useState } from "react";
import { Bell, Check, Eye, Link2, LogOut, MessageCircle, PencilLine, ThumbsDown, ThumbsUp, UserMinus, Users } from "lucide-react";
import { BottomSheet, Switch } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { CollabActivity, CollabState, CollabVotes } from "@/lib/types";

type Vote = CollabVotes[string];
const EMPTY: Vote = { up: 0, down: 0, mine: 0, upBy: [], downBy: [] };

function names(list: string[]) {
  if (!list.length) return "";
  return list.length > 2 ? `${list.slice(0, 2).join("·")} 외 ${list.length - 2}명` : list.join("·");
}

/** 장소 하나의 👍 동의 · 👎 반대 (다시 누르면 취소) */
export function VoteRow({
  vote,
  onVote,
  busy,
  className,
}: {
  vote?: Vote;
  onVote: (value: 1 | -1 | 0) => void;
  busy?: boolean;
  className?: string;
}) {
  const v = vote ?? EMPTY;
  const who = [v.upBy.length ? `${names(v.upBy)} 동의` : "", v.downBy.length ? `${names(v.downBy)} 반대` : ""].filter(Boolean).join(" · ");
  return (
    <div className={cn("flex items-center gap-1.5", className)} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        disabled={busy}
        aria-pressed={v.mine === 1}
        onClick={() => onVote(v.mine === 1 ? 0 : 1)}
        className={cn(
          "flex h-9 items-center gap-1 rounded-full border px-3 text-[12.5px] font-semibold transition disabled:opacity-60",
          v.mine === 1 ? "border-sage-ink/30 bg-sage text-sage-ink" : "border-line bg-surface text-stone",
        )}
      >
        <ThumbsUp size={14} fill={v.mine === 1 ? "currentColor" : "none"} /> 동의 <span className="font-num">{v.up}</span>
      </button>
      <button
        type="button"
        disabled={busy}
        aria-pressed={v.mine === -1}
        onClick={() => onVote(v.mine === -1 ? 0 : -1)}
        className={cn(
          "flex h-9 items-center gap-1 rounded-full border px-3 text-[12.5px] font-semibold transition disabled:opacity-60",
          v.mine === -1 ? "border-primary/30 bg-primary-soft text-primary" : "border-line bg-surface text-stone",
        )}
      >
        <ThumbsDown size={14} fill={v.mine === -1 ? "currentColor" : "none"} /> 반대 <span className="font-num">{v.down}</span>
      </button>
      {who && <span className="min-w-0 flex-1 truncate text-[11.5px] text-stone">{who}</span>}
    </div>
  );
}

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "방금";
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}

const ACT_ICON: Record<CollabActivity["type"], string> = { join: "👋", edit: "✏️", vote: "🗳️" };

/**
 * 함께 보기 창: (주인) 링크 권한·투표 받기·사람 내보내기, (모두) 알림 받기·활동 목록·링크 보내기, (함께 보는 사람) 나가기
 */
export function CollabSheet({
  open,
  onClose,
  state,
  onChange,
  onCopyLink,
  onKakao,
  onLeave,
}: {
  open: boolean;
  onClose: () => void;
  state: CollabState | null;
  onChange: (patch: { linkRole?: "view" | "edit"; allowVotes?: boolean; notify?: boolean; removeUserId?: string }) => Promise<void>;
  onCopyLink: () => void;
  onKakao: () => void;
  onLeave?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (patch: Parameters<typeof onChange>[0]) => {
    if (busy) return;
    setBusy(true);
    try {
      await onChange(patch);
    } finally {
      setBusy(false);
    }
  };
  const owner = state?.myRole === "owner";
  const others = state?.members.filter((m) => m.role !== "owner") ?? [];

  return (
    <BottomSheet open={open} onClose={onClose} title="👥 함께 보기 · 공유 설정">
      {!state ? (
        <p className="px-5 py-10 text-center text-sm text-stone">불러오는 중이에요…</p>
      ) : !state.ready ? (
        <p className="px-5 pt-2 pb-8 text-center text-sm leading-relaxed text-stone">
          함께 편집·투표·알림은 준비 중이에요.
          <br />
          지금은 링크를 받은 사람이 코스를 보고 [복사해서 담기]로 가져갈 수 있어요.
        </p>
      ) : (
        <div className="flex flex-col gap-5 px-5 pb-6">
          {/* 링크 권한 */}
          <section>
            <h3 className="text-[13px] font-bold text-stone">공유 링크를 받은 사람은</h3>
            {owner ? (
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    ["view", Eye, "보기·투표만", "코스를 보고 장소마다 동의·반대"],
                    ["edit", PencilLine, "함께 편집", "장소·시간·순서를 같이 고쳐요"],
                  ] as const
                ).map(([k, Icon, label, sub]) => (
                  <button
                    key={k}
                    disabled={busy}
                    onClick={() => state.linkRole !== k && run({ linkRole: k })}
                    aria-pressed={state.linkRole === k}
                    className={cn(
                      "rounded-2xl border p-3 text-left transition",
                      state.linkRole === k ? "border-primary bg-primary-soft/60" : "border-line bg-surface",
                    )}
                  >
                    <span className={cn("flex items-center gap-1.5 text-[14px] font-bold", state.linkRole === k && "text-primary")}>
                      <Icon size={16} /> {label}
                      {state.linkRole === k && <Check size={15} className="ml-auto" strokeWidth={2.6} />}
                    </span>
                    <span className="mt-1 block text-[11.5px] leading-snug text-stone">{sub}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2 rounded-2xl bg-sand px-3.5 py-3 text-[13px] text-gray-700">
                {state.linkRole === "edit" ? "✏️ 함께 편집할 수 있어요. 고치면 모두에게 바로 보여요" : "👀 보기와 투표만 할 수 있어요 (편집은 코스 주인만)"}
              </p>
            )}
            {owner && (
              <label className="mt-3 flex items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
                <span className="flex-1">
                  <span className="block text-[14px] font-semibold">장소마다 동의·반대 받기</span>
                  <span className="block text-[11.5px] text-stone">연인·친구가 마음에 드는 곳, 바꾸고 싶은 곳을 골라요</span>
                </span>
                <Switch checked={state.allowVotes} onChange={(v) => run({ allowVotes: v })} label="투표 받기" />
              </label>
            )}
            <div className="mt-3 flex gap-2">
              <button onClick={onKakao} className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#FEE500] text-[13.5px] font-bold text-[#191919]">
                <MessageCircle size={16} fill="currentColor" /> 카카오톡으로 보내기
              </button>
              <button onClick={onCopyLink} className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl border border-line bg-surface text-[13.5px] font-bold">
                <Link2 size={16} /> 링크 복사
              </button>
            </div>
          </section>

          {/* 알림 */}
          <label className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-3">
            <Bell size={18} className="shrink-0 text-stone" />
            <span className="flex-1">
              <span className="block text-[14px] font-semibold">알림 받기</span>
              <span className="block text-[11.5px] text-stone">누가 고치거나 투표하면 [내 코스]에 빨간 점으로 알려 줘요</span>
            </span>
            <Switch checked={state.notify} onChange={(v) => run({ notify: v })} label="알림 받기" />
          </label>

          {/* 함께 보는 사람 */}
          <section>
            <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-stone">
              <Users size={14} /> 함께 보는 사람 <span className="font-num">{state.members.length}</span>
            </h3>
            <ul className="mt-2 flex flex-col divide-y divide-line rounded-2xl border border-line bg-surface">
              {state.members.map((m) => (
                <li key={m.userId} className="flex min-h-12 items-center gap-2 px-3.5 py-2">
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{m.nickname}</span>
                  <span className="rounded-full bg-sand px-2 py-0.5 text-[11px] font-semibold text-stone">
                    {m.role === "owner" ? "만든 사람" : m.role === "edit" ? "편집" : "보기·투표"}
                  </span>
                  {owner && m.role !== "owner" && (
                    <button
                      aria-label={`${m.nickname} 내보내기`}
                      disabled={busy}
                      onClick={() => run({ removeUserId: m.userId })}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-stone active:bg-sand"
                    >
                      <UserMinus size={16} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {others.length === 0 && (
              <p className="mt-2 text-[12px] text-stone">아직 함께 보는 사람이 없어요. 링크를 받은 사람이 [함께 보기]를 누르면 여기에 보여요.</p>
            )}
          </section>

          {/* 활동 */}
          <section>
            <h3 className="text-[13px] font-bold text-stone">최근 활동</h3>
            {state.activity.length === 0 ? (
              <p className="mt-2 text-[12px] text-stone">아직 활동이 없어요.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-1.5">
                {state.activity.map((a) => (
                  <li key={a.id} className={cn("flex items-start gap-2 rounded-xl px-3 py-2 text-[13px]", a.unread ? "bg-primary-soft/60" : "bg-sand/60")}>
                    <span aria-hidden>{ACT_ICON[a.type]}</span>
                    <span className="min-w-0 flex-1">
                      <b className="font-semibold">{a.nickname}</b> {a.text}
                    </span>
                    <span className="shrink-0 text-[11px] text-stone">{ago(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {onLeave && (
            <button onClick={onLeave} className="flex h-11 items-center justify-center gap-1.5 text-[13px] font-semibold text-stone">
              <LogOut size={15} /> 함께 보기에서 나가기
            </button>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
