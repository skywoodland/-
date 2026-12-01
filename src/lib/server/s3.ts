/**
 * AWS S3 사진 업로드 (Presigned URL). 파일은 서버를 거치지 않고 브라우저가 S3로 바로 올려요.
 */
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const UPLOAD_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export function missingS3Env(): string[] {
  return ["AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "S3_BUCKET"].filter((k) => !process.env[k]);
}

let client: S3Client | null = null;
function s3() {
  if (!client) {
    client = new S3Client({
      region: process.env.AWS_REGION?.trim(),
      credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID!.trim(), secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!.trim() },
      // 최신 SDK는 Presigned URL에 빈 파일 기준 체크섬(x-amz-checksum-crc32)을 넣어서 실제 업로드가 거부돼요 → 필요할 때만 계산
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      // 테스트용 가짜 S3 (배포에서는 비워 두세요)
      ...(process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true } : {}),
    });
  }
  return client;
}

/** 업로드된 파일을 화면에서 볼 주소 (CloudFront를 쓰면 S3_PUBLIC_BASE_URL로 바꿀 수 있어요) */
export function publicBase() {
  const custom = process.env.S3_PUBLIC_BASE_URL?.replace(/\/+$/, "");
  if (custom) return custom;
  if (process.env.S3_ENDPOINT) return `${process.env.S3_ENDPOINT.replace(/\/+$/, "")}/${process.env.S3_BUCKET}`;
  return `https://${process.env.S3_BUCKET}.s3.${process.env.AWS_REGION}.amazonaws.com`;
}

export async function presignUpload(key: string, contentType: string, size: number) {
  const cmd = new PutObjectCommand({
    Bucket: process.env.S3_BUCKET?.trim(),
    Key: key,
    ContentType: contentType,
    // 서명에 크기를 넣어서, 다른 크기 파일은 S3가 거부해요
    ContentLength: size,
    CacheControl: "public, max-age=31536000, immutable",
  });
  const uploadUrl = await getSignedUrl(s3(), cmd, { expiresIn: 300 });
  return { uploadUrl, publicUrl: `${publicBase()}/${key}` };
}

/** 이 회원이 올린 사진 주소인지 확인 (남의 사진·외부 주소 저장 방지) */
export function isOwnUploadUrl(url: unknown, userId: string): url is string {
  if (typeof url !== "string") return false;
  const prefix = `${publicBase()}/uploads/${userId}/`;
  return url.startsWith(prefix) && /^[\w\-./]+$/.test(url.slice(prefix.length));
}

/** 서버가 만든 파일(AI 아바타 등)을 S3에 바로 저장하고 공개 주소를 돌려줘요 */
export async function putObject(key: string, body: Uint8Array, contentType: string) {
  await s3().send(
    new PutObjectCommand({
      Bucket: process.env.S3_BUCKET?.trim(),
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );
  return `${publicBase()}/${key}`;
}
