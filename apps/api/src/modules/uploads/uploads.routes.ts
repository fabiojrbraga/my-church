import { FastifyInstance, FastifyReply } from 'fastify'
import { z } from 'zod'
import {
  ALLOWED_UPLOAD_FOLDERS,
  getImageFile,
  isValidUploadFolder,
  MAX_IMAGE_FILE_SIZE,
  uploadImage,
  type UploadFolder,
} from '../../services/storage.service.js'
import { AppError } from '../../shared/errors.js'

const uploadQuerySchema = z.object({
  folder: z.string().trim().optional(),
})

const fileQuerySchema = z.object({
  key: z.string().trim().min(1),
})

function resolveFolder(candidate?: string): UploadFolder {
  if (!candidate) return 'events/covers'
  if (!isValidUploadFolder(candidate)) {
    throw new AppError(
      `Pasta de upload invalida. Valores permitidos: ${ALLOWED_UPLOAD_FOLDERS.join(', ')}`,
      400,
      'INVALID_UPLOAD_FOLDER',
    )
  }
  return candidate
}

async function sendStoredImage(reply: FastifyReply, rawKey: string) {
  const result = await getImageFile(rawKey)

  if (!result) {
    return reply.status(404).send({ message: 'Arquivo nao encontrado' })
  }

  return reply
    .header('Content-Type', result.contentType)
    .header('Content-Length', result.buffer.byteLength)
    .header('Cache-Control', 'public, max-age=31536000, immutable')
    .header('Cross-Origin-Resource-Policy', 'cross-origin')
    .send(result.buffer)
}

export async function uploadRoutes(app: FastifyInstance) {
  app.post('/images', { preHandler: [app.authenticate] }, async (request, reply) => {
    const query = uploadQuerySchema.parse(request.query)
    const file = await request.file({
      limits: { fileSize: MAX_IMAGE_FILE_SIZE, files: 1 },
    })

    if (!file) {
      throw new AppError('Selecione um arquivo de imagem para enviar.', 400, 'MISSING_FILE')
    }

    const folderField = file.fields?.folder
    const fieldFolder =
      folderField && !Array.isArray(folderField) && 'value' in folderField
        ? String(folderField.value)
        : undefined
    const folder = resolveFolder(query.folder ?? fieldFolder)

    const buffer = await file.toBuffer()
    if (file.file.truncated) {
      throw new AppError('A imagem excede o limite de 5 MB.', 413, 'FILE_TOO_LARGE')
    }

    const uploaded = await uploadImage({
      folder,
      buffer,
      mimeType: file.mimetype,
    })

    return reply.status(201).send({ item: uploaded })
  })

  app.get('/file', async (request, reply) => {
    const { key } = fileQuerySchema.parse(request.query)
    return sendStoredImage(reply, key)
  })

  app.get('/files/*', async (request, reply) => {
    const key = (request.params as { '*': string })['*']
    return sendStoredImage(reply, key)
  })
}
