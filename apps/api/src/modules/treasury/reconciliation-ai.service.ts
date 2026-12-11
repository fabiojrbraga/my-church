import { z } from 'zod'
import { prisma, TransactionType } from '@my-church/database'
import { env } from '../../config/env.js'
import { AppError } from '../../shared/errors.js'

const OPENAI_CHAT_COMPLETIONS_URL = 'https://api.openai.com/v1/chat/completions'
const OPENAI_RESPONSES_URL = 'https://api.openai.com/v1/responses'
const OPENAI_TOOL_NAME = 'return_reconciliation_suggestions'

export const aiSuggestRequestSchema = z.object({
  branchId: z.string().trim().optional(),
  prompt: z.string().max(1000).optional(),
  overwrite: z.boolean().default(false),
  rows: z
    .array(
      z.object({
        clientRowId: z.string().trim().min(1),
        id: z.string().trim().nullable().optional(),
        description: z.string().max(150).default(''),
        amount: z.coerce.number().positive(),
        date: z.string().min(1),
        categoryId: z.string().nullable().optional(),
        ministryId: z.string().nullable().optional(),
        statementDescription: z.string().max(300).default(''),
        statementDirection: z.nativeEnum(TransactionType).nullable().optional(),
        statementFitId: z.string().max(140).nullable().optional(),
      }),
    )
    .min(1, 'Selecione ou informe ao menos uma linha'),
})

const aiRawResponseSchema = z.object({
  suggestions: z.array(
    z.object({
      clientRowId: z.string().min(1),
      description: z.string().nullable(),
      categoryId: z.string().nullable(),
      ministryId: z.string().nullable(),
      confidence: z.number().min(0).max(1),
      reason: z.string(),
      warnings: z.array(z.string()),
    }),
  ),
  globalWarnings: z.array(z.string()).default([]),
})

export function getReconciliationAiStatus() {
  const apiKey = env.OPENAI_API_KEY?.trim() || ''
  const systemPrompt = env.OPENAI_SYSTEM_PROMPT?.trim() || ''
  const enabled = Boolean(apiKey && systemPrompt)

  let message = 'Funcionalidade de IA desabilitada.'
  if (enabled) {
    message = 'Funcionalidade de IA disponivel.'
  } else if (apiKey || systemPrompt) {
    message =
      'Funcionalidade de IA desabilitada por configuracao incompleta. Defina OPENAI_API_KEY e OPENAI_SYSTEM_PROMPT.'
  }

  return {
    enabled,
    model: enabled ? env.OPENAI_MODEL : null,
    message,
    limits: {
      maxRowsPerRequest: env.TREASURY_AI_MAX_ROWS,
      maxExamplesPerRow: env.TREASURY_AI_MAX_EXAMPLES,
    },
  }
}

function normalizeDescription(value: string | null | undefined) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function buildSearchTerms(description: string) {
  const normalized = normalizeDescription(description)
  if (!normalized) return []

  return [
    ...new Set(
      normalized
        .split(' ')
        .map((term) => term.trim())
        .filter((term) => term.length >= 3)
        .sort((left, right) => right.length - left.length)
        .slice(0, 6),
    ),
  ]
}

function calculateSimilarityScore(sourceDescription: string, candidateDescription: string) {
  const source = normalizeDescription(sourceDescription)
  const candidate = normalizeDescription(candidateDescription)

  if (!source || !candidate) return 0
  if (source === candidate) return 1

  const sourceTokens = new Set(source.split(' '))
  const candidateTokens = new Set(candidate.split(' '))
  let sharedTokens = 0

  sourceTokens.forEach((token) => {
    if (candidateTokens.has(token)) sharedTokens += 1
  })

  const unionSize = new Set([...sourceTokens, ...candidateTokens]).size || 1
  const jaccard = sharedTokens / unionSize
  const substringBoost = source.includes(candidate) || candidate.includes(source) ? 0.2 : 0
  const startsWithBoost =
    source.startsWith(candidate.slice(0, Math.min(candidate.length, 10))) ||
    candidate.startsWith(source.slice(0, Math.min(source.length, 10)))
      ? 0.1
      : 0

  return Math.min(1, Number((jaccard + substringBoost + startsWithBoost).toFixed(4)))
}

