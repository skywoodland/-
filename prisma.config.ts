import { defineConfig } from "prisma/config";

// Prisma CLI는 .env.local을 자동으로 읽지 않아서 직접 불러옵니다. (Vercel에서는 환경변수가 이미 있어요)
try {
  process.loadEnvFile(".env.local");
} catch {}

export default defineConfig({
  schema: "prisma/schema.prisma",
  // CLI(db push)는 DIRECT_URL(Supabase Session pooler)을 우선 사용. 앱은 DATABASE_URL(Transaction pooler)로 접속
  datasource: { url: process.env.DIRECT_URL || process.env.DATABASE_URL || "" },
});
