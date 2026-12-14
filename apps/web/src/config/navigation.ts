import type { LucideIcon } from 'lucide-react'
import {
  Building2,
  Calendar,
  Church,
  ClipboardList,
  KeyRound,
  LayoutDashboard,
  Music2,
  QrCode,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react'

export type NavigationStatus = 'active' | 'planned'

export interface NavigationItem {
  to: string
  label: string
  description: string
  icon: LucideIcon
  status: NavigationStatus
  highlights: [string, string, string]
  allowedRoles?: string[]
}

interface NavigationSection {
  title: string
  items: NavigationItem[]
}

export const navigationSections: NavigationSection[] = [
  {
    title: 'Visao geral',
    items: [
      {
        to: '/dashboard',
        label: 'Dashboard',
        description: 'Resumo operacional, acesso rapido e visao consolidada da igreja.',
        icon: LayoutDashboard,
        status: 'active',
        highlights: [
          'Resumo da operacao por unidade e equipe.',
          'Acesso rapido aos fluxos mais usados.',
          'Indicadores prontos para crescer com os proximos modulos.',
        ],
      },
    ],
  },
  {
    title: 'Gestao',
    items: [
      {
        to: '/membros',
        label: 'Membros',
        description: 'Cadastros, familias, historico ministerial e acompanhamento pastoral.',
        icon: Users,
        status: 'active',
        highlights: [
          'Cadastro completo de membros com dados pessoais e eclesiasticos.',
          'Filtros por filial, categoria e status para consulta rapida.',
          'Edicao, mudanca de status e exclusao protegida por vinculos.',
        ],
      },
      {
        to: '/filiais',
        label: 'Filiais',
        description: 'Administracao da matriz, filiais e congregacoes em um unico painel.',
        icon: Building2,
        status: 'active',
        highlights: [
          'Hierarquia entre matriz, filiais e congregacoes.',
          'CRUD completo com status, validacoes e exclusao protegida.',
          'Base pronta para permissoes e indicadores por filial.',
        ],
      },
      {
        to: '/eventos',
        label: 'Eventos',
        description: 'Agenda, inscricoes e acompanhamento de participacao.',
        icon: Calendar,
        status: 'active',
        highlights: [
          'Eventos publicos ou internos com status operacional.',
          'Estrutura preparada para inscricoes e pagamentos.',
          'Fluxos focados em publicacao simples e acompanhamento claro.',
        ],
      },
      {
        to: '/ministerios',
        label: 'Ministerios',
        description: 'Gestao de equipes, lideranca e atuacao por unidade.',
        icon: Church,
        status: 'active',
        highlights: [
          'Vinculo de membros e lideres por ministerio.',
          'Estrutura reutilizavel para eventos e escalas.',
          'Navegacao desenhada para expansao modular.',
        ],
      },
      {
        to: '/escalas',
        label: 'Escalas',
        description: 'Planejamento de cultos, funcoes e confirmacao de participacao.',
        icon: ClipboardList,
        status: 'active',
        highlights: [
          'Tipos de culto, funcoes e vagas com confirmacao de participacao.',
          'Gestao de disponibilidade mensal e alerta automatico de indisponibilidade.',
          'Publicacao, duplicacao e historico completo de escalas por unidade.',
        ],
      },
      {
        to: '/tesouraria',
        label: 'Tesouraria',
        description: 'Contas, lancamentos, dizimos e ofertas, contratos, conciliacao e relatorios.',
        icon: Wallet,
        status: 'active',
        highlights: [
          'Lancamentos financeiros, dizimos e ofertas com fluxo completo por filial.',
          'Conciliacao bancaria com IA, contratos e relatorios consolidados.',
          'Contas bancarias e plano de categorias integrados com auditoria.',
        ],
      },
      {
        to: '/enderecos-pix',
        label: 'Pix publico',
        description:
          'Cadastro de codigos copia e cola identificados para publicacao e banners com QR code.',
        icon: QrCode,
        status: 'active',
        highlights: [
          'Identificadores publicos sem espacos ou caracteres especiais.',
          'Expiracao automatica para ocultar codigos vencidos da pagina publica.',
          'Logo opcional para banners impressos em PDF ou JPG.',
        ],
      },
      {
        to: '/escalas-musica',
        label: 'Louvor',
        description: 'Repertorio, escalas musicais, funcoes e modo ensaio do ministerio de louvor.',
        icon: Music2,
        status: 'active',
        highlights: [
          'Banco de musicas com tom, BPM, cifra, letra e links de referencia.',
          'Escalas de louvor com funcoes musicais, confirmacoes e repertorio ordenado.',
          'Modo ensaio dedicado para visualizacao rapida de letras e cifras.',
        ],
      },
      {
        to: '/usuarios',
        label: 'Usuarios e diretoria',
        description: 'Contas de acesso, diretoria, conselho e trilha de auditoria.',
        icon: ShieldCheck,
        status: 'active',
        allowedRoles: ['SUPER_ADMIN', 'BRANCH_ADMIN'],
        highlights: [
          'Gestao de usuarios, papeis de acesso e redefinicao de senhas por unidade.',
          'Registro de mandatos da diretoria e do conselho fiscal da igreja.',
          'Consulta a trilha de auditoria com filtros por acao, entidade e periodo.',
        ],
      },
    ],
  },
]

export const utilityNavigationItems: NavigationItem[] = [
  {
    to: '/minha-conta',
    label: 'Minha conta',
    description: 'Dados de acesso e alteracao de senha do seu usuario.',
    icon: KeyRound,
    status: 'active',
    highlights: [
      'Atualize sua senha de acesso com validacao da senha atual.',
      'Outras sessoes ativas sao encerradas automaticamente ao trocar a senha.',
      'Disponivel para todos os usuarios autenticados do painel.',
    ],
  },
  {
    to: '/configuracoes',
    label: 'Identidade visual',
    description: 'Setup white label com marca, cores, dados publicos e links institucionais.',
    icon: Settings,
    status: 'active',
    allowedRoles: ['SUPER_ADMIN'],
    highlights: [
      'Marca e cores aplicadas em runtime no admin e no site publico.',
      'Dados publicos centralizados para comunicacao institucional.',
      'Acesso restrito ao super administrador da instalacao.',
    ],
  },
]

export const navigationItems = [
  ...navigationSections.flatMap((section) => section.items),
  ...utilityNavigationItems,
]

export const quickActionItems = navigationItems.filter((item) =>
  ['/membros', '/eventos', '/escalas', '/enderecos-pix', '/tesouraria'].includes(item.to),
)

export function findNavigationItem(pathname: string) {
  return navigationItems.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))
}
