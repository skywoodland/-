"use client";

/* 개발용: 코스 지도 스타일 비교 페이지 (/dev/map-styles). 채택 후 삭제 예정 */

import { useEffect, useRef, useState } from "react";
import { KAKAO_JS_KEY, loadKakaoMaps } from "@/lib/kakaoMap";

type Stop = { name: string; emoji: string; time: string; y: number; x: number };

const COURSE: Stop[] = [
  { name: "성수 브런치", emoji: "🍳", time: "11:00", y: 37.5452, x: 127.0495 },
  { name: "서울숲 산책", emoji: "🌳", time: "12:30", y: 37.5436, x: 127.0385 },
  { name: "대림창고 카페", emoji: "☕", time: "14:30", y: 37.5404, x: 127.0475 },
  { name: "소품샵 골목", emoji: "🛍️", time: "16:00", y: 37.5468, x: 127.0575 },
  { name: "파스타 저녁", emoji: "🍝", time: "18:00", y: 37.5408, x: 127.0605 },
];

type Variant = {
  id: string;
  title: string;
  desc: string;
  tile: string; // 지도 타일 CSS filter
  bg: string;
  route: "solid" | "casing" | "dash" | "glow" | "gradient";
  pin: "num" | "emoji" | "chip" | "dot" | "bubble";
  arrows?: boolean;
};

const VARIANTS: Variant[] = [
  { id: "now", title: "0. 지금", desc: "기본 지도 + 파란 선 + 번호 핀", tile: "none", bg: "#eef3ea", route: "solid", pin: "num" },
  {
    id: "mono",
    title: "1. 미니멀 그레이",
    desc: "지도를 흑백으로 눌러 코스만 또렷하게. 흰 테두리 선 + 이름표 핀",
    tile: "grayscale(1) brightness(1.06) contrast(0.9)",
    bg: "#f3f4f6",
    route: "casing",
    pin: "num",
  },
  {
    id: "pastel",
    title: "2. 파스텔 감성",
    desc: "색을 빼고 살짝 따뜻하게. 이모지 원형 핀 + 점선",
    tile: "saturate(0.35) sepia(0.18) brightness(1.08)",
    bg: "#faf6ef",
    route: "dash",
    pin: "emoji",
  },
  {
    id: "blue",
    title: "3. 블루 톤",
    desc: "지도 전체를 브랜드 블루 톤으로. 경로는 진한 코발트",
    tile: "grayscale(1) sepia(0.6) hue-rotate(185deg) saturate(2.4) contrast(0.92)",
    bg: "#eef4ff",
    route: "casing",
    pin: "dot",
  },
  {
    id: "dark",
    title: "4. 다크 나이트",
    desc: "어두운 지도 + 빛나는 경로. 저녁·야경 코스에 어울림",
    tile: "invert(1) hue-rotate(180deg) brightness(0.9) contrast(0.85) saturate(0.4)",
    bg: "#1f2430",
    route: "glow",
    pin: "num",
  },
  {
    id: "grad",
    title: "5. 그라데이션 + 방향",
    desc: "출발→도착으로 진해지는 선과 진행 방향 화살표",
    tile: "grayscale(0.6) brightness(1.05)",
    bg: "#f3f4f6",
    route: "gradient",
    pin: "num",
    arrows: true,
  },
  {
    id: "chip",
    title: "6. 타임라인 칩",
    desc: "핀에 시간·이모지·이름을 함께. 핀만 봐도 일정이 읽힘",
    tile: "grayscale(1) brightness(1.08) contrast(0.85)",
    bg: "#f3f4f6",
    route: "casing",
    pin: "chip",
  },
  {
    id: "bubble",
    title: "7. 말풍선 핀",
    desc: "이모지 말풍선 + 번호 배지. 오늘의집·인스타 감성",
    tile: "saturate(0.55) brightness(1.06)",
    bg: "#f3f4f6",
    route: "dash",
    pin: "bubble",
  },
];

