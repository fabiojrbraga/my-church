import { useDeferredValue, useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  AlertCircle,
  CalendarRange,
  CheckCircle2,
  Landmark,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  ALL_BOARD_ROLES,
  formatDateBr,
  getApiErrorMessage,
  toInputDate,
  type BoardMemberRecord,
  type BoardRoleKey,
  type UsersLookupsResponse,
} from './types'

interface BoardMembersTabProps {
  lookups?: UsersLookupsResponse
}

interface FeedbackMessage {
  type: 'success' | 'error'
  text: string
}

interface BoardFormState {
  branchId: string
  personId: string
  role: BoardRoleKey
  startDate: string
  endDate: string
  isActive: boolean
}

function getTodayInputDate() {
  return new Date().toISOString().slice(0, 10)
}

export function BoardMembersTab({ lookups }: BoardMembersTabProps) {
  const queryClient = useQueryClient()

  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [branchFilter, setBranchFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState<'all' | BoardRoleKey>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'true' | 'false'>('all')
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingMember, setEditingMember] = useState<BoardMemberRecord | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [modalError, setModalError] = useState<string | null>(null)

  const [formState, setFormState] = useState<BoardFormState>({
    branchId: '',
    personId: '',
    role: 'BOARD_MEMBER',
    startDate: getTodayInputDate(),
    endDate: '',
    isActive: true,
  })

  const canManageAllBranches = Boolean(lookups?.canManageAllBranches)

  useEffect(() => {
    if (!formState.branchId && lookups?.activeBranchId) {
      setFormState((prev) => ({ ...prev, branchId: lookups.activeBranchId }))
    }
  }, [formState.branchId, lookups?.activeBranchId])

  const boardQuery = useQuery({
    queryKey: ['users', 'board-members', branchFilter, roleFilter, statusFilter, deferredSearch],
    queryFn: () =>
      api
        .get<{ items: BoardMemberRecord[] }>('/users/board-members', {
          params: {
            branchId: canManageAllBranches && branchFilter !== 'all' ? branchFilter : undefined,
            role: roleFilter !== 'all' ? roleFilter : undefined,
            isActive: statusFilter !== 'all' ? statusFilter : undefined,
            search: deferredSearch.trim() || undefined,
          },
        })
        .then((response) => response.data.items),
  })

  const modalBranchId = isModalOpen ? formState.branchId || lookups?.activeBranchId || '' : ''

  const modalLookupsQuery = useQuery({
    queryKey: ['users', 'lookups', modalBranchId],
    enabled: Boolean(modalBranchId) && isModalOpen,
    queryFn: () =>
      api
        .get<UsersLookupsResponse>('/users/lookups', {
          params: { branchId: modalBranchId },
        })
        .then((response) => response.data),
  })

  const invalidateBoardQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['users', 'board-members'] })
    queryClient.invalidateQueries({ queryKey: ['users', 'audit-logs'] })
  }

  const createMutation = useMutation({
    mutationFn: (payload: BoardFormState) =>
      api
        .post<{ item: BoardMemberRecord }>('/users/board-members', {
          branchId: payload.branchId || undefined,
          personId: payload.personId,
          role: payload.role,
          startDate: payload.startDate,
          endDate: payload.endDate || null,
          isActive: payload.isActive,
        })
        .then((response) => response.data.item),
    onSuccess: (created) => {
      invalidateBoardQueries()
      setIsModalOpen(false)
      setModalError(null)
      setFeedback({
        type: 'success',
        text: `${created.person.fullName} adicionado(a) como ${labels.cargoDiretoria[created.role]}.`,
      })
    },
    onError: (error) => {
      setModalError(getApiErrorMessage(error))
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: BoardFormState }) =>
      api
        .patch<{ item: BoardMemberRecord }>(`/users/board-members/${id}`, {
          branchId: payload.branchId || undefined,
          personId: payload.personId,
          role: payload.role,
          startDate: payload.startDate,
          endDate: payload.endDate || null,
          isActive: payload.isActive,
        })
        .then((response) => response.data.item),
    onSuccess: (updated) => {
      invalidateBoardQueries()
      setIsModalOpen(false)
      setEditingMember(null)
      setModalError(null)
      setFeedback({
        type: 'success',
        text: `Mandato de ${updated.person.fullName} atualizado com sucesso.`,
      })
    },
    onError: (error) => {
      setModalError(getApiErrorMessage(error))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/users/board-members/${id}`),
    onSuccess: () => {
      invalidateBoardQueries()
      setDeletingId(null)
      setFeedback({
        type: 'success',
        text: 'Registro da diretoria excluido com sucesso.',
      })
    },
    onError: (error) => {
      setDeletingId(null)
      setFeedback({
        type: 'error',
        text: getApiErrorMessage(error),
      })
    },
  })

  const openCreateModal = () => {
    setEditingMember(null)
    setModalError(null)
    setFormState({
      branchId: lookups?.activeBranchId ?? '',
      personId: '',
      role: 'BOARD_MEMBER',
      startDate: getTodayInputDate(),
      endDate: '',
      isActive: true,
    })
    setIsModalOpen(true)
  }

  const openEditModal = (member: BoardMemberRecord) => {
    setEditingMember(member)
    setModalError(null)
    setFormState({
      branchId: member.branchId,
      personId: member.personId,
      role: member.role,
      startDate: toInputDate(member.startDate),
      endDate: toInputDate(member.endDate),
      isActive: member.isActive,
    })
    setIsModalOpen(true)
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    setModalError(null)

    if (!formState.personId) {
      setModalError('Selecione uma pessoa para o cargo.')
      return
    }
    if (!formState.startDate) {
      setModalError('Informe a data de inicio do mandato.')
      return
    }
    if (formState.endDate && formState.endDate < formState.startDate) {
      setModalError('A data de termino deve ser igual ou posterior a data de inicio.')
      return
    }

    if (editingMember) {
      updateMutation.mutate({ id: editingMember.id, payload: formState })
    } else {
      createMutation.mutate(formState)
    }
  }

  const boardMembers = boardQuery.data ?? []
  const modalPeople = modalLookupsQuery.data?.people ?? lookups?.people ?? []
  const isSubmitting = createMutation.isPending || updateMutation.isPending

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'border-success/30 bg-success/10 text-success'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded-lg p-1 hover:bg-black/5"
            aria-label="Fechar aviso"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Landmark className="h-5 w-5 text-primary" />
              Diretoria e conselho
            </CardTitle>
            <CardDescription>
              Cadastre cargos estatutarios, conselho fiscal e acompanhe os periodos de mandato por
              filial.
            </CardDescription>
          </div>
          <Button type="button" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            Novo membro da diretoria
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Filtros */}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nome ou e-mail..."
                className="pl-10"
              />
            </div>

            {canManageAllBranches && (
              <Select
                value={branchFilter}
                onChange={(event) => setBranchFilter(event.target.value)}
              >
                <option value="all">Todas as filiais</option>
                {(lookups?.branches ?? []).map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            )}

            <Select
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value as 'all' | BoardRoleKey)}
            >
              <option value="all">Todos os cargos</option>
              {ALL_BOARD_ROLES.map((roleKey) => (
                <option key={roleKey} value={roleKey}>
                  {labels.cargoDiretoria[roleKey]}
                </option>
              ))}
            </Select>

            <Select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as 'all' | 'true' | 'false')
              }
            >
              <option value="all">Todos os status</option>
              <option value="true">Mandatos ativos</option>
              <option value="false">Mandatos encerrados</option>
            </Select>
          </div>

          {/* Lista */}
          {boardQuery.isLoading ? (
            <div className="surface-subtle p-8 text-center text-sm text-muted-foreground">
              Carregando membros da diretoria...
            </div>
          ) : boardQuery.isError ? (
            <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center text-sm text-destructive">
              {getApiErrorMessage(boardQuery.error, 'Nao foi possivel carregar a diretoria.')}
            </div>
          ) : boardMembers.length === 0 ? (
            <div className="surface-subtle flex flex-col items-center justify-center gap-2 p-10 text-center">
              <Landmark className="h-9 w-9 text-muted-foreground/60" />
              <p className="text-sm font-semibold text-foreground">
                Nenhum membro da diretoria encontrado
              </p>
              <p className="text-xs text-muted-foreground">
                Cadastre os integrantes da diretoria e conselho fiscal para manter o historico de
                mandatos.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/60">
              <table className="w-full min-w-[740px] text-left text-sm">
                <thead className="border-b border-border/60 bg-surface-alt/60 text-xs uppercase tracking-[0.08em] text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Integrante</th>
                    <th className="px-4 py-3 font-semibold">Cargo</th>
                    <th className="px-4 py-3 font-semibold">Filial</th>
                    <th className="px-4 py-3 font-semibold">Mandato</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Acoes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 bg-surface/60">
                  {boardMembers.map((member) => (
                    <tr key={member.id} className="transition-colors hover:bg-surface-alt/40">
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-foreground">{member.person.fullName}</p>
                        <p className="text-xs text-muted-foreground">
                          {member.person.email || member.person.phone || 'Sem contato cadastrado'}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge variant={member.role === 'FISCAL_COUNCIL' ? 'info' : 'default'}>
                          {labels.cargoDiretoria[member.role]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-foreground">{member.branch.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {labels.tipoFilial[member.branch.type]}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                          <CalendarRange className="h-3.5 w-3.5" />
                          {formatDateBr(member.startDate)} ate {formatDateBr(member.endDate)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge variant={member.isActive ? 'success' : 'secondary'}>
                          {member.isActive ? 'Ativo' : 'Encerrado'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(member)}
                          >
                            <Pencil className="h-4 w-4" />
                            Editar
                          </Button>
                          {deletingId === member.id ? (
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                loading={deleteMutation.isPending}
                                onClick={() => deleteMutation.mutate(member.id)}
                              >
                                Confirmar
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => setDeletingId(null)}
                              >
                                Cancelar
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setDeletingId(member.id)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                              Excluir
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal: Criar / Editar Membro da Diretoria */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-foreground">
                  {editingMember ? 'Editar membro da diretoria' : 'Novo membro da diretoria'}
                </h3>
                <p className="text-sm text-muted-foreground">
                  Defina o cargo, periodo de mandato e situacao do integrante na filial.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsModalOpen(false)
                  setEditingMember(null)
                }}
                className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {modalError && (
                <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                  {modalError}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="board-branch">Filial</Label>
                  <Select
                    id="board-branch"
                    value={formState.branchId}
                    disabled={!canManageAllBranches}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        branchId: event.target.value,
                        personId: '',
                      }))
                    }
                  >
                    {(lookups?.branches ?? []).map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="board-role">Cargo</Label>
                  <Select
                    id="board-role"
                    value={formState.role}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        role: event.target.value as BoardRoleKey,
                      }))
                    }
                  >
                    {ALL_BOARD_ROLES.map((roleKey) => (
                      <option key={roleKey} value={roleKey}>
                        {labels.cargoDiretoria[roleKey]}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="board-person">Pessoa</Label>
                <Select
                  id="board-person"
                  required
                  value={formState.personId}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, personId: event.target.value }))
                  }
                >
                  <option value="">Selecione uma pessoa da filial...</option>
                  {modalPeople.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.fullName} ({labels.tipoPessoa[person.category]})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="board-start-date">Inicio do mandato</Label>
                  <Input
                    id="board-start-date"
                    type="date"
                    required
                    value={formState.startDate}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, startDate: event.target.value }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="board-end-date">Termino do mandato (opcional)</Label>
                  <Input
                    id="board-end-date"
                    type="date"
                    value={formState.endDate}
                    onChange={(event) =>
                      setFormState((prev) => ({ ...prev, endDate: event.target.value }))
                    }
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={formState.isActive}
                  onChange={(event) =>
                    setFormState((prev) => ({ ...prev, isActive: event.target.checked }))
                  }
                  className="h-4 w-4 rounded border-input text-primary"
                />
                Mandato ativo
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setIsModalOpen(false)
                    setEditingMember(null)
                  }}
                >
                  Cancelar
                </Button>
                <Button type="submit" loading={isSubmitting}>
                  {editingMember ? 'Salvar alteracoes' : 'Cadastrar mandato'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