async function findSimilarEntries(
  branchId: string,
  row: z.infer<typeof aiSuggestRequestSchema>['rows'][number],
  maxExamples: number,
) {
  const terms = buildSearchTerms(row.statementDescription)
  const candidates = await prisma.reconciliationEntry.findMany({
    where: {
      branchId,
      statementDescription: { not: null },
      categoryId: { not: null },
      description: { not: '' },
      ...(row.id ? { NOT: { id: row.id } } : {}),
      ...(row.statementDirection ? { statementDirection: row.statementDirection } : {}),
      ...(terms.length > 0
        ? {
            OR: terms.map((term) => ({
              statementDescription: { contains: term, mode: 'insensitive' as const },
            })),
          }
        : {}),
    },
    select: {
      id: true,
      statementDescription: true,
      statementDirection: true,
      description: true,
      categoryId: true,
      ministryId: true,
    },
    orderBy: { createdAt: 'desc' },
    take: 40,
  })

  return candidates
    .filter((c) => Boolean(c.statementDescription?.trim() && c.description.trim() && c.categoryId))
    .map((candidate) => ({
      id: candidate.id,
      statementDescription: candidate.statementDescription!.trim(),
      statementDirection: candidate.statementDirection,
      description: candidate.description.trim(),
      categoryId: candidate.categoryId!,
      ministryId: candidate.ministryId,
      similarity: calculateSimilarityScore(
        row.statementDescription,
        candidate.statementDescription!,
      ),
    }))
    .filter((c) => c.similarity > 0)
    .sort((left, right) => right.similarity - left.similarity)
    .slice(0, maxExamples)
}

function buildToolDefinition() {
  return {
    type: 'function' as const,
    function: {
      name: OPENAI_TOOL_NAME,
      description:
        'Retorna sugestoes de preenchimento para description, categoryId e ministryId das linhas solicitadas.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          suggestions: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                clientRowId: { type: 'string' },
                description: { type: ['string', 'null'] },
                categoryId: { type: ['string', 'null'] },
                ministryId: { type: ['string', 'null'] },
                confidence: { type: 'number', minimum: 0, maximum: 1 },
                reason: { type: 'string' },
                warnings: { type: 'array', items: { type: 'string' } },
              },
              required: [
                'clientRowId',
                'description',
                'categoryId',
                'ministryId',
                'confidence',
                'reason',
                'warnings',
              ],
            },
          },
          globalWarnings: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['suggestions', 'globalWarnings'],
      },
    },
  }
}

