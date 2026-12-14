# Importação de Cadastros do Sistema Legado (`bd_pibsmj`)

Este diretório contém o gerador de scripts SQL (**PostgreSQL**, compatível com o schema Prisma do MyChurch) para a importação inicial dos **cadastros** extraídos do dump MariaDB/MySQL do sistema antigo.

> **Aviso de Privacidade (LGPD):**  
> Os arquivos gerados em `generated/*.sql` contêm dados pessoais reais de membros (CPF, RG, telefone, endereço). Por isso, `generated/.gitignore` ignora `*.sql` para que esses dados **nunca sejam commitados no Git**.

---

## Inventário do Backup Legado (`bd_pibsmj`)

### Fase 1 — Cadastros (cobertos pelos scripts deste gerador)
| Tabela/Origem Legada | Registros | Destino no MyChurch (PostgreSQL) | Script Gerado |
|---|---:|---|---|
| `cadmem.cad_locfre` (`CARAMURU`) | 1 congregação | `branches` (`CONGREGATION`, vinculada à Matriz) | `01_branches.sql` |
| `cadmin` | 20 | `ministries` | `02_ministries.sql` |
| `cadope` | 85 (16 `C`, 69 `D`) | `transaction_categories` (`INCOME` / `EXPENSE`) | `03_transaction_categories.sql` |
| `cadmem` | 284 | `persons` + `members` | `04_persons_and_members.sql` |
| `cadmem.cad_nomfam` + `cadcas` | 134 grupos + 84 casamentos (47 pares completos em `cadmem`) | `families`, `family_members`, `person_relationships` (`SPOUSE_OF`) | `05_families_and_relationships.sql` |
| `caddir` | 1 registro (12 cargos preenchidos, vigência 2027) | `board_members` | `06_board_members.sql` |

### Fase 2 — Movimentações e Eventos (não incluídos nesta etapa inicial)
| Tabela Legada | Registros | Observação / Destino futuro |
|---|---:|---|
| `cadlan` | 9.383 | Lançamentos financeiros antigos (`transactions`) |
| `cadlan2` | 1.097 | Lançamentos recentes + metadados de conciliação OFX (`transactions` / `reconciliation_entries`) |
| `cadaut` | 216 | Autorizações/despesas previstas |
| `extope` | 17 | Regras auxiliares de extrato bancário |
| `cadeve` | 9 | Eventos históricos (`events`) |
| `cadcre` | 357 | Parcelamentos/inscrições em eventos (`event_registrations` / `payment_orders`) |
| `cadrec` | 859 | Recebimentos de parcelamentos |
| `cadcal` | 89 | Datas/observações do calendário |

### Tabelas legadas sem equivalência / descartadas
| Tabela Legada | Registros | Motivo |
|---|---:|---|
| `cadloc` | 4 | Locais físicos internos (`TEMPLO`, `SALAO SOCIAL`, etc.) sem tabela dedicada no schema |
| `cadpat` | 1 | Patrimônio (módulo não existe no schema atual) |
| `cadsen` | 2 | Senhas antigas em texto simples — **não importar** (usar autenticação segura do MyChurch) |
| `cfgsis` | 1 | Cor legada da UI antiga — usar `BrandingSettings` |
| `vw_lancamentos` | View | View legada derivada |

---

## Como Gerar os Scripts

Na raiz do repositório, aponte o script para o backup `.sql` ou `.sql.gz`:

```bash
node packages/database/scripts/legacy-import/generate-legacy-cadastros.mjs "C:/caminho/para/backup.sql.gz"
```

Os arquivos serão gerados em `packages/database/scripts/legacy-import/generated/`:
- `01_branches.sql`
- `02_ministries.sql`
- `03_transaction_categories.sql`
- `04_persons_and_members.sql`
- `05_families_and_relationships.sql`
- `06_board_members.sql`
- `00_run_all_cadastros.sql` (executa os 6 em ordem dentro de `BEGIN; ... COMMIT;`)

---

## Pré-requisitos e Execução no PostgreSQL

1. Garanta que o schema Prisma já foi aplicado e o seed inicial foi executado (deve existir uma filial com `type = 'HEADQUARTERS'`).
2. Todos os scripts são **idempotentes** (usam `WHERE NOT EXISTS` / `ON CONFLICT DO NOTHING`) e utilizam sintaxe PostgreSQL com colunas citadas (`"branchId"`, `"updatedAt"`, etc.).
3. Para executar tudo de uma vez via `psql`:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f packages/database/scripts/legacy-import/generated/00_run_all_cadastros.sql
```

Ou abra `00_run_all_cadastros.sql` (ou os arquivos `01` a `06` na sequência) em um cliente SQL como DBeaver ou pgAdmin conectado ao banco PostgreSQL do MyChurch.
