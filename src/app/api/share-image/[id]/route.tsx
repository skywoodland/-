import { ImageResponse } from "next/og";
import { db } from "@/lib/server/db";
import { validShareToken } from "@/lib/server/share";
import { pinLayout } from "@/lib/server/routeArt";
import type { EditorStop } from "@/lib/types";

export const runtime = "nodejs";

const W = 800;
const H = 800;
// 카톡 카드 그림 색 (앱 화면이 아닌 외부 이미지라 값으로 둬요)
const PAPER = "#F7F3EC";
const ROAD = "#E7E0D4";
const ROUTE = "#E4572E";

/**
 * 카카오톡 공유 카드 그림: 코스 동선(번호 핀 + 점선)만 그린 정사각형 그림.
 * 게시된 코스이거나 공유 링크 서명(?s=)이 맞을 때만 그려요. 글자는 숫자만 (한글 글꼴 없이도 깨지지 않게)
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = new URL(req.url).searchParams.get("s");
  const course = await db().course.findUnique({ where: { id }, select: { isPublic: true, spots: true } }).catch(() => null);
  if (!course || (!course.isPublic && !validShareToken(id, s))) return new Response("Not found", { status: 404 });

  const stops = (Array.isArray(course.spots) ? course.spots : []) as unknown as EditorStop[];
  // 그림 지도와 같은 배치 계산(4:5)을 정사각형에 맞게 세로만 살짝 눌러 써요
  const pts = pinLayout(stops).map((p) => ({ x: (p.x / 100) * W, y: 60 + (p.y / 100) * (H - 120) }));
  const path = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");

  return new ImageResponse(
    (
      <div style={{ width: W, height: H, display: "flex", position: "relative", background: PAPER }}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", left: 0, top: 0 }}>
          {[160, 330, 520, 690].map((y) => (
            <line key={`h${y}`} x1={0} y1={y} x2={W} y2={y - 40} stroke={ROAD} strokeWidth={14} />
          ))}
          {[140, 380, 610].map((x) => (
            <line key={`v${x}`} x1={x} y1={0} x2={x + 50} y2={H} stroke={ROAD} strokeWidth={14} />
          ))}
          <path d={path} fill="none" stroke={ROUTE} strokeWidth={9} strokeDasharray="18 14" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {pts.map((p, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: p.x - 34,
              top: p.y - 34,
              width: 68,
              height: 68,
              borderRadius: 34,
              background: ROUTE,
              border: "6px solid white",
              boxShadow: "0 6px 16px rgba(0,0,0,0.18)",
              color: "white",
              fontSize: 32,
              fontWeight: 700,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {String(i + 1)}
          </div>
        ))}
      </div>
    ),
    { width: W, height: H, headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
