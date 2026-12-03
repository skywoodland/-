import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "맘대로 — 네 취향대로, 실패 없는 하루",
    short_name: "맘대로",
    description: "AI가 짜주는 취향 맞춤 하루 코스와 실제로 다녀온 사람들의 인증 코스",
    start_url: "/community",
    display: "standalone",
    background_color: "#FAF8F5",
    theme_color: "#FAF8F5",
    lang: "ko",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
