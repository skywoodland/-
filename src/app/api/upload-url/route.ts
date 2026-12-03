import { NextResponse } from "next/server";
import { db } from "@/lib/server/db";
import { MAX_UPLOAD_BYTES, UPLOAD_TYPES, missingS3Env, presignUpload } from "@/lib/server/s3";
import { jsonError, withUser } from "@/lib/server/session";
import { readJson } from "@/lib/server/validate";

export const runtime = "nodejs";

/**
 * POST /api/upload-url  { courseId, contentType, size }   — 코스 인증 사진
 * POST /api/upload-url  { purpose: "avatar", contentType, size } — 프로필 사진
 * → { uploadUrl (5분 유효, PUT), publicUrl }
 */
export const POST = withUser(async (user, _ctx, req) => {
  const miss = missingS3Env();
  if (miss.length) return jsonError(500, `서버에 ${miss.join(", ")}이(가) 설정되지 않아서 사진을 올릴 수 없어요`, "MISSING_KEYS");
  const b = await readJson(req, 4096);
  const contentType = String(b?.contentType ?? "");
  const size = Number(b?.size);
  const courseId = String(b?.courseId ?? "");
  const ext = UPLOAD_TYPES[contentType];
  if (!ext) return jsonError(400, "JPG, PNG, WEBP 사진만 올릴 수 있어요");
  if (!Number.isInteger(size) || size <= 0 || size > MAX_UPLOAD_BYTES) return jsonError(400, "사진은 8MB 이하만 올릴 수 있어요");
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  if (b?.purpose === "avatar") {
    return NextResponse.json(await presignUpload(`uploads/${user.id}/avatars/${name}`, contentType, size));
  }
  // 직장인 점심 추천 사진
  if (b?.purpose === "office") {
    return NextResponse.json(await presignUpload(`uploads/${user.id}/office/${name}`, contentType, size));
  }
  const own = await db().course.findFirst({ where: { id: courseId, userId: user.id }, select: { id: true } });
  if (!own) return jsonError(404, "코스를 찾을 수 없어요");
  const key = `uploads/${user.id}/${courseId}/${name}`;
  return NextResponse.json(await presignUpload(key, contentType, size));
});
