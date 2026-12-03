"use client";

import { api } from "./api";

export interface Spot {
  /** 코스 지역·동네 이름 (600m 안 지하철역 우선, 예: 성수역 / 성수동) */
  name: string;
  /** 동네 이름 (예: 성수동) */
  dong: string;
  /** 100m 단위로 줄인 좌표 */
  x: number;
  y: number;
  /** 위치 오차(m) */
  accuracy: number;
}

/** 위치 찾기 실패 (화면에 그대로 보여 줄 문구) */
export class GeoError extends Error {
  constructor(
    message: string,
    public code: "unsupported" | "denied" | "failed",
  ) {
    super(message);
  }
}

/** 브라우저 위치 (권한을 묻고, 8초 안에 못 찾으면 실패) */
function position(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation || !window.isSecureContext) {
      reject(new GeoError("이 브라우저에서는 위치를 찾을 수 없어요. [직접 입력]으로 골라 주세요", "unsupported"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      (e) =>
        reject(
          e.code === e.PERMISSION_DENIED
            ? new GeoError("위치 권한이 꺼져 있어요. 브라우저 설정에서 이 사이트의 위치 권한을 켜 주세요", "denied")
            : new GeoError("지금 위치를 찾지 못했어요. 잠시 뒤 다시 눌러 주세요", "failed"),
        ),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 120000 },
    );
  });
}

/** 내 위치 → 동네 이름 (로그인 필요, 좌표는 100m 단위로만 서버에 보내요) */
export async function findMySpot(): Promise<Spot> {
  const p = await position();
  const x = Math.round(p.coords.longitude * 1000) / 1000;
  const y = Math.round(p.coords.latitude * 1000) / 1000;
  const r = await api<{ name: string; dong: string; x: number; y: number }>(`/api/regions/here?x=${x}&y=${y}`);
  return { ...r, accuracy: Math.round(p.coords.accuracy || 0) };
}

/** 오차가 이보다 크면 "정확하지 않을 수 있어요" 안내 */
export const LOOSE_ACCURACY_M = 1000;
