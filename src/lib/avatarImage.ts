"use client";

import { api } from "./api";

/** 정사각형으로 가운데를 잘라 줄인 JPEG (프로필 동그라미용) */
export async function squareJpeg(src: Blob | string, side: number, quality = 0.85): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    const blob = typeof src === "string" ? await (await fetch(src)).blob() : src;
    bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    throw new Error("이 사진 형식은 열 수 없어요. JPG나 PNG로 올려 주세요");
  }
  const s = Math.min(bitmap.width, bitmap.height);
  const out = Math.min(side, s);
  const canvas = document.createElement("canvas");
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(bitmap, (bitmap.width - s) / 2, (bitmap.height - s) / 2, s, s, 0, 0, out, out);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("사진을 변환하지 못했어요"))), "image/jpeg", quality),
  );
}

export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("사진을 읽지 못했어요"));
    r.readAsDataURL(b);
  });
}

/** S3 없이 저장할 때 쓰는 작은 DataURL (약 20~40KB) */
export async function tinyDataUrl(src: Blob | string) {
  return blobToDataUrl(await squareJpeg(src, 320, 0.8));
}

/**
 * 프로필 사진 올리기: 줄여서 S3에 바로 올리고 주소를 돌려줘요.
 * S3 설정이 아직 없으면 작은 DataURL로 대신 저장해요 (temporary=true).
 */
export async function uploadAvatarPhoto(file: File): Promise<{ url: string; temporary: boolean }> {
  if (!file.type.startsWith("image/")) throw new Error("사진 파일만 올릴 수 있어요");
  const blob = await squareJpeg(file, 640);
  let presigned: { uploadUrl: string; publicUrl: string };
  try {
    presigned = await api("/api/upload-url", "POST", { purpose: "avatar", contentType: "image/jpeg", size: blob.size });
  } catch (e) {
    if ((e as { code?: string }).code === "MISSING_KEYS") return { url: await tinyDataUrl(blob), temporary: true };
    throw e;
  }
  let res: Response;
  try {
    res = await fetch(presigned.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob });
  } catch {
    throw new Error(`사진 저장소(S3)에 연결하지 못했어요. 버킷 CORS에 ${window.location.origin} 이 들어 있는지 확인해 주세요`);
  }
  if (!res.ok) throw new Error(`사진을 올리지 못했어요 (S3 ${res.status})`);
  return { url: presigned.publicUrl, temporary: false };
}
