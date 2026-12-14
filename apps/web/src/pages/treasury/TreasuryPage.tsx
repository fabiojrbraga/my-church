import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  HeartHandshake,
  Landmark,
  Repeat,
  Settings2,
} from 'lucide-react'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ContractsTab } from './ContractsTab'
import { ReconciliationTab } from './ReconciliationTab'
import { ReportsTab } from './ReportsTab'
import { TithesOfferingsTab } from './TithesOfferingsTab'
import { TransactionsTab } from './TransactionsTab'
import { TreasuryConfigTab } from './TreasuryConfigTab'
import type { TreasuryLookupsResponse } from './types'

type TreasuryTab =
  | 'transactions'
  | 'reconciliation'
  | 'tithes-offerings'
  | 'contracts'
  | 'reports'
  | 'config'

export function TreasuryPage() {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<TreasuryTab>('transactions')
  const [selectedBranchId, setSelectedBranchId] = useState('')

  const lookupsQuery = useQuery({
    queryKey: ['treasury-lookups', selectedBranchId],
    queryFn: () =>
      api
        .get<TreasuryLookupsResponse>('/treasury/lookups', {
          params: selectedBranchId ? { branchId: selectedBranchId } : undefined,
        })
        .then((r) => r.data),
  })

  useEffect(() => {
    if (!selectedBranchId && lookupsQuery.data?.activeBranchId) {
      setSelectedBranchId(lookupsQuery.data.activeBranchId)
    }
  }, [selectedBranchId, lookupsQuery.data?.activeBranchId])

  const lookups = lookupsQuery.data
  const branchId = selectedBranchId || lookups?.activeBranchId || ''

  return (
    <div className="page-grid">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={activeTab === 'transactions' ? 'default' : 'secondary'}
            onClick={() => setActiveTab('transactions')}
          >
            <ArrowLeftRight className="h-4 w-4" />
            Lancamentos
          </Button>
          <Button
            type="button"
            variant={activeTab === 'reconciliation' ? 'default' : 'secondary'}
            onClick={() => setActiveTab('reconciliation')}
          >
            <Landmark className="h-4 w-4" />
            Conciliacao bancaria
          </Button>
          <Button
            type="button"
            variant={activeTab === 'tithes-offerings' ? 'default' : 'secondary'}
            onClick={() => setActiveTab('tithes-offerings')}
          >
            <HeartHandshake className="h-4 w-4" />
            Dizimos e ofertas
          </Button>
          <Button
            type="button"
            variant={activeTab === 'contracts' ? 'default' : 'secondary'}
            onClick={() => setActiveTab('contracts')}
          >
            <Repeat className="h-4 w-4" />
            Contratos recorrentes
          </Button>
          <Button
            type="button"
            variant={activeTab === 'reports' ? 'default' : 'secondary'}
            onClick={() => setActiveTab('reports')}
          >
            <BarChart3 className="h-4 w-4" />
            Relatorios e fechamento
          </Button>
          <Button
            type="button"
            variant={activeTab === 'config' ? 'default' : 'secondary'}
            onClick={() => setActiveTab('config')}
          >
            <Settings2 className="h-4 w-4" />
            Contas e categorias
          </Button>
        </div>

        <Button asChild variant="outline" size="sm">
          <Link to="/ministerios">
            Gerenciar ministerios
            <ArrowRight className="h-4 w-4" />
          </Link>
        </Button>
      </div>

      {lookups && lookups.ministries.length === 0 && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="text-sm">
                <p className="font-semibold text-foreground">
                  Nenhum ministerio ativo cadastrado nesta filial
                </p>
                <p className="text-muted-foreground">
                  Lancamentos de debito/saida exigem um ministerio vinculado. Cadastre os
                  ministerios antes de conciliar saidas.
                </p>
              </div>
            </div>
            <Button asChild size="sm" variant="secondary">
              <Link to="/ministerios">Cadastrar ministerios</Link>
            </Button>
          </CardContent>
        </Card>
      )}

      {activeTab === 'transactions' && (
        <TransactionsTab
          key={branchId}
          branchId={branchId}
          lookups={lookups}
          onBranchChange={(nextBranchId) => setSelectedBranchId(nextBranchId)}
          onGoToConfig={() => setActiveTab('config')}
        />
      )}

      {activeTab === 'reconciliation' && (
        <ReconciliationTab
          branchId={branchId}
          lookups={lookups}
          onBranchChange={(nextBranchId) => setSelectedBranchId(nextBranchId)}
          onGoToConfig={() => setActiveTab('config')}
        />
      )}

      {activeTab === 'tithes-offerings' && (
        <TithesOfferingsTab
          key={branchId}
          branchId={branchId}
          lookups={lookups}
          onBranchChange={(nextBranchId) => setSelectedBranchId(nextBranchId)}
          onGoToConfig={() => setActiveTab('config')}
        />
      )}

      {activeTab === 'contracts' && (
        <ContractsTab
          key={branchId}
          branchId={branchId}
          lookups={lookups}
          onBranchChange={(nextBranchId) => setSelectedBranchId(nextBranchId)}
          onGoToConfig={() => setActiveTab('config')}
        />
      )}

      {activeTab === 'reports' && (
        <ReportsTab
          key={branchId}
          branchId={branchId}
          lookups={lookups}
          onBranchChange={(nextBranchId) => setSelectedBranchId(nextBranchId)}
        />
      )}

      {activeTab === 'config' && (
        <TreasuryConfigTab
          branchId={branchId}
          branches={lookups?.branches ?? []}
          canManageAllBranches={Boolean(lookups?.canManageAllBranches)}
          onBranchChange={(nextBranchId) => setSelectedBranchId(nextBranchId)}
          onUpdated={() => {
            queryClient.invalidateQueries({ queryKey: ['treasury-lookups'] })
            queryClient.invalidateQueries({ queryKey: ['treasury-transactions'] })
          }}
        />
      )}
    </div>
  )
}
