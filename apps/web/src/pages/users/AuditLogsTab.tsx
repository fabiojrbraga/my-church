import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, History, RefreshCcw } from 'lucide-react'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Select } from '@/components/ui/select'
import {
  formatDateTimeBr,
  getApiErrorMessage,
  type AuditLogRecord,
  type UserRecord,
} from './types'

const resourceLabels: Record<string, string> = {
  users: 'Usuarios',
  board_members: 'Diretoria',
  branches: 'Filiais',
  persons: 'Pessoas',
  members: 'Membros',
  events: 'Eventos',
  transactions: 'Tesouraria',
}

const actionLabels: Record<string, string> = {
  CREATE: 'Criacao',
  UPDATE: 'Atualizacao',
  DELETE: 'Exclusao',
}

function getActionBadgeVariant(action: string) {
  const normalized = action.toUpperCase()
  if (normalized === 'CREATE') return 'success' as const
  if (normalized === 'UPDATE') return 'info' as const
  if (normalized === 'DELETE') return 'destructive' as const
  return 'secondary' as const
}

function formatAuditTimestamp(value: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(value))
}

export function AuditLogsTab() {
  const [resourceFilter, setResourceFilter] = useState('all')
  const [actionFilter, setActionFilter] = useState('all')
  const [userIdFilter, setUserIdFilter] = useState('all')
  const [limit, setLimit] = useState(50)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const usersQuery = useQuery({
    queryKey: ['users', 'list', 'audit-filter'],
    queryFn: () =>
      api.get<{ items: UserRecord[] }>('/users').then((response) => response.data.items),
  })

  const logsQuery = useQuery({
    queryKey: ['users', 'audit-logs', resourceFilter, actionFilter, userIdFilter, limit],
    queryFn: () =>
      api
        .get<{ items: AuditLogRecord[] }>('/users/audit-logs', {
          params: {
            resource: resourceFilter !== 'all' ? resourceFilter : undefined,
            action: actionFilter !== 'all' ? actionFilter : undefined,
            userId: userIdFilter !== 'all' ? userIdFilter : undefined,
            limit,
          },
        })
        .then((response) => response.data.items),
  })

  const logs = logsQuery.data ?? []
  const users = usersQuery.data ?? []

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            Trilha de auditoria
          </CardTitle>
          <CardDescription>
            Historico das alteracoes de seguranca, usuarios, diretoria e demais recursos auditados.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => logsQuery.refetch()}
          loading={logsQuery.isFetching}
        >
          <RefreshCcw className="h-4 w-4" />
          Atualizar
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Filtros */}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Select
            value={resourceFilter}
            onChange={(event) => setResourceFilter(event.target.value)}
          >
            <option value="all">Todos os recursos</option>
            <option value="users">Usuarios (users)</option>
            <option value="board_members">Diretoria (board_members)</option>
          </Select>

          <Select
            value={actionFilter}
            onChange={(event) => setActionFilter(event.target.value)}
          >
            <option value="all">Todas as acoes</option>
            <option value="CREATE">Criacao (CREATE)</option>
            <option value="UPDATE">Atualizacao (UPDATE)</option>
            <option value="DELETE">Exclusao (DELETE)</option>
          </Select>

          <Select
            value={userIdFilter}
            onChange={(event) => setUserIdFilter(event.target.value)}
          >
            <option value="all">Todos os usuarios</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.person?.fullName ? `${user.person.fullName} (${user.email})` : user.email}
              </option>
            ))}
          </Select>

          <Select
            value={String(limit)}
            onChange={(event) => setLimit(Number(event.target.value))}
          >
            <option value="50">Ultimos 50 registros</option>
            <option value="100">Ultimos 100 registros</option>
            <option value="200">Ultimos 200 registros</option>
          </Select>
        </div>

        {/* Lista */}
        {logsQuery.isLoading ? (
          <div className="surface-subtle p-8 text-center text-sm text-muted-foreground">
            Carregando logs de auditoria...
          </div>
        ) : logsQuery.isError ? (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center text-sm text-destructive">
            {getApiErrorMessage(logsQuery.error, 'Nao foi possivel carregar a auditoria.')}
          </div>
        ) : logs.length === 0 ? (
          <div className="surface-subtle flex flex-col items-center justify-center gap-2 p-10 text-center">
            <History className="h-9 w-9 text-muted-foreground/60" />
            <p className="text-sm font-semibold text-foreground">
              Nenhum registro de auditoria encontrado
            </p>
            <p className="text-xs text-muted-foreground">
              Alteracoes em usuarios e diretoria passam a ser registradas automaticamente aqui.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {logs.map((log) => {
              const isExpanded = expandedId === log.id
              const hasPayload = Boolean(log.oldData || log.newData)

              return (
                <div
                  key={log.id}
                  className="rounded-2xl border border-border/60 bg-surface/70 p-4 transition-colors hover:border-border"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={getActionBadgeVariant(log.action)}>
                          {actionLabels[log.action.toUpperCase()] ?? log.action}
                        </Badge>
                        <Badge variant="outline">
                          {resourceLabels[log.resource] ?? log.resource}
                        </Badge>
                        <span className="font-mono text-xs text-muted-foreground">
                          #{log.resourceId}
                        </span>
                      </div>

                      <p className="text-sm text-foreground">
                        <span className="font-semibold">
                          {log.user.person?.fullName ?? log.user.email}
                        </span>
                        {log.user.person?.fullName && (
                          <span className="ml-1.5 text-xs text-muted-foreground">
                            ({log.user.email})
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-1 text-right">
                      <span className="text-xs font-medium text-foreground">
                        {formatAuditTimestamp(log.createdAt)}
                      </span>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        {log.ipAddress && <span>IP: {log.ipAddress}</span>}
                        {hasPayload && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : log.id)}
                            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                          >
                            {isExpanded ? (
                              <>
                                Ocultar detalhes
                                <ChevronUp className="h-3.5 w-3.5" />
                              </>
                            ) : (
                              <>
                                Ver detalhes
                                <ChevronDown className="h-3.5 w-3.5" />
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {isExpanded && hasPayload && (
                    <div className="mt-3 grid gap-3 border-t border-border/50 pt-3 md:grid-cols-2">
                      {log.oldData && (
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                            Antes
                          </p>
                          <pre className="overflow-x-auto rounded-xl bg-surface-alt/80 p-3 text-xs text-muted-foreground">
                            {JSON.stringify(log.oldData, null, 2)}
                          </pre>
                        </div>
                      )}
                      {log.newData && (
                        <div className="space-y-1">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                            Depois ({formatDateTimeBr(log.createdAt)})
                          </p>
                          <pre className="overflow-x-auto rounded-xl bg-surface-alt/80 p-3 text-xs text-foreground">
                            {JSON.stringify(log.newData, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
