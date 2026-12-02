/**
 * 인증 코스 '그림 지도' 프롬프트. 서버 전용.
 * 실제 좌표로 핀 위치(북쪽이 위)를 잡고, 장소 종류마다 작은 아이콘을 정해서,
 * 고른 스타일 견본 그림(public/route-art)을 '스타일 참고용'으로 함께 보내요.
 * 장소 이름·주소 같은 글자는 그림에 넣지 않아요 (AI가 한글을 잘못 그리기 쉬워서, 핀 번호만).
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { slotTypeOf } from "@/lib/itinerary";
import type { RouteArtStyle } from "@/lib/routeArt";
import type { EditorStop, Place } from "@/lib/types";

const STYLE_PROMPT: Record<RouteArtStyle, (n: number, friends: string) => string> = {
  vintage: () =>
    "A hand-drawn vintage paper city map illustration on aged cream parchment with subtle stains and folds. Fine sepia-brown ink street grid seen from directly above, small sketched trees and park areas, tiny ink-drawn icons. " +
    "Each location is marked by a numbered pin shaped like an old postage stamp with serrated edges, a sepia-toned numeral inside a circle, sitting on a small wooden cone pin with a soft shadow. " +
    "The route connects the pins in order with a red dashed line that follows the streets.",
  watercolor: () =>
    "A soft pastel watercolor illustration of a cozy Korean neighborhood seen from a high isometric angle, gentle hand-drawn ink outlines, small houses with tiled roofs, little cafes and shops, lush green trees, crosswalks, warm afternoon light. " +
    "Each location is marked by a round teardrop map pin in a soft pastel color (peach, butter yellow, pink, lilac) with a white circle and a brown numeral. " +
    "The route is a softly glowing golden-yellow dotted line winding along the streets between the pins in order.",
  clay: (_n, friends) =>
    "A cute 3D clay and plasticine miniature town diorama in isometric view, soft matte pastel colors (mint, peach, lavender, butter yellow), chubby rounded houses and shops with striped awnings, little rounded cars, round clay trees and bushes, soft studio lighting. " +
    "Each location is marked by a glossy coral-red teardrop pin with a white numeral. " +
    "The route is a thick, smooth coral-red clay path with small round nodes, connecting the pins in order. " +
    `${friends} walking happily along the clay path, one holding a takeaway coffee cup.`,
};

/** 장소 종류·카테고리 → 핀 옆에 그릴 작은 아이콘 */
function iconOf(p: Place): string {
  const c = `${p.category} ${p.name}`;
  const slot = slotTypeOf(p);
  if (slot === "BAR") return "a wine glass";
  if (slot === "CAFE") return /디저트|케이크|베이커리|제과|빵/.test(c) ? "a slice of cake" : "a steaming coffee cup";
  if (slot === "MEAL") {
    if (/국수|면|라멘|우동|칼국수|냉면|쌀국수/.test(c)) return "a steaming noodle bowl with chopsticks";
    if (/고기|구이|갈비|삼겹|스테이크|바베큐/.test(c)) return "a sizzling grill plate";
    if (/일식|초밥|스시|오마카세/.test(c)) return "a plate of sushi";
    if (/양식|파스타|피자|이탈리/.test(c)) return "a pasta plate";
    if (/베이커리|브런치/.test(c)) return "a croissant";
    if (/버거/.test(c)) return "a burger";
    return "a rice bowl with chopsticks";
  }
  if (/공원|숲|산책|정원|수목원/.test(c)) return "a small cluster of trees";
  if (/미술관|갤러리|전시|박물관/.test(c)) return "a small gallery building with a picture frame";
  if (/소품|편집|쇼핑|시장|백화점/.test(c)) return "a little shop with a striped awning";
  if (/서점|책/.test(c)) return "a stack of books";
  if (/영화|공연|극장/.test(c)) return "a film clapperboard";
  if (/공방|체험|클래스/.test(c)) return "a little pottery vase";
  if (/해변|해수욕장|바다/.test(c)) return "gentle sea waves";
  return "a small landmark building";
}

const where = (x: number, y: number) => {
  const h = x < 36 ? "left" : x > 64 ? "right" : "center";
  const v = y < 36 ? "upper" : y > 64 ? "lower" : "middle";
  return v === "middle" && h === "center" ? "center" : `${v} ${h}`.replace("middle ", "").replace(" center", "");
};

/**
 * 실제 좌표 → 그림 안 위치(%). 경도·위도를 대략 미터로 바꿔 모양이 찌그러지지 않게 4:5 세로 그림에 맞추고,
 * 가장자리 여백을 남겨요. 좌표가 없는 장소는 앞뒤 사이에 끼워 넣어요.
 */
