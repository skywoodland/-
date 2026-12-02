"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { nicknameRuleError, NICKNAME_MAX } from "@/lib/nickname";
import { cn } from "@/lib/utils";

export type NickCheck = { state: "idle" | "checking" | "ok" | "bad"; message: string };

/** 입력할 때마다(0.35초 멈추면) 규칙 + 서버 중복 확인 */
export function useNicknameCheck(value: string, current?: string | null): NickCheck {
  const v = value.trim();
  const ruleErr = v ? nicknameRuleError(v) : null;
  const [remote, setRemote] = useState<{ value: string; ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!v || ruleErr || v === current) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/nickname/check?value=${encodeURIComponent(v)}`, { signal: ctrl.signal });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) setRemote({ value: v, ok: false, message: d.error || "중복 확인에 실패했어요" });
        else setRemote({ value: v, ok: !!d.available, message: d.available ? "사용할 수 있는 닉네임이에요" : d.reason });
      } catch {
        if (!ctrl.signal.aborted) setRemote({ value: v, ok: false, message: "중복 확인에 실패했어요. 잠시 뒤 다시 입력해 주세요" });
      }
    }, 350);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [v, ruleErr, current]);

  if (!v) return { state: "idle", message: "한글·영어·숫자·-·_ 만, 2~12자" };
  if (ruleErr) return { state: "bad", message: ruleErr };
  if (v === current) return { state: "ok", message: "지금 쓰고 있는 닉네임이에요" };
  if (!remote || remote.value !== v) return { state: "checking", message: "중복 확인 중…" };
  return { state: remote.ok ? "ok" : "bad", message: remote.message };
}

export function NicknameInput({
  value,
  onChange,
  check,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  check: NickCheck;
  autoFocus?: boolean;
}) {
  return (
    <div>
      <div className="relative">
        <input
          value={value}
          maxLength={NICKNAME_MAX}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          placeholder="닉네임"
          className={cn(
            "h-12 w-full rounded-2xl border border-line bg-surface pr-10 pl-4 text-[15px] outline-none focus:ring-2",
            check.state === "bad" ? "ring-2 ring-red-400" : "focus:ring-primary",
          )}
        />
        <span className="absolute top-1/2 right-3 -translate-y-1/2">
          {check.state === "checking" && <Loader2 size={18} className="animate-spin text-gray-400" />}
          {check.state === "ok" && <Check size={18} className="text-primary" />}
        </span>
      </div>
      <p
        className={cn(
          "mt-2 text-xs",
          check.state === "bad" ? "text-red-500" : check.state === "ok" ? "text-primary" : "text-gray-400",
        )}
      >
        {check.message}
      </p>
    </div>
  );
}
