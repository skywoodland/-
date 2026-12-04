"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { LayoutGrid } from "lucide-react";
import { SubHeader } from "@/components/ui";
import { GamesSheet } from "@/components/games/common";
import { CapsuleGame } from "@/components/games/CapsuleGame";
import { WheelGame } from "@/components/games/WheelGame";
import { WorldCupGame } from "@/components/games/WorldCupGame";
import { LadderGame } from "@/components/games/LadderGame";
import { SlotGame } from "@/components/games/SlotGame";
import { gameOf } from "@/lib/games";

/** 결정장애 해결 미니 게임 (직장인 점심 [🎲 오늘 뭐 먹지?]) — 로그인 없이 할 수 있어요 */
export default function GamePage() {
  const { game } = useParams<{ game: string }>();
  const g = gameOf(game);
  const [hub, setHub] = useState(false);
  return (
    <div className="min-h-dvh">
      <SubHeader
        title={g ? `${g.emoji} ${g.title}` : "미니 게임"}
        right={
          <button onClick={() => setHub(true)} aria-label="다른 게임" className="flex h-10 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-stone active:bg-sand">
            <LayoutGrid size={16} /> 다른 게임
          </button>
        }
      />
      {g?.id === "capsule" && <CapsuleGame />}
      {g?.id === "wheel" && <WheelGame />}
      {g?.id === "worldcup" && <WorldCupGame />}
      {g?.id === "ladder" && <LadderGame />}
      {g?.id === "slot" && <SlotGame />}
      {!g && (
        <div className="px-8 py-20 text-center">
          <p className="text-4xl">🎲</p>
          <p className="mt-3 text-[15px] font-bold">없는 게임이에요</p>
          <button onClick={() => setHub(true)} className="mt-5 h-11 rounded-full bg-primary px-5 text-sm font-bold text-white">
            게임 고르기
          </button>
        </div>
      )}
      <GamesSheet open={hub} onClose={() => setHub(false)} />
    </div>
  );
}