const BLUE = "#2563eb";
const BLUE_STRONG = "#1d4ed8";

export default function MapStylesPage() {
  return (
    <main className="mx-auto max-w-[430px] bg-white pb-16">
      <style>{CSS}</style>
      <h1 className="px-5 pt-6 text-xl font-bold">코스 지도 스타일 예시</h1>
      <p className="px-5 pt-1 text-sm text-gray-500">같은 성수동 코스를 7가지 방식으로 그렸어요.</p>
      {VARIANTS.map((v) => (
        <section key={v.id} className="mt-6">
          <div className="px-5 pb-2">
            <h2 className="font-bold">{v.title}</h2>
            <p className="text-xs text-gray-500">{v.desc}</p>
          </div>
          <DemoMap v={v} />
        </section>
      ))}
    </main>
  );
}

function DemoMap({ v }: { v: Variant }) {
  if (!KAKAO_JS_KEY) return <MockMap v={v} />;
  return <KakaoDemoMap v={v} />;
}

/* ---------- 키가 없을 때: 카카오 기본 지도 느낌의 가짜 바탕 + 같은 스타일 ---------- */
const W = 400, H = 240;
function project(p: { x: number; y: number }) {
  const xs = COURSE.map((c) => c.x), ys = COURSE.map((c) => c.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const s = 14500; // px / deg
  return { x: W / 2 + (p.x - cx) * s * Math.cos((cy * Math.PI) / 180), y: H / 2 + 14 - (p.y - cy) * s };
}

const BASE_TILE = (() => {
  const blocks: string[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let gx = 0; gx < 20; gx++)
    for (let gy = 0; gy < 12; gy++) {
      const x = gx * 21 + 3, y = gy * 21 + 3;
      if (x < 120 && y > 40 && y < 170) continue; // 공원 자리
      if (y > 196) continue; // 강
      if (rnd() < 0.55) blocks.push(`<rect x='${x + rnd() * 4}' y='${y + rnd() * 4}' width='${9 + rnd() * 7}' height='${8 + rnd() * 7}' rx='1.5' fill='%23e6e2da'/>`);
    }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${W} ${H}'>
<rect width='${W}' height='${H}' fill='%23f4f2ec'/>
<path d='M10 50 Q60 30 118 52 L124 168 Q70 182 8 160 Z' fill='%23cfe8c4'/>
<circle cx='60' cy='110' r='14' fill='%23b9dfef'/>
${blocks.join("")}
<path d='M-10 214 C 90 196 200 232 410 204 L410 250 L-10 250 Z' fill='%23aad3ee'/>
<path d='M0 36 H400 M0 92 H400 M0 150 H400 M150 0 V200 M228 0 V200 M300 0 V200 M360 0 V200' stroke='%23ffffff' stroke-width='5'/>
<path d='M0 188 C 120 176 220 204 400 182' stroke='%23fde7a6' stroke-width='9' fill='none'/>
<path d='M0 188 C 120 176 220 204 400 182' stroke='%23f7d77a' stroke-width='1' fill='none'/>
<path d='M262 0 L250 200' stroke='%23fde7a6' stroke-width='7'/>
<text x='40' y='72' font-size='9' fill='%23559a5b' font-family='sans-serif' font-weight='bold'>서울숲</text>
<text x='310' y='128' font-size='8' fill='%23999' font-family='sans-serif'>성수동2가</text>
<text x='160' y='228' font-size='9' fill='%236a9cc0' font-family='sans-serif'>한강</text>
<rect x='196' y='28' width='22' height='12' rx='6' fill='%2388c057'/><text x='200' y='37' font-size='7' fill='white' font-family='sans-serif'>뚝섬</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace(/\n/g, "").replace(/%23/g, "#"))}`;
})();

function MockMap({ v }: { v: Variant }) {
  const pts = COURSE.map(project);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const seg = (i: number) => `M${pts[i].x} ${pts[i].y} L${pts[i + 1].x} ${pts[i + 1].y}`;
  const gid = `g-${v.id}`;
  return (
    <div className={`ms-map msv-${v.id} relative aspect-[400/240] overflow-hidden`} style={{ background: v.bg, ["--tile" as string]: v.tile }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={BASE_TILE} alt="" className="absolute inset-0 h-full w-full" />
      <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full">
        <defs>
          <filter id={gid} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {v.route === "solid" && <path d={d} stroke={BLUE} strokeWidth={4} strokeOpacity={0.85} />}
          {v.route === "casing" && (
            <>
              <path d={d} stroke="#fff" strokeWidth={9} />
              <path d={d} stroke={v.id === "blue" ? BLUE_STRONG : BLUE} strokeWidth={5} />
            </>
          )}
          {v.route === "dash" && (
            <>
              <path d={d} stroke="#fff" strokeWidth={7} strokeOpacity={0.9} />
              <path d={d} stroke={BLUE} strokeWidth={3.5} strokeDasharray="2 7" />
            </>
          )}
          {v.route === "glow" && (
            <>
              <path d={d} stroke="#60a5fa" strokeWidth={10} filter={`url(#${gid})`} />
              <path d={d} stroke="#93c5fd" strokeWidth={5} strokeOpacity={0.5} />
              <path d={d} stroke="#eff6ff" strokeWidth={2.5} />
            </>
          )}
          {v.route === "gradient" &&
            pts.slice(0, -1).map((_, i) => {
              const t = i / (pts.length - 2);
              const c = [147, 197, 253].map((f, j) => Math.round(f + ([29, 78, 216][j] - f) * t));
              return (
                <g key={i}>
                  <path d={seg(i)} stroke="#fff" strokeWidth={9} />
                  <path d={seg(i)} stroke={`rgb(${c.join(",")})`} strokeWidth={5} />
                </g>
              );
            })}
        </g>
      </svg>
      {v.arrows &&
        pts.slice(0, -1).map((a, i) => {
          const b = pts[i + 1];
          const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
          return (
            <div key={i} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${((a.x + b.x) / 2 / W) * 100}%`, top: `${((a.y + b.y) / 2 / H) * 100}%` }}>
              <div className="ms-arrow" style={{ transform: `rotate(${deg}deg)` }}>➜</div>
            </div>
          );
        })}
      {pts.map((p, i) => (
        <div
          key={i}
          className={`absolute -translate-x-1/2 ${v.pin === "dot" ? "-translate-y-1/2" : "-translate-y-full"}`}
          style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%`, zIndex: 10 + i }}
          dangerouslySetInnerHTML={{ __html: pinHtml(v, COURSE[i], i) }}
        />
      ))}
    </div>
  );
}

