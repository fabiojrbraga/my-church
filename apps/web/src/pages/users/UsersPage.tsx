import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { History, Landmark, Lock, ShieldCheck } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth.store'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { AuditLogsTab } from './AuditLogsTab'
import { BoardMembersTab } from './BoardMembersTab'
import { UsersTab } from './UsersTab'
import type { UsersLookupsResponse } from './types'

type UsersModuleTab = 'users' | 'board' | 'audit'

export function UsersPage() {
  const authUser = useAuthStore((state) => state.user)
  const [activeTab, setActiveTab] = useState<UsersModuleTab>('users')

  const isAllowed =
    authUser?.role === 'SUPER_ADMIN' || authUser?.role === 'BRANCH_ADMIN'

  const lookupsQuery = useQuery({
    queryKey: ['users', 'lookups', 'root'],
    enabled: isAllowed,
    queryFn: () =>
      api.get<UsersLookupsResponse>('/users/lookups').then((response) => response.data),
  })

  if (!isAllowed) {
    return (
      <div className="page-grid">
        <Card>
          <CardHeader>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
              <Lock className="h-6 w-6" />
            </div>
            <CardTitle className="mt-2">Acesso restrito</CardTitle>
            <CardDescription>
              O modulo de usuarios, diretoria e auditoria esta disponivel apenas para Super
              Administradores e Administradores de Filial.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    )
  }

  const lookups = lookupsQuery.data

  return (
    <div className="page-grid">
      {/* Cabecalho e abas */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info">Administracao e seguranca</Badge>
              {lookups && (
                <Badge variant="outline">
                  {lookups.canManageAllBranches ? 'Visao global de filiais' : 'Escopo da sua filial'}
                </Badge>
              )}
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-foreground">
              Usuarios, Diretoria e Auditoria
            </h2>
            <p className="text-sm text-muted-foreground">
              Controle de acessos ao sistema, composicao da diretoria e trilha de auditoria.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={activeTab === 'users' ? 'default' : 'secondary'}
              onClick={() => setActiveTab('users')}
            >
              <ShieldCheck className="h-4 w-4" />
              Usuarios e permissoes
            </Button>
            <Button
              type="button"
              variant={activeTab === 'board' ? 'default' : 'secondary'}
              onClick={() => setActiveTab('board')}
            >
              <Landmark className="h-4 w-4" />
              Diretoria e conselho
            </Button>
            <Button
              type="button"
              variant={activeTab === 'audit' ? 'default' : 'secondary'}
              onClick={() => setActiveTab('audit')}
            >
              <History className="h-4 w-4" />
              Auditoria
            </Button>
          </div>
        </CardContent>
      </Card>

      {activeTab === 'users' && <UsersTab lookups={lookups} />}
      {activeTab === 'board' && <BoardMembersTab lookups={lookups} />}
      {activeTab === 'audit' && <AuditLogsTab />}
    </div>
  )
}
