import type { BookingProvider } from "./types";

/** 숙소 예약처 (작성자가 골라서 링크를 달아요) */
export const BOOKING_PROVIDERS: { id: BookingProvider; label: string; hosts: string[]; example: string }[] = [
  { id: "yeogi", label: "여기어때", hosts: ["yeogi.com", "goodchoice.kr"], example: "https://www.yeogi.com/..." },
  { id: "yanolja", label: "야놀자", hosts: ["yanolja.com"], example: "https://www.yanolja.com/..." },
  { id: "naver", label: "네이버 예약", hosts: ["booking.naver.com", "naver.me", "map.naver.com", "m.place.naver.com"], example: "https://booking.naver.com/..." },
];

/** 카카오 카테고리로 숙소인지 판단 */
export function isLodging(category: string | undefined) {
  return !!category && /숙박|호텔|모텔|펜션|게스트하우스|리조트|민박|한옥스테이|글램핑|캠핑장|스테이/.test(category);
}

/** 고른 예약처의 주소가 맞는지 (https + 도메인 일치) */
export function validBookingUrl(provider: BookingProvider, url: string) {
  const p = BOOKING_PROVIDERS.find((x) => x.id === provider);
  if (!p) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && p.hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}
