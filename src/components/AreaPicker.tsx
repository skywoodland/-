"use client";

import { useEffect, useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { BottomSheet } from "@/components/ui";
import { guLabel, SIDO_ORDER, type AreaPick, type AreaSido } from "@/lib/areas";
import { cn } from "@/lib/utils";

const ALL = "전국";

/**
 * 커뮤니티 지역 고르기: 왼쪽 시·도, 오른쪽 '경기 전체' + 시·군·구 → 한 단계 더 들어가면 '파주 전체' + 동네
 * (기본 select는 휴대폰마다 글씨체가 달라 보여서 직접 그려요)
 */
export function AreaPicker({
  open,
  onClose,
  areas,
  value,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  areas: AreaSido[];
  value: AreaPick;
  onPick: (p: AreaPick) => void;
}) {
  const [sido, setSido] = useState<string>(value.sido ?? ALL);
  const [gu, setGu] = useState<string | null>(value.gu ?? null);

  // 열 때마다 지금 고른 지역에서 시작해요
  useEffect(() => {
    if (!open) return;
    setSido(value.sido ?? ALL);
    const cur = areas.find((a) => a.sido === value.sido)?.gus.find((g) => g.gu === value.gu);
    setGu(cur && cur.spots.length > 1 ? cur.gu : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pick = (p: AreaPick) => {
    onPick(p);
    onClose();
  };
  const tree = areas.find((a) => a.sido === sido);
  const guNode = gu ? tree?.gus.find((g) => g.gu === gu) : undefined;
  const isPicked = (p: AreaPick) => p.sido === value.sido && p.gu === value.gu && p.spot === value.spot;

  return (
    <BottomSheet open={open} onClose={onClose} title="지역 고르기">
      <div className="flex h-[62dvh] border-t border-line">
        {/* 시·도 */}
        <ul data-no-sheet-drag className="no-scrollbar w-[104px] shrink-0 overflow-y-auto bg-sand/70 py-1">
          {[ALL, ...SIDO_ORDER].map((s) => {
            const n = areas.find((a) => a.sido === s)?.count ?? 0;
            const on = s === sido;
            return (
              <li key={s}>
                <button
                  onClick={() => {
                    setSido(s);
                    setGu(null);
                  }}
                  className={cn(
                    "relative flex h-12 w-full items-center px-4 text-left text-[15px] transition",
                    on ? "bg-surface font-bold text-foreground" : "font-medium",
                    !on && (s === ALL || n > 0 ? "text-stone" : "text-stone/45"),
                  )}
                >
                  {on && <span className="absolute top-3 bottom-3 left-0 w-[3px] rounded-r-full bg-primary" aria-hidden />}
                  {s}
                </button>
              </li>
            );
          })}
        </ul>

        {/* 시·군·구 / 동네 */}
        <div data-no-sheet-drag className="no-scrollbar min-w-0 flex-1 overflow-y-auto px-4 pb-6">
          {sido === ALL ? (
            <Row label="전체 지역" strong picked={!value.sido} onClick={() => pick({})} />
          ) : guNode ? (
            <>
              <button
                onClick={() => setGu(null)}
                className="flex h-11 items-center gap-0.5 pt-1 text-[13px] font-semibold text-stone"
              >
                <ChevronLeft size={16} /> {sido}
              </button>
              <Row
                label={`${sido} ${guLabel(sido, guNode.gu)} 전체`}
                count={guNode.count}
                strong
                picked={isPicked({ sido, gu: guNode.gu })}
                onClick={() => pick({ sido, gu: guNode.gu })}
              />
              {guNode.spots.map((sp) => (
                <Row
                  key={sp.name}
                  label={sp.name}
                  count={sp.count}
                  picked={isPicked({ sido, gu: guNode.gu, spot: sp.name })}
                  onClick={() => pick({ sido, gu: guNode.gu, spot: sp.name })}
                />
              ))}
            </>
          ) : (
            <>
              <Row
                label={`${sido} 전체`}
                count={tree?.count ?? 0}
                strong
                picked={isPicked({ sido })}
                onClick={() => pick({ sido })}
              />
              {tree?.gus.map((g) => {
                const deeper = g.spots.length > 1;
                return (
                  <Row
                    key={g.gu}
                    label={guLabel(sido, g.gu)}
                    count={g.count}
                    more={deeper}
                    picked={value.sido === sido && value.gu === g.gu}
                    onClick={() => (deeper ? setGu(g.gu) : pick({ sido, gu: g.gu }))}
                  />
                );
              })}
              {!tree?.gus.length && <p className="py-10 text-center text-sm leading-relaxed text-stone">아직 {sido} 코스가 없어요.</p>}
            </>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}

function Row({
  label,
  count,
  strong,
  more,
  picked,
  onClick,
}: {
  label: string;
  count?: number;
  strong?: boolean;
  more?: boolean;
  picked?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex h-12 w-full items-center gap-2 border-b border-line text-left text-[15px]",
        strong ? "font-bold" : "font-medium",
        picked ? "text-primary" : "text-foreground",
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
      {typeof count === "number" && <span className="font-num text-[12px] font-normal text-stone">{count}</span>}
      <span className="ml-auto flex items-center text-stone">
        {picked && !more && <Check size={17} className="text-primary" />}
        {more && <ChevronRight size={17} />}
      </span>
    </button>
  );
}
