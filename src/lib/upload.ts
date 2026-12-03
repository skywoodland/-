"use client";

import { api } from "./api";

const MAX_SIDE = 1600;

/**
 * 사진을 줄여서(긴 변 1600px, JPEG) S3에 바로 올리고 공개 주소를 돌려줘요.
 * 다시 그리면서 사진 속 위치 정보(EXIF)도 빠져요.
 */
export async function uploadPhoto(file: File, courseId: string): Promise<string> {
  return upload(file, { courseId });
}

/** 직장인 점심 추천 사진 */
export async function uploadOfficePhoto(file: File): Promise<string> {
  return upload(file, { purpose: "office" });
}

async function upload(file: File, target: { courseId: string } | { purpose: "office" }): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("사진 파일만 올릴 수 있어요");
  const blob = await shrink(file);
  const { uploadUrl, publicUrl } = await api<{ uploadUrl: string; publicUrl: string }>("/api/upload-url", "POST", {
    ...target,
    contentType: "image/jpeg",
    size: blob.size,
  });
  let res: Response;
  try {
    res = await fetch(uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob });
  } catch {
    const host = new URL(uploadUrl).host;
    throw new Error(
      `사진 저장소(S3)에 연결하지 못했어요. 버킷 CORS에 ${window.location.origin} 이 들어 있는지, AWS_REGION이 버킷 리전과 같은지 확인해 주세요 (업로드 주소: ${host})`,
    );
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const code = body.match(/<Code>([^<]+)<\/Code>/)?.[1];
    throw new Error(`사진을 올리지 못했어요 (S3 ${res.status}${code ? ` ${code}` : ""})`);
  }
  return publicUrl;
}

async function shrink(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("이 사진 형식은 열 수 없어요. JPG나 PNG로 올려 주세요");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("사진을 변환하지 못했어요"))), "image/jpeg", 0.85),
  );
}
