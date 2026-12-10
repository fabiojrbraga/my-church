import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  ALLOWED_UPLOAD_FOLDERS,
  getImageStream,
  isValidUploadFolder,
  MAX_IMAGE_FILE_SIZE,
  uploadImage,
  type UploadFolder,
} from '../../services/storage.service.js'
import { AppError } from '../../shared/errors.js'

const uploadQuerySchema = z.object({
  folder: z.string().trim().optional(),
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

  app.get('/files/*', async (request, reply) => {
    const key = (request.params as { '*': string })['*']
    const result = await getImageStream(key)

    if (!result) {
      return reply.status(404).send({ message: 'Arquivo nao encontrado' })
    }

    return reply
      .header('Content-Type', result.contentType)
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('Cross-Origin-Resource-Policy', 'cross-origin')
      .send(result.stream)
  })
}
