import { defineConfig } from "prisma/config";

// Prisma CLI는 .env.local을 자동으로 읽지 않아서 직접 불러옵니다. (Vercel에서는 환경변수가 이미 있어요)
try {
  process.loadEnvFile(".env.local");
} catch {}

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: { url: process.env.DATABASE_URL ?? "" },
});
