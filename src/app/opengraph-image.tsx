import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

// 링크 미리보기 그림 (카톡·문자·SNS). 빌드 때 한 번 그려 정적 파일로 나가요
export const alt = "맘대로 — 네 취향대로, 실패 없는 하루";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const FONT_DIR = join(process.cwd(), "node_modules/pretendard/dist/public/static");

export default async function OgImage() {
  const [bold, medium] = await Promise.all([
    readFile(join(FONT_DIR, "Pretendard-ExtraBold.otf")),
    readFile(join(FONT_DIR, "Pretendard-Medium.otf")),
  ]);
  const stops = [
    { x: 760, y: 420, n: "01" },
    { x: 880, y: 250, n: "02" },
    { x: 1010, y: 360, n: "03" },
    { x: 1090, y: 170, n: "04" },
  ];
  const path = stops.map((p, i) => `${i ? "L" : "M"}${p.x} ${p.y}`).join(" ");
  return new ImageResponse(
    (
      <div style={{ width: 1200, height: 630, display: "flex", position: "relative", background: "#FAF8F5", fontFamily: "Pretendard" }}>
        <svg width={1200} height={630} viewBox="0 0 1200 630" style={{ position: "absolute", left: 0, top: 0 }}>
          <path d={path} fill="none" stroke="#DDD7CD" strokeWidth={6} strokeDasharray="4 18" strokeLinecap="round" />
        </svg>
        {stops.map((p, i) => (
          <div
            key={p.n}
            style={{
              position: "absolute",
              left: p.x - 36,
              top: p.y - 36,
              width: 72,
              height: 72,
              borderRadius: 36,
              background: i === stops.length - 1 ? "#E85D3F" : "#FFFFFF",
              border: `2px solid ${i === stops.length - 1 ? "#E85D3F" : "#EAE6DF"}`,
              color: i === stops.length - 1 ? "#FFFFFF" : "#1E1D1B",
              fontSize: 26,
              fontWeight: 800,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {p.n}
          </div>
        ))}
        <div style={{ display: "flex", flexDirection: "column", padding: "110px 0 0 90px" }}>
          <div style={{ display: "flex", alignItems: "flex-end", fontSize: 120, fontWeight: 800, color: "#1E1D1B", letterSpacing: "-0.04em" }}>
            맘대로
            <div style={{ width: 26, height: 26, borderRadius: 13, background: "#E85D3F", margin: "0 0 26px 10px" }} />
          </div>
          <div style={{ marginTop: 28, fontSize: 44, fontWeight: 500, color: "#1E1D1B", letterSpacing: "-0.03em" }}>네 취향대로,</div>
          <div style={{ fontSize: 44, fontWeight: 500, color: "#1E1D1B", letterSpacing: "-0.03em" }}>실패 없는 하루를 만드는 길</div>
          <div style={{ marginTop: 40, fontSize: 28, fontWeight: 500, color: "#78736A" }}>AI 맞춤 하루 코스 · 다녀온 사람들의 인증 코스</div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Pretendard", data: bold, weight: 800, style: "normal" },
        { name: "Pretendard", data: medium, weight: 500, style: "normal" },
      ],
    },
  );
}
