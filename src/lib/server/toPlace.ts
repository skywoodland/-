/**
 * 카카오 실제 매장(KakaoPlace) → 화면용 Place 변환. 서버 전용.
 */
import type { Place } from "@/lib/types";
import type { AiSummary } from "./ai";
import type { Bucket, KakaoPlace } from "./kakao";

/** 카테고리 → 목업 사진용 이모지 */
export function emojiOf(cat: string, bucket: Bucket): string {
  const rules: [RegExp, string][] = [
    [/베이커리|제과|빵/, "🥐"],
    [/디저트|케이크|아이스크림/, "🍰"],
    [/카페|커피|차$|찻집|티/, "☕"],
    [/와인/, "🍷"],
    [/맥주|호프|펍/, "🍺"],
    [/칵테일|바$|술집|이자카야|포장마차|주점/, "🍶"],
    [/일식|초밥|스시|라멘|돈까스/, "🍣"],
    [/양식|파스타|이탈리|피자|스테이크/, "🍝"],
    [/중식|중국/, "🥟"],
    [/고기|육류|삼겹|갈비|한우/, "🥩"],
    [/국밥|탕|찌개|해장/, "🍲"],
    [/회|해산물|조개|생선/, "🐟"],
    [/분식|떡볶이|김밥/, "🍢"],
    [/국수|냉면|칼국수|면/, "🍜"],
    [/버거|햄버거/, "🍔"],
    [/한식|한정식|백반/, "🍚"],
    [/공원|숲|산책|정원/, "🌳"],
    [/미술관|갤러리|전시/, "🖼️"],
    [/박물관|기념관|문화유적|고궁/, "🏛️"],
    [/사찰|절/, "⛩️"],
    [/해수욕장|해변|바다/, "🌊"],
    [/공방|체험|클래스/, "🧴"],
    [/사진|스튜디오/, "📸"],
    [/쇼핑|소품|편집숍|시장|백화점/, "🛍️"],
    [/서점|책/, "📚"],
    [/영화/, "🎬"],
  ];
  for (const [re, e] of rules) if (re.test(cat)) return e;
  return bucket === "food" ? "🍽️" : bucket === "cafe" ? "☕" : "📍";
}

/**
 * 분류 마지막 단계. 체인 가게는 마지막 단계가 상표('보난자커피', '옥된장')라서, 이름에 그 상표가 들어 있으면 한 단계 위('커피전문점', '한식')를 써요
 */
export function shortCategory(categoryName: string, name: string) {
  const segs = categoryName.split(">").map((s) => s.trim()).filter(Boolean);
  const last = segs[segs.length - 1] ?? categoryName;
  if (segs.length > 1 && name.replace(/\s/g, "").includes(last.replace(/\s/g, ""))) return segs[segs.length - 2];
  return last || categoryName;
}

function hueOf(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** 카카오 실제 데이터 → 화면용 Place. 이름·좌표·주소·링크는 전부 카카오 값만 씁니다. */
export function toPlace(k: KakaoPlace, s?: AiSummary, bestTime?: string): Place {
  const shortCat = shortCategory(k.categoryName, k.name);
  const area = k.address.split(" ").slice(0, 2).join(" ");
  return {
    id: `kakao-${k.id}`,
    name: k.name,
    category: shortCat,
    emoji: emojiOf(k.categoryName, k.bucket),
    hue: hueOf(k.id),
    summary: [
      s?.menu?.trim() || `${shortCat} 매장이에요`,
      s?.strength?.trim() || "코스 동선에 잘 맞는 곳이에요",
      s?.tip?.trim() || "방문 전 영업시간을 한 번 더 확인해 주세요",
    ],
    menuTags: [],
    spotTags: [],
    real: true,
    kind: k.bucket,
    slotType: k.slot,
    address: k.address,
    phone: k.phone || undefined,
    x: k.x,
    y: k.y,
    url: k.url,
    naverUrl: `https://map.naver.com/p/search/${encodeURIComponent(`${area} ${k.name}`)}`,
    bestTime,
    reason: s?.reason?.trim().slice(0, 120) || undefined,
  };
}