function KakaoDemoMap({ v }: { v: Variant }) {
  const box = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadKakaoMaps()
      .then((kk) => {
        if (!alive || !box.current) return;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const k = kk as any;
        const path = COURSE.map((p) => new k.maps.LatLng(p.y, p.x));
        const m = new k.maps.Map(box.current, { center: path[0], level: 5, draggable: false, scrollwheel: false, disableDoubleClickZoom: true });
        m.setZoomable(false);
        const line = (pts: unknown[], o: Record<string, unknown>) =>
          new k.maps.Polyline({ map: m, path: pts, strokeOpacity: 1, strokeStyle: "solid", ...o });

        // 경로
        if (v.route === "solid") line(path, { strokeWeight: 4, strokeColor: BLUE, strokeOpacity: 0.85 });
        if (v.route === "casing") {
          line(path, { strokeWeight: 9, strokeColor: "#ffffff" });
          line(path, { strokeWeight: 5, strokeColor: v.id === "blue" ? BLUE_STRONG : BLUE });
        }
        if (v.route === "dash") {
          line(path, { strokeWeight: 7, strokeColor: "#ffffff", strokeOpacity: 0.9 });
          line(path, { strokeWeight: 4, strokeColor: BLUE, strokeStyle: "shortdash" });
        }
        if (v.route === "glow") {
          line(path, { strokeWeight: 14, strokeColor: "#60a5fa", strokeOpacity: 0.18 });
          line(path, { strokeWeight: 8, strokeColor: "#60a5fa", strokeOpacity: 0.35 });
          line(path, { strokeWeight: 3, strokeColor: "#dbeafe" });
        }
        if (v.route === "gradient") {
          const from = [147, 197, 253], to = [29, 78, 216];
          for (let i = 0; i < path.length - 1; i++) {
            const t = i / Math.max(1, path.length - 2);
            const c = from.map((f, j) => Math.round(f + (to[j] - f) * t));
            line([path[i], path[i + 1]], { strokeWeight: 9, strokeColor: "#ffffff" });
            line([path[i], path[i + 1]], { strokeWeight: 5, strokeColor: `rgb(${c.join(",")})` });
          }
        }
        // 진행 방향 화살표 (구간 가운데)
        if (v.arrows) {
          for (let i = 0; i < COURSE.length - 1; i++) {
            const a = COURSE[i], b = COURSE[i + 1];
            const deg = (Math.atan2(-(b.y - a.y), (b.x - a.x) * Math.cos((a.y * Math.PI) / 180)) * 180) / Math.PI;
            const el = document.createElement("div");
            el.className = "ms-arrow";
            el.style.transform = `rotate(${deg}deg)`;
            el.textContent = "➜";
            new k.maps.CustomOverlay({ map: m, position: new k.maps.LatLng((a.y + b.y) / 2, (a.x + b.x) / 2), content: el, zIndex: 5 });
          }
        }
        // 핀
        COURSE.forEach((p, i) => {
          const el = document.createElement("div");
          el.innerHTML = pinHtml(v, p, i);
          new k.maps.CustomOverlay({ map: m, position: path[i], content: el.firstElementChild, yAnchor: v.pin === "dot" ? 0.5 : 1, zIndex: 10 + i });
        });
        const bounds = new k.maps.LatLngBounds();
        path.forEach((ll: unknown) => bounds.extend(ll));
        m.setBounds(bounds, 56, 40, 24, 40);
      })
      .catch((e) => alive && setErr(String(e?.message ?? e)));
    return () => {
      alive = false;
    };
  }, [v]);

  return (
    <div className={`ms-map msv-${v.id} relative h-56 overflow-hidden`} style={{ background: v.bg, ["--tile" as string]: v.tile }}>
      <div ref={box} className="absolute inset-0" />
      {err && <p className="absolute inset-0 grid place-items-center text-xs text-red-500">{err}</p>}
    </div>
  );
}

