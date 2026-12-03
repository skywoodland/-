import type { Metadata } from "next";
import { db } from "@/lib/server/db";
import type { EditorStop } from "@/lib/types";

/**
 * 공개 코스 링크를 카톡·문자로 보냈을 때 보이는 미리보기 (제목·동선·사진).
 * 비공개 코스는 서명 링크(?s=)라도 여기서는 내용을 드러내지 않고 기본 미리보기를 써요.
 */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!process.env.DATABASE_URL) return {};
  const c = await db()
    .course.findUnique({ where: { id }, select: { title: true, region: true, spots: true, isPublic: true, isVerified: true, coverPhotoUrl: true, source: true } })
    .catch(() => null);
  if (!c?.isPublic) return {};
  const stops = (Array.isArray(c.spots) ? c.spots : []) as unknown as EditorStop[];
  const names = stops
    .map((s) => s.options?.[s.selected]?.name)
    .filter(Boolean)
    .slice(0, 4);
  const title = `${c.title} — 맘대로`;
  const description = `${c.source === "official" ? "맘대로 에디터 추천 코스 · " : c.isVerified ? "🏅 다녀온 인증 코스 · " : ""}${c.region} · ${stops.length}곳${names.length ? ` | ${names.join(" → ")}` : ""}`;
  const image = c.coverPhotoUrl ?? `/api/share-image/${id}`;
  return {
    title,
    description,
    openGraph: { type: "article", title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default function CourseLayout({ children }: { children: React.ReactNode }) {
  return children;
}
