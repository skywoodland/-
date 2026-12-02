"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

const REASONS: Record<string, string> = {
  Configuration: "서버 설정 문제로 로그인하지 못했어요. AUTH_SECRET, 카카오·네이버 키, DATABASE_URL을 확인해 주세요.",
  AccessDenied: "로그인을 취소했거나 권한 동의가 필요해요.",
  Verification: "로그인 링크가 만료됐어요. 다시 시도해 주세요.",
  OAuthCallbackError: "카카오/네이버에서 돌아오는 중 문제가 생겼어요. Redirect URI 설정을 확인해 주세요.",
};

function Body() {
  const code = useSearchParams().get("error") ?? "";
  return (
    <div className="flex min-h-[80dvh] flex-col items-center justify-center px-8 text-center">
      <p className="text-5xl">😥</p>
      <h1 className="mt-4 text-xl font-bold">로그인하지 못했어요</h1>
      <p className="mt-2 text-sm leading-relaxed text-gray-500">{REASONS[code] ?? "잠시 뒤 다시 시도해 주세요."}</p>
      {code && <p className="mt-1 text-xs text-gray-400">오류 코드: {code}</p>}
      <Link href="/community" className="mt-6 flex h-12 w-full items-center justify-center rounded-2xl bg-primary font-bold text-white">
        커뮤니티로 돌아가기
      </Link>
    </div>
  );
}

export default function AuthErrorPage() {
  return (
    <Suspense>
      <Body />
    </Suspense>
  );
}
