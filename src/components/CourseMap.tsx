"use client";

import { useEffect, useRef, useState } from "react";
import { KAKAO_JS_KEY, loadKakaoMaps } from "@/lib/kakaoMap";
import { RouteMap } from "./ui";
import { cn } from "@/lib/utils";

export interface MapPoint {
  name: string;
  emoji: string;
  /** 경도 */
  x?: number;
  /** 위도 */
  y?: number;
}

/**
 * 코스 동선 지도. 카카오맵 SDK가 준비되면 실제 지도, 아니면(키 없음·로드 실패·좌표 없음) SVG 미리보기.
 * points 가 바뀌면(예비안 교체·순서 변경) 핀과 선을 바로 다시 그립니다.
 */
export function CourseMap({ points, className }: { points: MapPoint[]; className?: string }) {
  const hasGeo = points.length > 0 && points.every((p) => typeof p.x === "number" && typeof p.y === "number");
  const [failed, setFailed] = useState(false);
  if (!KAKAO_JS_KEY || !hasGeo || failed) return <RouteMap points={points} className={className} />;
  return <KakaoCourseMap points={points} className={className} onFail={() => setFailed(true)} />;
}

function KakaoCourseMap({ points, className, onFail }: { points: MapPoint[]; className?: string; onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<kakao.maps.Map | null>(null);
  const drawn = useRef<{ setMap: (m: null) => void }[]>([]);
  const [ready, setReady] = useState(false);

  // 1) 지도 생성 (한 번)
  useEffect(() => {
    let alive = true;
    loadKakaoMaps()
      .then((k) => {
        if (!alive || !box.current) return;
        map.current = new k.maps.Map(box.current, {
          center: new k.maps.LatLng(points[0].y!, points[0].x!),
          level: 5,
          draggable: false, // 페이지 스크롤과 겹치지 않게 고정 지도
          scrollwheel: false,
          disableDoubleClickZoom: true,
        });
        map.current.setZoomable(false);
        setReady(true);
      })
      .catch((e) => {
        console.warn("[CourseMap]", e?.message ?? e);
        if (alive) onFail();
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2) 핀·동선 그리기 (points 바뀔 때마다)
  const key = points.map((p) => `${p.x},${p.y},${p.name}`).join("|");
  useEffect(() => {
    const k = window.kakao;
    const m = map.current;
    if (!ready || !k || !m) return;
    drawn.current.forEach((o) => o.setMap(null));
    drawn.current = [];

    const color = getComputedStyle(document.documentElement).getPropertyValue("--primary").trim() || "#e85d3f";
    const path = points.map((p) => new k.maps.LatLng(p.y!, p.x!));
    const bounds = new k.maps.LatLngBounds();
    path.forEach((ll) => bounds.extend(ll));

    drawn.current.push(
      new k.maps.Polyline({ map: m, path, strokeWeight: 7, strokeColor: "#ffffff", strokeOpacity: 0.9, strokeStyle: "solid" }),
      new k.maps.Polyline({ map: m, path, strokeWeight: 3.5, strokeColor: color, strokeOpacity: 0.95, strokeStyle: "shortdash" }),
    );
    points.forEach((p, i) => {
      const el = document.createElement("div");
      el.className = "mdr-pin";
      el.innerHTML = `<span class="mdr-pin-label"></span><span class="mdr-pin-num">${i + 1}</span>`;
      (el.firstChild as HTMLElement).textContent = p.name; // 이름은 textContent로 (XSS 방지)
      drawn.current.push(new k.maps.CustomOverlay({ map: m, position: path[i], content: el, yAnchor: 1, zIndex: 10 + i }));
    });

    if (path.length === 1) {
      m.setCenter(path[0]);
      m.setLevel(4);
    } else {
      m.setBounds(bounds, 56, 40, 24, 40);
    }
    // points 배열은 렌더마다 새로 만들어지므로 내용(key)이 바뀔 때만 다시 그립니다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, key]);

  return (
    <div className={cn("mdr-map relative h-48 overflow-hidden bg-[#f4efe6]", className)}>
      <div ref={box} className="absolute inset-0" />
      {!ready && <div className="absolute inset-0 animate-pulse bg-sand" />}
    </div>
  );
}