export function pinLayout(stops: EditorStop[]): { x: number; y: number }[] {
  const pts = stops.map((s) => s.options[s.selected]).map((p) => (p.x && p.y ? { mx: p.x * 88, my: p.y * 111 } : null));
  const known = pts.filter((p): p is { mx: number; my: number } => !!p);
  if (known.length < 2) return stops.map((_, i) => ({ x: 25 + (50 * i) / Math.max(1, stops.length - 1), y: 25 + (50 * i) / Math.max(1, stops.length - 1) }));
  const minX = Math.min(...known.map((p) => p.mx));
  const maxX = Math.max(...known.map((p) => p.mx));
  const minY = Math.min(...known.map((p) => p.my));
  const maxY = Math.max(...known.map((p) => p.my));
  // 그림 비율 4:5, 핀은 가로 18~82%, 세로 16~84% 안쪽
  const W = 4, H = 5;
  const boxW = 0.64 * W, boxH = 0.68 * H;
  const scale = Math.min(boxW / Math.max(maxX - minX, 1e-6), boxH / Math.max(maxY - minY, 1e-6));
  const offX = (W - (maxX - minX) * scale) / 2;
  const offY = (H - (maxY - minY) * scale) / 2;
  const out = pts.map((p) => (p ? { x: ((offX + (p.mx - minX) * scale) / W) * 100, y: ((offY + (maxY - p.my) * scale) / H) * 100 } : null));
  // 좌표 없는 장소: 앞뒤 핀 사이
  return out.map((p, i) => {
    if (p) return { x: Math.round(p.x), y: Math.round(p.y) };
    const prev = out.slice(0, i).reverse().find(Boolean) ?? out.find(Boolean)!;
    const next = out.slice(i + 1).find(Boolean) ?? prev;
    return { x: Math.round((prev!.x + next!.x) / 2), y: Math.round((prev!.y + next!.y) / 2 + 6) };
  });
}

export function buildRouteArtPrompt(style: RouteArtStyle, stops: EditorStop[], opts: { friendAnimal?: string; groupSize: number }): string {
  const n = stops.length;
  const layout = pinLayout(stops);
  const count = Math.min(3, Math.max(1, opts.groupSize));
  const base = opts.friendAnimal ?? "capybara";
  const friends =
    count === 1
      ? `A tiny cute clay ${base} character`
      : `Tiny cute clay animal friends (a ${base} and ${count === 2 ? "a kitten" : "a kitten and a bunny"})`;
  const pins = stops
    .map((s, i) => {
      const p = s.options[s.selected];
      const { x, y } = layout[i];
      return `- Pin ${i + 1}: about ${x}% from the left and ${y}% from the top (${where(x, y)} area). Next to it draw ${iconOf(p)}.`;
    })
    .join("\n");

  return [
    "The attached image is a STYLE REFERENCE ONLY. Match its art style, color palette, line quality, texture, lighting and pin design closely,",
    "but do NOT copy its layout, its streets, its pin positions or its number of pins. Draw a brand-new map for the route below.",
    "",
    STYLE_PROMPT[style](n, friends),
    "",
    `Portrait 4:5 composition. Draw exactly ${n} pins, numbered 1 to ${n}, at these positions:`,
    pins,
    "",
    `The route line starts at pin 1 and visits the pins strictly in order 1 → ${n}, ending at pin ${n}. No branches and no extra pins.`,
    "Fill the rest of the scene naturally with streets, blocks, trees and small buildings so it feels like a real neighborhood walk.",
    `No text anywhere: no words, letters, street names, labels, captions, logos, signatures or watermarks. The only characters allowed are the numerals 1 to ${n} on the pins.`,
  ].join("\n");
}

/** 스타일 견본 그림 (스타일 참고용). 배포 서버에서 파일을 못 찾으면 사이트 주소로 받아 와요 */
export async function loadStyleReference(style: RouteArtStyle, origin: string): Promise<{ bytes: Uint8Array; mimeType: string } | undefined> {
  try {
    const bytes = await readFile(path.join(process.cwd(), "public", "route-art", `${style}.webp`));
    return { bytes, mimeType: "image/webp" };
  } catch {}
  try {
    const res = await fetch(`${origin}/route-art/${style}.webp`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) return { bytes: new Uint8Array(await res.arrayBuffer()), mimeType: "image/webp" };
  } catch {}
  return undefined; // 참고 그림 없이 글로만 그려요
}