function pinHtml(v: Variant, p: Stop, i: number) {
  const n = i + 1;
  switch (v.pin) {
    case "emoji":
      return `<div class="ms-col"><span class="ms-label">${p.name}</span><span class="ms-emoji">${p.emoji}<b>${n}</b></span></div>`;
    case "chip":
      return `<div class="ms-col"><span class="ms-chip"><b>${n}</b><em>${p.time}</em>${p.emoji} ${p.name}</span><span class="ms-tail"></span></div>`;
    case "dot":
      return `<div class="ms-dot-wrap"><span class="ms-dot">${n}</span><span class="ms-dot-label">${p.name}</span></div>`;
    case "bubble":
      return `<div class="ms-col"><span class="ms-bubble"><i>${p.emoji}</i><b>${n}</b></span><span class="ms-label ms-label-under">${p.name}</span></div>`;
    default:
      return `<div class="ms-col ${v.id === "dark" ? "ms-darkpin" : ""}"><span class="ms-label">${p.name}</span><span class="ms-num">${n}</span></div>`;
  }
}

const CSS = `
.ms-map img { filter: var(--tile); }
.ms-col { display:flex; flex-direction:column; align-items:center; pointer-events:none; }
.ms-label { max-width:92px; margin-bottom:3px; overflow:hidden; white-space:nowrap; text-overflow:ellipsis;
  border-radius:8px; background:#fff; padding:2px 7px; font-size:10px; font-weight:700; color:#111827;
  box-shadow:0 1px 4px rgba(0,0,0,.18); }
.ms-label-under { margin:3px 0 0; }
.ms-num { display:flex; width:28px; height:28px; align-items:center; justify-content:center; border-radius:999px;
  border:2.5px solid #fff; background:${BLUE}; color:#fff; font-size:12px; font-weight:800; box-shadow:0 2px 6px rgba(37,99,235,.45); }
.ms-darkpin .ms-label { background:rgba(17,24,39,.85); color:#e5e7eb; box-shadow:0 0 0 1px rgba(255,255,255,.08); }
.ms-darkpin .ms-num { background:#3b82f6; border-color:#1f2937; box-shadow:0 0 0 4px rgba(59,130,246,.3), 0 0 14px rgba(96,165,250,.8); }
.ms-emoji { position:relative; display:flex; width:36px; height:36px; align-items:center; justify-content:center;
  border-radius:999px; background:#fff; font-size:18px; border:2.5px solid ${BLUE}; box-shadow:0 3px 8px rgba(0,0,0,.18); }
.ms-emoji b, .ms-bubble b { position:absolute; top:-6px; right:-6px; display:flex; width:17px; height:17px; align-items:center; justify-content:center;
  border-radius:999px; background:${BLUE}; color:#fff; font-size:10px; font-weight:800; border:1.5px solid #fff; }
.ms-chip { display:flex; align-items:center; gap:4px; border-radius:999px; background:#fff; padding:3px 9px 3px 3px;
  font-size:10.5px; font-weight:700; color:#111827; white-space:nowrap; box-shadow:0 2px 8px rgba(0,0,0,.18); }
.ms-chip b { display:flex; width:19px; height:19px; align-items:center; justify-content:center; border-radius:999px; background:${BLUE}; color:#fff; font-size:10px; }
.ms-chip em { font-style:normal; color:${BLUE}; font-weight:800; }
.ms-tail { width:0; height:0; border-left:5px solid transparent; border-right:5px solid transparent; border-top:6px solid #fff; filter:drop-shadow(0 2px 1px rgba(0,0,0,.12)); }
.ms-dot-wrap { position:relative; pointer-events:none; }
.ms-dot { display:flex; width:22px; height:22px; align-items:center; justify-content:center; border-radius:999px;
  background:${BLUE_STRONG}; color:#fff; font-size:11px; font-weight:800; border:3px solid #fff; box-shadow:0 0 0 5px rgba(37,99,235,.18), 0 2px 6px rgba(0,0,0,.2); }
.ms-dot-label { position:absolute; left:26px; top:50%; transform:translateY(-50%); white-space:nowrap; font-size:11px; font-weight:800; color:#1e3a8a;
  text-shadow:0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff; }
.ms-bubble { position:relative; display:flex; width:40px; height:40px; align-items:center; justify-content:center; font-size:20px;
  border-radius:50% 50% 50% 0; transform:rotate(-45deg); background:#fff; border:2.5px solid ${BLUE}; box-shadow:0 3px 8px rgba(0,0,0,.2); }
.ms-bubble i { font-style:normal; transform:rotate(45deg); }
.ms-bubble b { top:-4px; right:auto; left:28px; transform:rotate(45deg); }
.ms-arrow { color:#fff; font-size:13px; font-weight:900; width:18px; height:18px; display:flex; align-items:center; justify-content:center;
  border-radius:999px; background:${BLUE_STRONG}; box-shadow:0 1px 3px rgba(0,0,0,.3); pointer-events:none; }
`;
