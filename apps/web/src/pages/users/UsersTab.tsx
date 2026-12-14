import { useDeferredValue, useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { labels } from '@my-church/shared'
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Pencil,
  Plus,
  Power,
  Search,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth.store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  ALL_USER_ROLES,
  formatDateTimeBr,
  getApiErrorMessage,
  getUserRoleBadgeVariant,
  type UserRecord,
  type UserRoleKey,
  type UsersLookupsResponse,
} from './types'

interface UsersTabProps {
  lookups?: UsersLookupsResponse
}

interface FeedbackMessage {
  type: 'success' | 'error'
  text: string
}

interface CreateFormState {
  email: string
  password: string
  role: UserRoleKey
  branchId: string
  personId: string
  isActive: boolean
}

interface EditFormState {
  email: string
  role: UserRoleKey
  branchId: string
  personId: string
  isActive: boolean
}

export function UsersTab({ lookups }: UsersTabProps) {
  const queryClient = useQueryClient()
  const authUser = useAuthStore((state) => state.user)

  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [branchFilter, setBranchFilter] = useState('all')
  const [roleFilter, setRoleFilter] = useState<'all' | UserRoleKey>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'true' | 'false'>('all')
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null)
  const [resettingUser, setResettingUser] = useState<UserRecord | null>(null)

  const [createForm, setCreateForm] = useState<CreateFormState>({
    email: '',
    password: '',
    role: 'MEMBER',
    branchId: '',
    personId: '',
    isActive: true,
  })

  const [editForm, setEditForm] = useState<EditFormState>({
    email: '',
    role: 'MEMBER',
    branchId: '',
    personId: '',
    isActive: true,
  })

  const [resetPassword, setResetPassword] = useState('')
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState('')
  const [modalError, setModalError] = useState<string | null>(null)

  const canManageAllBranches = Boolean(lookups?.canManageAllBranches)
  const assignableRoles = lookups?.assignableRoles ?? ALL_USER_ROLES

  useEffect(() => {
    if (!createForm.branchId && lookups?.activeBranchId) {
      setCreateForm((prev) => ({ ...prev, branchId: lookups.activeBranchId }))
    }
  }, [createForm.branchId, lookups?.activeBranchId])

  const usersQuery = useQuery({
    queryKey: ['users', 'list', branchFilter, roleFilter, statusFilter, deferredSearch],
    queryFn: () =>
      api
        .get<{ items: UserRecord[] }>('/users', {
          params: {
            branchId: canManageAllBranches && branchFilter !== 'all' ? branchFilter : undefined,
            role: roleFilter !== 'all' ? roleFilter : undefined,
            isActive: statusFilter !== 'all' ? statusFilter : undefined,
            search: deferredSearch.trim() || undefined,
          },
        })
        .then((response) => response.data.items),
  })

  const modalBranchId = isCreateOpen
    ? createForm.branchId || lookups?.activeBranchId || ''
    : editingUser
      ? editForm.branchId || editingUser.branchId
      : ''

  const modalLookupsQuery = useQuery({
    queryKey: ['users', 'lookups', modalBranchId],
    enabled: Boolean(modalBranchId) && (isCreateOpen || Boolean(editingUser)),
    queryFn: () =>
      api
        .get<UsersLookupsResponse>('/users/lookups', {
          params: { branchId: modalBranchId },
        })
        .then((response) => response.data),
  })

  const invalidateUserQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['users'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const createMutation = useMutation({
    mutationFn: (payload: CreateFormState) =>
      api
        .post<{ item: UserRecord }>('/users', {
          email: payload.email.trim(),
          password: payload.password,
          role: payload.role,
          branchId: payload.branchId || undefined,
          personId: payload.personId || null,
          isActive: payload.isActive,
        })
        .then((response) => response.data.item),
    onSuccess: (created) => {
      invalidateUserQueries()
      setIsCreateOpen(false)
      setModalError(null)
      setFeedback({
        type: 'success',
        text: `Usuario ${created.email} criado com sucesso.`,
      })
    },
    onError: (error) => {
      setModalError(getApiErrorMessage(error))
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Partial<EditFormState> }) =>
      api
        .patch<{ item: UserRecord }>(`/users/${id}`, {
          email: payload.email !== undefined ? payload.email.trim() : undefined,
          role: payload.role,
          branchId: payload.branchId,
          personId: payload.personId === undefined ? undefined : payload.personId || null,
          isActive: payload.isActive,
        })
        .then((response) => response.data.item),
    onSuccess: (updated) => {
      invalidateUserQueries()
      setEditingUser(null)
      setModalError(null)
      setFeedback({
        type: 'success',
        text: `Usuario ${updated.email} atualizado com sucesso.`,
      })
    },
    onError: (error) => {
      const message = getApiErrorMessage(error)
      if (editingUser) {
        setModalError(message)
      } else {
        setFeedback({ type: 'error', text: message })
      }
    },
  })

  const resetPasswordMutation = useMutation({
    mutationFn: ({ id, password }: { id: string; password: string }) =>
      api.post(`/users/${id}/reset-password`, { password }).then((response) => response.data),
    onSuccess: () => {
      invalidateUserQueries()
      const targetEmail = resettingUser?.email ?? ''
      setResettingUser(null)
      setResetPassword('')
      setResetPasswordConfirm('')
      setModalError(null)
      setFeedback({
        type: 'success',
        text: `Senha de ${targetEmail} redefinida e sessoes anteriores revogadas.`,
      })
    },
    onError: (error) => {
      setModalError(getApiErrorMessage(error))
    },
  })

  const openCreateModal = () => {
    setModalError(null)
    setCreateForm({
      email: '',
      password: '',
      role: assignableRoles.includes('MEMBER') ? 'MEMBER' : assignableRoles[0] ?? 'MEMBER',
      branchId: lookups?.activeBranchId ?? '',
      personId: '',
      isActive: true,
    })
    setIsCreateOpen(true)
  }

  const openEditModal = (user: UserRecord) => {
    setModalError(null)
    setEditForm({
      email: user.email,
      role: user.role,
      branchId: user.branchId,
      personId: user.personId ?? '',
      isActive: user.isActive,
    })
    setEditingUser(user)
  }

  const openResetPasswordModal = (user: UserRecord) => {
    setModalError(null)
    setResetPassword('')
    setResetPasswordConfirm('')
    setResettingUser(user)
  }

  const handleCreateSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    setModalError(null)

    if (!createForm.email.trim()) {
      setModalError('Informe o e-mail do usuario.')
      return
    }
    if (createForm.password.length < 8) {
      setModalError('A senha deve ter pelo menos 8 caracteres.')
      return
    }
    createMutation.mutate(createForm)
  }

  const handleEditSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!editingUser) return
    setModalError(null)

    if (!editForm.email.trim()) {
      setModalError('Informe o e-mail do usuario.')
      return
    }
    updateMutation.mutate({ id: editingUser.id, payload: editForm })
  }

  const handleResetSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!resettingUser) return
    setModalError(null)

    if (resetPassword.length < 8) {
      setModalError('A nova senha deve ter pelo menos 8 caracteres.')
      return
    }
    if (resetPassword !== resetPasswordConfirm) {
      setModalError('As senhas informadas nao conferem.')
      return
    }
    resetPasswordMutation.mutate({ id: resettingUser.id, password: resetPassword })
  }

  const handleToggleStatus = (user: UserRecord) => {
    setFeedback(null)
    updateMutation.mutate({
      id: user.id,
      payload: { isActive: !user.isActive },
    })
  }

  const users = usersQuery.data ?? []
  const modalPeople = modalLookupsQuery.data?.people ?? lookups?.people ?? []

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
              <ShieldCheck className="h-5 w-5 text-primary" />
              Usuarios e permissoes
            </CardTitle>
            <CardDescription>
              Gerencie contas de acesso, perfis de permissao, vinculo com pessoas e redefinicao de
              senhas.
            </CardDescription>
          </div>
          <Button type="button" onClick={openCreateModal}>
            <UserPlus className="h-4 w-4" />
            Novo usuario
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
                placeholder="Buscar por e-mail ou nome..."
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
              onChange={(event) => setRoleFilter(event.target.value as 'all' | UserRoleKey)}
            >
              <option value="all">Todos os papeis</option>
              {ALL_USER_ROLES.map((roleKey) => (
                <option key={roleKey} value={roleKey}>
                  {labels.papelUsuario[roleKey]}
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
              <option value="true">Somente ativos</option>
              <option value="false">Somente inativos</option>
            </Select>
          </div>

          {/* Lista de usuarios */}
          {usersQuery.isLoading ? (
            <div className="surface-subtle p-8 text-center text-sm text-muted-foreground">
              Carregando usuarios...
            </div>
          ) : usersQuery.isError ? (
            <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center text-sm text-destructive">
              {getApiErrorMessage(usersQuery.error, 'Nao foi possivel carregar os usuarios.')}
            </div>
          ) : users.length === 0 ? (
            <div className="surface-subtle flex flex-col items-center justify-center gap-2 p-10 text-center">
              <ShieldCheck className="h-9 w-9 text-muted-foreground/60" />
              <p className="text-sm font-semibold text-foreground">Nenhum usuario encontrado</p>
              <p className="text-xs text-muted-foreground">
                Ajuste os filtros ou cadastre uma nova conta de acesso.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border/60">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-border/60 bg-surface-alt/60 text-xs uppercase tracking-[0.08em] text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Usuario / Pessoa</th>
                    <th className="px-4 py-3 font-semibold">Filial</th>
                    <th className="px-4 py-3 font-semibold">Papel</th>
                    <th className="px-4 py-3 font-semibold">Ultimo acesso</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Acoes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 bg-surface/60">
                  {users.map((user) => {
                    const isSelf = user.id === authUser?.id
                    const isLockedSuperAdmin =
                      !canManageAllBranches && user.role === 'SUPER_ADMIN'

                    return (
                      <tr key={user.id} className="transition-colors hover:bg-surface-alt/40">
                        <td className="px-4 py-3.5">
                          <div className="space-y-0.5">
                            <p className="font-semibold text-foreground">
                              {user.person?.fullName ?? 'Sem pessoa vinculada'}
                              {isSelf && (
                                <span className="ml-2 text-xs font-medium text-primary">
                                  (voce)
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-muted-foreground">{user.email}</p>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-foreground">{user.branch.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {labels.tipoFilial[user.branch.type]}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge variant={getUserRoleBadgeVariant(user.role)}>
                            {labels.papelUsuario[user.role]}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-muted-foreground">
                          {formatDateTimeBr(user.lastLoginAt)}
                        </td>
                        <td className="px-4 py-3.5">
                          <Badge variant={user.isActive ? 'success' : 'secondary'}>
                            {user.isActive ? 'Ativo' : 'Inativo'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isLockedSuperAdmin}
                              onClick={() => openEditModal(user)}
                              title="Editar usuario"
                            >
                              <Pencil className="h-4 w-4" />
                              Editar
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isLockedSuperAdmin}
                              onClick={() => openResetPasswordModal(user)}
                              title="Redefinir senha"
                            >
                              <KeyRound className="h-4 w-4" />
                              Senha
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isSelf || isLockedSuperAdmin || updateMutation.isPending}
                              onClick={() => handleToggleStatus(user)}
                              title={
                                isSelf
                                  ? 'Voce nao pode desativar seu proprio usuario'
                                  : user.isActive
                                    ? 'Desativar usuario'
                                    : 'Ativar usuario'
                              }
                            >
                              <Power className="h-4 w-4" />
                              {user.isActive ? 'Inativar' : 'Ativar'}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal: Criar Usuario */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-foreground">
                  Novo usuario
                </h3>
                <p className="text-sm text-muted-foreground">
                  Crie uma conta de acesso com papel e vinculo opcional a uma pessoa cadastrada.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
              {modalError && (
                <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                  {modalError}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="create-user-email">E-mail de acesso</Label>
                <Input
                  id="create-user-email"
                  type="email"
                  required
                  value={createForm.email}
                  onChange={(event) =>
                    setCreateForm((prev) => ({ ...prev, email: event.target.value }))
                  }
                  placeholder="nome@igreja.org.br"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="create-user-password">Senha inicial (minimo 8 caracteres)</Label>
                <Input
                  id="create-user-password"
                  type="password"
                  required
                  minLength={8}
                  value={createForm.password}
                  onChange={(event) =>
                    setCreateForm((prev) => ({ ...prev, password: event.target.value }))
                  }
                  placeholder="Minimo de 8 caracteres"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="create-user-role">Papel / Permissao</Label>
                  <Select
                    id="create-user-role"
                    value={createForm.role}
                    onChange={(event) =>
                      setCreateForm((prev) => ({
                        ...prev,
                        role: event.target.value as UserRoleKey,
                      }))
                    }
                  >
                    {assignableRoles.map((roleKey) => (
                      <option key={roleKey} value={roleKey}>
                        {labels.papelUsuario[roleKey]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="create-user-branch">Filial</Label>
                  <Select
                    id="create-user-branch"
                    value={createForm.branchId}
                    disabled={!canManageAllBranches}
                    onChange={(event) =>
                      setCreateForm((prev) => ({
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
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="create-user-person">Pessoa vinculada (opcional)</Label>
                <Select
                  id="create-user-person"
                  value={createForm.personId}
                  onChange={(event) =>
                    setCreateForm((prev) => ({ ...prev, personId: event.target.value }))
                  }
                >
                  <option value="">Sem vinculo com cadastro de pessoa</option>
                  {modalPeople
                    .filter((person) => !person.hasUser)
                    .map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.fullName}
                        {person.email ? ` — ${person.email}` : ''}
                      </option>
                    ))}
                </Select>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={createForm.isActive}
                  onChange={(event) =>
                    setCreateForm((prev) => ({ ...prev, isActive: event.target.checked }))
                  }
                  className="h-4 w-4 rounded border-input text-primary"
                />
                Usuario ativo imediatamente apos criacao
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setIsCreateOpen(false)}
                >
                  Cancelar
                </Button>
                <Button type="submit" loading={createMutation.isPending}>
                  <Plus className="h-4 w-4" />
                  Criar usuario
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Editar Usuario */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-foreground">
                  Editar usuario
                </h3>
                <p className="text-sm text-muted-foreground">
                  Atualize e-mail, papel, filial, vinculo de pessoa e status de acesso.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="mt-5 space-y-4">
              {modalError && (
                <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                  {modalError}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="edit-user-email">E-mail de acesso</Label>
                <Input
                  id="edit-user-email"
                  type="email"
                  required
                  value={editForm.email}
                  onChange={(event) =>
                    setEditForm((prev) => ({ ...prev, email: event.target.value }))
                  }
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-user-role">Papel / Permissao</Label>
                  <Select
                    id="edit-user-role"
                    value={editForm.role}
                    onChange={(event) =>
                      setEditForm((prev) => ({
                        ...prev,
                        role: event.target.value as UserRoleKey,
                      }))
                    }
                  >
                    {assignableRoles.map((roleKey) => (
                      <option key={roleKey} value={roleKey}>
                        {labels.papelUsuario[roleKey]}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-user-branch">Filial</Label>
                  <Select
                    id="edit-user-branch"
                    value={editForm.branchId}
                    disabled={!canManageAllBranches}
                    onChange={(event) =>
                      setEditForm((prev) => ({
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
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-user-person">Pessoa vinculada (opcional)</Label>
                <Select
                  id="edit-user-person"
                  value={editForm.personId}
                  onChange={(event) =>
                    setEditForm((prev) => ({ ...prev, personId: event.target.value }))
                  }
                >
                  <option value="">Sem vinculo com cadastro de pessoa</option>
                  {modalPeople
                    .filter((person) => !person.hasUser || person.linkedUserId === editingUser.id)
                    .map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.fullName}
                        {person.email ? ` — ${person.email}` : ''}
                      </option>
                    ))}
                </Select>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={editForm.isActive}
                  disabled={editingUser.id === authUser?.id}
                  onChange={(event) =>
                    setEditForm((prev) => ({ ...prev, isActive: event.target.checked }))
                  }
                  className="h-4 w-4 rounded border-input text-primary disabled:opacity-50"
                />
                Usuario ativo (inativar revoga todas as sessoes ativas)
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditingUser(null)}
                >
                  Cancelar
                </Button>
                <Button type="submit" loading={updateMutation.isPending}>
                  Salvar alteracoes
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Redefinir Senha */}
      {resettingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-border bg-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-foreground">
                  Redefinir senha
                </h3>
                <p className="text-sm text-muted-foreground">
                  Conta: <span className="font-medium text-foreground">{resettingUser.email}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResettingUser(null)}
                className="rounded-xl p-1.5 text-muted-foreground hover:bg-secondary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleResetSubmit} className="mt-5 space-y-4">
              {modalError && (
                <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
                  {modalError}
                </div>
              )}

              <div className="rounded-2xl border border-warning/30 bg-warning/10 p-3 text-xs text-warning-foreground">
                Ao redefinir a senha, todas as sessoes e tokens de renovacao desse usuario serao
                encerrados imediatamente.
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reset-password-new">Nova senha (minimo 8 caracteres)</Label>
                <Input
                  id="reset-password-new"
                  type="password"
                  required
                  minLength={8}
                  value={resetPassword}
                  onChange={(event) => setResetPassword(event.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reset-password-confirm">Confirmar nova senha</Label>
                <Input
                  id="reset-password-confirm"
                  type="password"
                  required
                  minLength={8}
                  value={resetPasswordConfirm}
                  onChange={(event) => setResetPasswordConfirm(event.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setResettingUser(null)}
                >
                  Cancelar
                </Button>
                <Button type="submit" loading={resetPasswordMutation.isPending}>
                  <KeyRound className="h-4 w-4" />
                  Redefinir senha
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
