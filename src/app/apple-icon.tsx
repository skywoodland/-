import { ImageResponse } from "next/og";

// 아이폰 홈 화면 아이콘 (icon.svg와 같은 그림, 빌드 때 한 번 그려요)
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: 180, height: 180, display: "flex", background: "#FAF8F5" }}>
        <svg width={180} height={180} viewBox="0 0 64 64">
          <path
            d="M14 44 C20 30, 28 46, 34 32 S 46 20, 50 22"
            fill="none"
            stroke="#1E1D1B"
            strokeWidth={4.5}
            strokeLinecap="round"
            strokeDasharray="1 8.5"
          />
          <circle cx={14} cy={44} r={5.5} fill="#1E1D1B" />
          <circle cx={50} cy={21} r={8} fill="#E85D3F" />
          <circle cx={50} cy={21} r={3} fill="#FAF8F5" />
        </svg>
      </div>
    ),
    size,
  );
}
