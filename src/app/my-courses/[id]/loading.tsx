import { Loader2 } from "lucide-react";

/** 코스 카드를 누르자마자 보여 주는 자리 (화면 코드를 받는 동안 목록이 그대로 멈춰 있지 않게) */
export default function Loading() {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="h-[220px] animate-pulse bg-sand" />
      <div className="flex flex-1 items-start justify-center pt-16">
        <Loader2 className="animate-spin text-gray-300" />
      </div>
    </div>
  );
}
