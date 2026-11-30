"use client";

import { Hash, Plus, X } from "lucide-react";
import type { StoredTag } from "@/lib/types";
import { cn } from "@/lib/utils";

/** 사진 위 태그 핀 (보기용). 누르면 말풍선으로 내용을 보여줘요 */
export function TagPin({
  tag,
  open,
  onToggle,
  onRemove,
}: {
  tag: StoredTag;
  open: boolean;
  onToggle: () => void;
  /** 작성 화면에서만: 태그 지우기 */
  onRemove?: () => void;
}) {
  const Icon = tag.kind === "menu" ? Plus : Hash;
  const below = tag.y < 45;
  return (
    <div className="absolute" style={{ left: `${tag.x}%`, top: `${tag.y}%` }} onClick={(e) => e.stopPropagation()}>
      <button
        aria-label={`${tag.kind === "menu" ? "메뉴" : "스팟"} 태그: ${tag.label}`}
        onClick={onToggle}
        className={cn(
          "flex h-7 max-w-36 -translate-x-1/2 -translate-y-1/2 items-center gap-0.5 rounded-full px-2 text-xs font-bold shadow-md ring-2 ring-white/70",
          tag.kind === "menu" ? "bg-white text-gray-900" : "bg-gray-900/80 text-white",
        )}
      >
        <Icon size={13} strokeWidth={3} className="shrink-0" />
        <span className="truncate">{onRemove ? tag.label : tag.kind === "menu" ? "메뉴" : "스팟"}</span>
      </button>
      {open && (
        <div
          className={cn("absolute z-10 w-44 animate-pop-in rounded-xl bg-white p-3 text-left shadow-xl", below ? "top-5" : "bottom-5")}
          style={tag.x > 60 ? { right: -16 } : tag.x < 40 ? { left: -16 } : { left: -88 }}
        >
          <p className="text-[11px] font-semibold text-primary">{tag.kind === "menu" ? "+ 메뉴 태그" : "# 스팟 태그"}</p>
          <p className="mt-0.5 text-sm font-bold break-words">{tag.label}</p>
          {onRemove && (
            <button onClick={onRemove} className="mt-2 flex items-center gap-1 text-xs text-red-500">
              <X size={12} /> 태그 지우기
            </button>
          )}
        </div>
      )}
    </div>
  );
}
