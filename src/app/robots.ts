import type { MetadataRoute } from "next";

// 커뮤니티(공개 코스)만 검색에 열고, 개인 화면·API·개발용 화면은 막아요
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/community"],
      disallow: ["/api/", "/my-courses", "/account", "/profile", "/onboarding", "/auth-error", "/dev"],
    },
  };
}
