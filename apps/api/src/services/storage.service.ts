import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { Storage } from '@google-cloud/storage'
import { env } from '../config/env.js'
import { AppError } from '../shared/errors.js'

export const ALLOWED_UPLOAD_FOLDERS = [
  'events/covers',
  'events/gallery',
  'branding',
  'pix',
  'members',
  'ministries',
] as const

export type UploadFolder = (typeof ALLOWED_UPLOAD_FOLDERS)[number]

export const MAX_IMAGE_FILE_SIZE = 5 * 1024 * 1024

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
}

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
}

const SAFE_KEY_PATTERN = /^[a-z0-9/_-]+\.(jpg|jpeg|png|webp|gif|avif)$/i
const LOCAL_UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads')
const API_UPLOAD_FILE_PREFIX = '/api/v1/uploads/files/'
const API_UPLOAD_FILE_QUERY_PREFIX = '/api/v1/uploads/file?key='

let cachedGcsClient: Storage | null = null

function getGcsClient() {
  if (!cachedGcsClient) {
    cachedGcsClient = new Storage(
      env.GOOGLE_APPLICATION_CREDENTIALS
        ? { keyFilename: env.GOOGLE_APPLICATION_CREDENTIALS }
        : undefined,
    )
  }

  return cachedGcsClient
}

function shouldUseGcs() {
  if (env.STORAGE_PROVIDER === 'gcs') {
    if (!env.GCS_BUCKET) {
      throw new AppError('GCS_BUCKET nao configurado no ambiente', 500, 'STORAGE_CONFIG_ERROR')
    }
    return true
  }

  return Boolean(env.GCS_BUCKET)
}

export function isValidUploadFolder(folder: string): folder is UploadFolder {
  return (ALLOWED_UPLOAD_FOLDERS as readonly string[]).includes(folder)
}

export function validateStorageKey(rawKey: string) {
  const key = rawKey.trim().replace(/^\/+/, '')

  if (!key || key.includes('..') || key.includes('\\') || !SAFE_KEY_PATTERN.test(key)) {
    return null
  }

  const hasAllowedPrefix = ALLOWED_UPLOAD_FOLDERS.some((folder) => key.startsWith(`${folder}/`))
  return hasAllowedPrefix ? key : null
}

function extractKeyFromUrl(url: string | null | undefined): string | null {
  if (!url) return null

  if (url.startsWith(API_UPLOAD_FILE_QUERY_PREFIX) || url.startsWith('/api/v1/uploads/file?')) {
    try {
      const parsed = new URL(url, 'http://localhost')
      const rawKey = parsed.searchParams.get('key')
      return rawKey ? validateStorageKey(rawKey) : null
    } catch {
      return null
    }
  }

  if (url.startsWith(API_UPLOAD_FILE_PREFIX)) {
    try {
      return validateStorageKey(decodeURIComponent(url.slice(API_UPLOAD_FILE_PREFIX.length)))
    } catch {
      return validateStorageKey(url.slice(API_UPLOAD_FILE_PREFIX.length))
    }
  }

  const publicBase = env.GCS_PUBLIC_BASE_URL?.replace(/\/+$/, '')
  if (publicBase && url.startsWith(`${publicBase}/`)) {
    return validateStorageKey(url.slice(publicBase.length + 1))
  }

  return null
}

function buildPublicFileUrl(key: string) {
  const publicBase = env.GCS_PUBLIC_BASE_URL?.replace(/\/+$/, '')
  if (publicBase) {
    return `${publicBase}/${key}`
  }

  return `${API_UPLOAD_FILE_QUERY_PREFIX}${encodeURIComponent(key)}`
}

export function normalizeStoredImageUrl(url: string | null | undefined): string | null {
  if (!url) return null

  if (url.startsWith(API_UPLOAD_FILE_PREFIX)) {
    const key = extractKeyFromUrl(url)
    if (key) {
      return buildPublicFileUrl(key)
    }
  }

  return url
}

export async function uploadImage(input: {
  folder: UploadFolder
  buffer: Buffer
  mimeType: string
}) {
  const ext = MIME_TO_EXT[input.mimeType.toLowerCase()]
  if (!ext) {
    throw new AppError(
      'Formato de imagem nao suportado. Use JPG, PNG, WebP, GIF ou AVIF.',
      400,
      'INVALID_IMAGE_TYPE',
    )
  }

  if (input.buffer.byteLength === 0) {
    throw new AppError('Arquivo de imagem vazio.', 400, 'EMPTY_FILE')
  }

  if (input.buffer.byteLength > MAX_IMAGE_FILE_SIZE) {
    throw new AppError('A imagem excede o limite de 5 MB.', 413, 'FILE_TOO_LARGE')
  }

  const key = `${input.folder}/${randomUUID()}${ext}`

  if (shouldUseGcs()) {
    const bucket = getGcsClient().bucket(env.GCS_BUCKET!)
    const file = bucket.file(key)

    await file.save(input.buffer, {
      resumable: false,
      contentType: input.mimeType,
      metadata: {
        cacheControl: 'public, max-age=31536000, immutable',
      },
    })
  } else {
    const targetPath = path.resolve(LOCAL_UPLOADS_ROOT, key)
    if (!targetPath.startsWith(LOCAL_UPLOADS_ROOT + path.sep)) {
      throw new AppError('Caminho de upload invalido.', 400, 'INVALID_UPLOAD_PATH')
    }

    await fs.promises.mkdir(path.dirname(targetPath), { recursive: true })
    await fs.promises.writeFile(targetPath, input.buffer)
  }

  return {
    key,
    url: buildPublicFileUrl(key),
    contentType: input.mimeType,
    size: input.buffer.byteLength,
  }
}

export async function getImageFile(
  rawKey: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const key = validateStorageKey(rawKey)
  if (!key) return null

  const ext = path.extname(key).toLowerCase()
  const fallbackContentType = EXT_TO_MIME[ext] ?? 'application/octet-stream'

  if (shouldUseGcs()) {
    const bucket = getGcsClient().bucket(env.GCS_BUCKET!)
    const file = bucket.file(key)

    try {
      const [buffer] = await file.download()
      const [metadata] = await file.getMetadata().catch(() => [{ contentType: undefined }])
      const contentType =
        typeof metadata?.contentType === 'string' && metadata.contentType
          ? metadata.contentType
          : fallbackContentType

      return { buffer, contentType }
    } catch (error) {
      const statusCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? Number((error as { code?: unknown }).code)
          : undefined

      if (statusCode === 404) return null
      throw error
    }
  }

  const targetPath = path.resolve(LOCAL_UPLOADS_ROOT, key)
  if (!targetPath.startsWith(LOCAL_UPLOADS_ROOT + path.sep)) {
    return null
  }

  try {
    const buffer = await fs.promises.readFile(targetPath)
    return {
      buffer,
      contentType: fallbackContentType,
    }
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'ENOENT'
    ) {
      return null
    }
    throw error
  }
}

export async function deleteImageByUrl(url: string | null | undefined): Promise<void> {
  const key = extractKeyFromUrl(url)
  if (!key) return

  try {
    if (shouldUseGcs()) {
      const bucket = getGcsClient().bucket(env.GCS_BUCKET!)
      await bucket.file(key).delete({ ignoreNotFound: true })
      return
    }

    const targetPath = path.resolve(LOCAL_UPLOADS_ROOT, key)
    if (targetPath.startsWith(LOCAL_UPLOADS_ROOT + path.sep)) {
      await fs.promises.rm(targetPath, { force: true })
    }
  } catch {
    // Best-effort cleanup: ignore storage errors so DB operations stay reliable
  }
}
