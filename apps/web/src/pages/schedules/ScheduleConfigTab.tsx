import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Check, Church, Pencil, Plus, Power, Shield, Trash2, X } from 'lucide-react'
import { api } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  getErrorMessage,
  type BranchOption,
  type FeedbackMessage,
  type ServiceRoleRecord,
  type ServiceTypeRecord,
} from './types'

interface ScheduleConfigTabProps {
  branchId: string
  branches: BranchOption[]
  canManageAllBranches: boolean
  canManageSchedules: boolean
  serviceTypes: ServiceTypeRecord[]
  serviceRoles: ServiceRoleRecord[]
  onBranchChange: (branchId: string) => void
  onUpdated: () => void
}

export function ScheduleConfigTab({
  branchId,
  branches,
  canManageAllBranches,
  canManageSchedules,
  serviceTypes,
  serviceRoles,
  onBranchChange,
  onUpdated,
}: ScheduleConfigTabProps) {
  const [newTypeName, setNewTypeName] = useState('')
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null)
  const [editingTypeName, setEditingTypeName] = useState('')
  const [typeFeedback, setTypeFeedback] = useState<FeedbackMessage | null>(null)

  const [newRoleName, setNewRoleName] = useState('')
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null)
  const [editingRoleName, setEditingRoleName] = useState('')
  const [roleFeedback, setRoleFeedback] = useState<FeedbackMessage | null>(null)

  const createTypeMutation = useMutation({
    mutationFn: () =>
      api.post('/schedules/service-types', {
        branchId: branchId || undefined,
        name: newTypeName.trim(),
        isActive: true,
      }),
    onSuccess: () => {
      setNewTypeName('')
      setTypeFeedback({ type: 'success', message: 'Tipo de culto cadastrado.' })
      onUpdated()
    },
    onError: (error) => setTypeFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const updateTypeMutation = useMutation({
    mutationFn: (input: { id: string; name?: string; isActive?: boolean }) =>
      api.patch(`/schedules/service-types/${input.id}`, {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      }),
    onSuccess: () => {
      setEditingTypeId(null)
      setEditingTypeName('')
      setTypeFeedback({ type: 'success', message: 'Tipo de culto atualizado.' })
      onUpdated()
    },
    onError: (error) => setTypeFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const deleteTypeMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/schedules/service-types/${id}`),
    onSuccess: () => {
      setTypeFeedback({ type: 'success', message: 'Tipo de culto excluido.' })
      onUpdated()
    },
    onError: (error) => setTypeFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const createRoleMutation = useMutation({
    mutationFn: () =>
      api.post('/schedules/service-roles', {
        name: newRoleName.trim(),
      }),
    onSuccess: () => {
      setNewRoleName('')
      setRoleFeedback({ type: 'success', message: 'Funcao cadastrada.' })
      onUpdated()
    },
    onError: (error) => setRoleFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const updateRoleMutation = useMutation({
    mutationFn: (input: { id: string; name: string }) =>
      api.patch(`/schedules/service-roles/${input.id}`, {
        name: input.name.trim(),
      }),
    onSuccess: () => {
      setEditingRoleId(null)
      setEditingRoleName('')
      setRoleFeedback({ type: 'success', message: 'Funcao atualizada.' })
      onUpdated()
    },
    onError: (error) => setRoleFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  const deleteRoleMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/schedules/service-roles/${id}`),
    onSuccess: () => {
      setRoleFeedback({ type: 'success', message: 'Funcao excluida.' })
      onUpdated()
    },
    onError: (error) => setRoleFeedback({ type: 'error', message: getErrorMessage(error) }),
  })

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      {/* Tipos de culto */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Church className="h-5 w-5 text-primary" />
            Tipos de culto ({serviceTypes.length})
          </CardTitle>
          <CardDescription>
            Modelos de culto vinculados a filial (ex.: Culto de Domingo, Quarta de Oracao, EBD).
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {canManageAllBranches && branches.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="config-branch">Filial dos tipos de culto</Label>
              <Select
                id="config-branch"
                value={branchId}
                onChange={(e) => {
                  setTypeFeedback(null)
                  onBranchChange(e.target.value)
                }}
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {typeFeedback && (
            <div
              className={`rounded-[1.25rem] border px-4 py-3 text-sm ${
                typeFeedback.type === 'success'
                  ? 'border-success/20 bg-success/10 text-success'
                  : 'border-destructive/20 bg-destructive/10 text-destructive'
              }`}
            >
              {typeFeedback.message}
            </div>
          )}

          {canManageSchedules && (
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault()
                if (newTypeName.trim().length < 2) return
                setTypeFeedback(null)
                createTypeMutation.mutate()
              }}
            >
              <Input
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
                placeholder="Ex.: Culto de Celebracao, EBD, Culto de Oracao"
                className="flex-1"
                maxLength={120}
              />
              <Button
                type="submit"
                size="md"
                disabled={newTypeName.trim().length < 2}
                loading={createTypeMutation.isPending}
              >
                <Plus className="h-4 w-4" />
                Adicionar
              </Button>
            </form>
          )}

          {serviceTypes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/80 p-6 text-center text-sm text-muted-foreground">
              Nenhum tipo de culto cadastrado nesta filial.
            </div>
          ) : (
            <div className="space-y-2.5">
              {serviceTypes.map((item) => {
                const isEditing = editingTypeId === item.id

                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface/75 px-4 py-3"
                  >
                    {isEditing ? (
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <Input
                          value={editingTypeName}
                          onChange={(e) => setEditingTypeName(e.target.value)}
                          className="h-9 min-w-[180px] flex-1"
                          maxLength={120}
                          autoFocus
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={editingTypeName.trim().length < 2 || updateTypeMutation.isPending}
                          onClick={() =>
                            updateTypeMutation.mutate({ id: item.id, name: editingTypeName })
                          }
                        >
                          <Check className="h-4 w-4" />
                          Salvar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingTypeId(null)
                            setEditingTypeName('')
                          }}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {item.name}
                            </p>
                            <Badge variant={item.isActive ? 'success' : 'warning'}>
                              {item.isActive ? 'Ativo' : 'Inativo'}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {item.schedulesCount} escala(s) vinculada(s)
                          </p>
                        </div>

                        {canManageSchedules && (
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              title="Renomear"
                              onClick={() => {
                                setTypeFeedback(null)
                                setEditingTypeId(item.id)
                                setEditingTypeName(item.name)
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              title={item.isActive ? 'Desativar' : 'Ativar'}
                              disabled={updateTypeMutation.isPending}
                              onClick={() =>
                                updateTypeMutation.mutate({
                                  id: item.id,
                                  isActive: !item.isActive,
                                })
                              }
                            >
                              <Power className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                              disabled={!item.canDelete || deleteTypeMutation.isPending}
                              title={
                                item.canDelete
                                  ? 'Excluir tipo de culto'
                                  : 'Possui escalas vinculadas; desative em vez de excluir'
                              }
                              onClick={() => {
                                if (window.confirm(`Excluir o tipo de culto "${item.name}"?`)) {
                                  deleteTypeMutation.mutate(item.id)
                                }
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Funcoes de escala */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            Funcoes de escala ({serviceRoles.length})
          </CardTitle>
          <CardDescription>
            Papeis disponiveis para compor as vagas das escalas (ex.: Louvor, Som, Recepcao,
            Projecao, Diaconia).
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {roleFeedback && (
            <div
              className={`rounded-[1.25rem] border px-4 py-3 text-sm ${
                roleFeedback.type === 'success'
                  ? 'border-success/20 bg-success/10 text-success'
                  : 'border-destructive/20 bg-destructive/10 text-destructive'
              }`}
            >
              {roleFeedback.message}
            </div>
          )}

          {canManageSchedules && (
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault()
                if (newRoleName.trim().length < 2) return
                setRoleFeedback(null)
                createRoleMutation.mutate()
              }}
            >
              <Input
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder="Ex.: Louvor, Mesa de Som, Projecao, Recepcao"
                className="flex-1"
                maxLength={120}
              />
              <Button
                type="submit"
                size="md"
                disabled={newRoleName.trim().length < 2}
                loading={createRoleMutation.isPending}
              >
                <Plus className="h-4 w-4" />
                Adicionar
              </Button>
            </form>
          )}

          {serviceRoles.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border/80 p-6 text-center text-sm text-muted-foreground">
              Nenhuma funcao cadastrada ainda.
            </div>
          ) : (
            <div className="space-y-2.5">
              {serviceRoles.map((role) => {
                const isEditing = editingRoleId === role.id

                return (
                  <div
                    key={role.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface/75 px-4 py-3"
                  >
                    {isEditing ? (
                      <div className="flex flex-1 flex-wrap items-center gap-2">
                        <Input
                          value={editingRoleName}
                          onChange={(e) => setEditingRoleName(e.target.value)}
                          className="h-9 min-w-[180px] flex-1"
                          maxLength={120}
                          autoFocus
                        />
                        <Button
                          type="button"
                          size="sm"
                          disabled={editingRoleName.trim().length < 2 || updateRoleMutation.isPending}
                          onClick={() =>
                            updateRoleMutation.mutate({ id: role.id, name: editingRoleName })
                          }
                        >
                          <Check className="h-4 w-4" />
                          Salvar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingRoleId(null)
                            setEditingRoleName('')
                          }}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0 space-y-0.5">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {role.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {role.slotsCount} vaga(s) em escalas
                          </p>
                        </div>

                        {canManageSchedules && (
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              title="Renomear"
                              onClick={() => {
                                setRoleFeedback(null)
                                setEditingRoleId(role.id)
                                setEditingRoleName(role.name)
                              }}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                              disabled={!role.canDelete || deleteRoleMutation.isPending}
                              title={
                                role.canDelete
                                  ? 'Excluir funcao'
                                  : 'Possui vagas vinculadas em escalas'
                              }
                              onClick={() => {
                                if (window.confirm(`Excluir a funcao "${role.name}"?`)) {
                                  deleteRoleMutation.mutate(role.id)
                                }
                              }}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
