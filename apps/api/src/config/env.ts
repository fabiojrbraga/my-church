import { z } from 'zod'

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3333),
  HOST: z.string().default('0.0.0.0'),

  DATABASE_URL: z.string().min(1),

  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z.string().default('15m'),
  REFRESH_TOKEN_EXPIRES_IN: z.string().default('7d'),

  REDIS_URL: z.string().default('redis://localhost:6379'),

  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  // Storage
  STORAGE_PROVIDER: z.enum(['local', 'gcs', 's3', 'minio']).default('local'),
  STORAGE_BUCKET: z.string().optional(),
  GOOGLE_APPLICATION_CREDENTIALS: z.string().optional(),
  GCS_BUCKET: z.string().optional(),
  GCS_PUBLIC_BASE_URL: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_REGION: z.string().optional(),

  // Email
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),

  // Conciliacao / Tesouraria
  DESC_TO_IGNORE_IN_OFX: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_SYSTEM_PROMPT: z.string().optional(),
  OPENAI_MODEL: z.string().default('gpt-5.4-mini'),
  OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().default(20000),
  TREASURY_AI_MAX_ROWS: z.coerce.number().int().positive().default(20),
  TREASURY_AI_MAX_EXAMPLES: z.coerce.number().int().positive().default(4),
})

export function parseOfxIgnoredDescriptions(raw?: string): string[] {
  const value = raw?.trim()
  if (!value) return []

  if (value.startsWith('[')) {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim()).filter(Boolean)
      }
    } catch {
      return []
    }
  }

  return value
    .split('|')
    .map((item) => item.trim())
    .filter(Boolean)
}

const parsed = envSchema.safeParse(process.env)

if (!parsed.success) {
  console.error('❌ Variáveis de ambiente inválidas:')
  console.error(parsed.error.flatten().fieldErrors)
  process.exit(1)
}

export const env = parsed.data