export async function suggestReconciliationRows(input: {
  branchId: string
  payload: unknown
}) {
  const status = getReconciliationAiStatus()
  if (!status.enabled || !env.OPENAI_API_KEY || !env.OPENAI_SYSTEM_PROMPT) {
    throw new AppError('Funcionalidade de IA nao configurada neste ambiente.', 503, 'AI_DISABLED')
  }

  const parsedRequest = aiSuggestRequestSchema.parse(input.payload)
  if (parsedRequest.rows.length > env.TREASURY_AI_MAX_ROWS) {
    throw new AppError(
      `Limite de ${env.TREASURY_AI_MAX_ROWS} linha(s) por solicitacao de IA excedido.`,
      422,
      'AI_LIMIT_EXCEEDED',
    )
  }

  const [categories, ministries] = await Promise.all([
    prisma.transactionCategory.findMany({
      where: { branchId: input.branchId },
      select: { id: true, name: true, type: true },
      orderBy: { name: 'asc' },
    }),
    prisma.ministry.findMany({
      where: { branchId: input.branchId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  ])

  const rowsWithExamples = await Promise.all(
    parsedRequest.rows.map(async (row) => ({
      ...row,
      similarExamples: await findSimilarEntries(
        input.branchId,
        row,
        env.TREASURY_AI_MAX_EXAMPLES,
      ),
    })),
  )

  const systemInstructions = [
    'Voce atua em uma tela de conciliacao bancaria para sugerir preenchimento de lancamentos.',
    'Use SEMPRE as regras do prompt de sistema configurado pela aplicacao.',
    'Preencha apenas os campos description, categoryId e ministryId.',
    'Nunca invente IDs. Use somente IDs existentes nas listas de categories e ministries fornecidas.',
    'Para linhas INCOME use apenas categorias de tipo INCOME; para EXPENSE use apenas categorias de tipo EXPENSE.',
    'Para EXPENSE, ministryId e obrigatorio sempre que houver base suficiente; se estiver incerto, retorne null e explique em warnings.',
    'Retorne exatamente uma sugestao para cada clientRowId recebido.',
  ].join('\n')

  const userInstructions = parsedRequest.prompt?.trim() ?? ''
  const userContent = [
    'Contexto da solicitacao:',
    JSON.stringify(
      {
        overwrite: parsedRequest.overwrite,
        userInstructions,
        categories,
        ministries,
        rows: rowsWithExamples,
      },
      null,
      2,
    ),
    userInstructions
      ? `Instrucao opcional do usuario: ${userInstructions}`
      : 'Nenhuma instrucao adicional do usuario foi informada.',
  ].join('\n\n')

  const messages = [
    { role: 'system', content: env.OPENAI_SYSTEM_PROMPT },
    { role: 'system', content: systemInstructions },
    { role: 'user', content: userContent },
  ]

  const tool = buildToolDefinition()
  const useResponses = /^gpt-6(?:[.-]|$)/.test(env.OPENAI_MODEL)
  const requestBody = useResponses
    ? {
        model: env.OPENAI_MODEL,
        reasoning: { effort: 'low' },
        store: false,
        parallel_tool_calls: false,
        tool_choice: { type: 'function', name: OPENAI_TOOL_NAME },
        tools: [{ type: 'function', ...tool.function, strict: false }],
        input: messages,
      }
    : {
        model: env.OPENAI_MODEL,
        temperature: 0.2,
        parallel_tool_calls: false,
        tool_choice: { type: 'function', function: { name: OPENAI_TOOL_NAME } },
        tools: [tool],
        messages,
      }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), env.OPENAI_TIMEOUT_MS)

  let apiPayload: any
  try {
    const response = await fetch(
      useResponses ? OPENAI_RESPONSES_URL : OPENAI_CHAT_COMPLETIONS_URL,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      },
    )

    apiPayload = await response.json().catch(() => ({}))
    if (!response.ok) {
      throw new AppError(
        apiPayload?.error?.message || 'Falha ao consultar a OpenAI para gerar sugestoes.',
        502,
        'AI_PROVIDER_ERROR',
      )
    }
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('Nao foi possivel obter resposta da OpenAI no momento.', 502, 'AI_ERROR')
  } finally {
    clearTimeout(timeout)
  }

  const rawArguments = useResponses
    ? apiPayload?.output?.find(
        (item: any) => item?.type === 'function_call' && item?.name === OPENAI_TOOL_NAME,
      )?.arguments
    : apiPayload?.choices?.[0]?.message?.tool_calls?.find(
        (item: any) => item?.type === 'function' && item?.function?.name === OPENAI_TOOL_NAME,
      )?.function?.arguments

  if (!rawArguments) {
    throw new AppError('A OpenAI nao retornou sugestoes estruturadas.', 502, 'AI_EMPTY_TOOL_CALL')
  }

  let parsedArgs: unknown
  try {
    parsedArgs = JSON.parse(rawArguments)
  } catch {
    throw new AppError('A OpenAI retornou um payload invalido para sugestoes.', 502, 'AI_BAD_JSON')
  }

  const rawResponse = aiRawResponseSchema.parse(parsedArgs)
  const categoryMap = new Map(categories.map((c) => [c.id, c]))
  const ministrySet = new Set(ministries.map((m) => m.id))
  const suggestionsByRowId = new Map(rawResponse.suggestions.map((s) => [s.clientRowId, s]))

  const suggestions = rowsWithExamples.map((row) => {
    const rawSuggestion = suggestionsByRowId.get(row.clientRowId)
    if (!rawSuggestion) {
      return {
        clientRowId: row.clientRowId,
        suggestedFields: { description: null, categoryId: null, ministryId: null },
        confidence: 0,
        reason: 'A IA nao retornou sugestao para esta linha.',
        warnings: ['Nenhuma sugestao estruturada foi recebida para esta linha.'],
        supportingExamples: row.similarExamples,
      }
    }

    const warnings = [...rawSuggestion.warnings]
    let categoryId = rawSuggestion.categoryId || null
    let ministryId = rawSuggestion.ministryId || null
    const description = rawSuggestion.description?.trim().slice(0, 150) || null

    if (categoryId && !categoryMap.has(categoryId)) {
      categoryId = null
      warnings.push('A IA retornou uma categoria invalida e a sugestao foi descartada.')
    }

    if (ministryId && !ministrySet.has(ministryId)) {
      ministryId = null
      warnings.push('A IA retornou um ministerio invalido e a sugestao foi descartada.')
    }

    const categoryType = categoryId ? categoryMap.get(categoryId)?.type : null
    const effectiveDirection = row.statementDirection ?? categoryType
    if (effectiveDirection === TransactionType.EXPENSE && !ministryId) {
      warnings.push('Linha de debito sem ministerio sugerido com confianca suficiente.')
    }

    return {
      clientRowId: row.clientRowId,
      suggestedFields: { description, categoryId, ministryId },
      confidence: Math.min(1, Math.max(0, Number(rawSuggestion.confidence.toFixed(2)))),
      reason: rawSuggestion.reason || 'Sugestao gerada pela IA.',
      warnings,
      supportingExamples: row.similarExamples,
    }
  })

  return {
    suggestions,
    globalWarnings: rawResponse.globalWarnings,
    meta: {
      model: env.OPENAI_MODEL,
      rowsAnalyzed: rowsWithExamples.length,
      promptProvided: Boolean(userInstructions),
    },
  }
}
