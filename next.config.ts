import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 개발 모드 'N' 표시가 모바일 하단 바를 가려서 끕니다.
  devIndicators: false,
  // 그림 지도 API가 스타일 견본 그림(public/route-art)을 서버에서 읽을 수 있게 함께 배포해요
  outputFileTracingIncludes: {
    "/api/courses/[id]/route-art": ["./public/route-art/**"],
  },
};

export default nextConfig;
