# Rev — Arquitetura Técnica (`ARCHITECTURE.md`)

> **Última atualização:** 2026-12-14

---

## 1. Visão Geral da Arquitetura

O **Rev** adota uma arquitetura enxuta, de baixa latência na América do Sul e sem exposição de credenciais no frontend:

```mermaid
flowchart LR
  User["Navegador do Usuário"] -->|"HTTPS (Static Assets)"| VercelCDN["Vercel Edge CDN\n(index.html, styles.css, app.js)"]
  User -->|"fetch('/api/users')"| VercelFn["Vercel Function (Node.js)\napi/users.js · Região gru1"]
  VercelFn -->|"PostgREST /rest/v1/users\n(env vars server-side)"| Supabase["Supabase PostgreSQL 17\nProjeto REV · Região sa-east-1"]
  GitHub["GitHub\nissoevinicius-ops/REV (main)"] -->|"Auto Deploy on Push"| VercelCDN
  GitHub -->|"Auto Deploy on Push"| VercelFn
```

### Princípios Arquiteturais
- **Proximidade geográfica:** Vercel Functions pinadas em **`gru1` (São Paulo)** via [`vercel.json`](../vercel.json), falando diretamente com o Supabase em **`sa-east-1` (São Paulo)**.
- **Fronteira de credenciais no servidor:** o navegador nunca acessa o Supabase diretamente nem carrega chaves em código cliente; todas as operações passam por `/api/users`, que lê `process.env` injetado pela Vercel.
- **Zero build step no frontend:** HTML, CSS e JS puros entregues direto pela CDN da Vercel, mantendo deploys em poucos segundos e facilidade máxima de inspeção.

---

## 2. Camada de Frontend

Arquivos na raiz do repositório:

| Arquivo | Responsabilidade |
|---|---|
| [`index.html`](../index.html) | Shell da aplicação: rail lateral fixo (`80px`), folha principal recuada, breadcrumb, status `Vercel · Supabase sa-east-1`, visão de `Configurações → Usuários` e modal de 3 campos (`Nome`, `Sobrenome`, `Email`). |
| [`styles.css`](../styles.css) | Design System **Apple HIG × Google Material 3** em modo **Light-only** (tokens CSS em `:root`, superfícies, tipografia `Inter`, micro-interações spring e tooltips flutuantes no hover). |
| [`app.js`](../app.js) | Roteamento leve por hash (`#configuracoes/usuarios`), sincronização das iniciais no topo (`syncTopUserInitials`), renderização com escape seguro contra XSS (`escapeHtml`) e fluxo CRUD contra `/api/users`. |

### Padrões de Interface & Iconografia
- **Rail Fixo (`80px`):** `padding: 16px 10px`, sem retração.
  - **Topo:** avatar circular (`36×36px`, gradiente porcelana-cobalto `#FFFFFF → #EBF2FE`, texto `#174EA6`) exibindo as iniciais do usuário + tooltip com nome completo no hover.
  - **Rodapé:** botão de **Configurações** (`40×40px`, `border-radius: 11px`) com engrenagem geométrica `D6` (`viewBox="0 0 24 24"`, 6 dentes simétricos, círculo interno `r="3"`, `stroke-width="1.75"`) e rotação mecânica de `30°` no hover / `60°` quando ativo.
- **Acessibilidade e Semântica:** `role="dialog"`, `aria-modal="true"`, `role="tooltip"`, fechamento do modal por `Escape` ou clique no backdrop, validação client-side e server-side.

---

## 3. Camada de Backend (Vercel Function)

Arquivo: [`api/users.js`](../api/users.js) — **Node.js Web Fetch Handler** (`export default { async fetch(request) { ... } }`), executando em `gru1` (Node.js `>=22`, padrão Vercel `26.x`).

### Contrato HTTP — `/api/users`

| Método | Entrada | Retorno de Sucesso | Erros Tratados |
|---|---|---|---|
| `GET /api/users` | — | `200 { users: [{ id, first_name, last_name, email }] }` (ordenado por `id ASC`) | `500` se env ausente ou falha de upstream |
| `POST /api/users` | JSON `{ first_name, last_name, email }` | `201 { user }` | `400` validação; `409` e-mail duplicado (`23505`) |
| `PATCH /api/users` | JSON `{ id, first_name, last_name, email }` | `200 { user }` | `400` ID ou campos inválidos; `409` e-mail duplicado |
| `DELETE /api/users?id=<id>` | Query param `id` (inteiro positivo) | `200 { ok: true }` | `400` ID inválido |

### Resolução de Variáveis de Ambiente
`getSupabaseConfig()` resolve a URL e a chave do Supabase a partir das variáveis injetadas pela Vercel (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` com fallback para `SUPABASE_ANON_KEY` e variantes `NEXT_PUBLIC_*`/`VITE_*`). Caso a chave seja um JWT legado (`eyJ...`), envia também o header `Authorization: Bearer`; para chaves modernas `sb_publishable_*`, envia o header `apikey` padrão do PostgREST.

### Telemetria (Vercel Custom Metrics)
Instrumentado via `@vercel/functions` (`4.0.0`, pinado em [`package.json`](../package.json)):
- `users.operations` (contador `1`, tags `{ operation: 'list' | 'create' | 'update' | 'delete', outcome: 'success' | 'validation_error' | 'conflict' | 'error' | 'misconfigured' }`)
- `users.duration_ms` (latência em ms, tag `{ operation }`)

---

## 4. Camada de Dados (Supabase PostgreSQL)

Banco gerenciado no projeto **`REV`** (`sa-east-1`, PostgreSQL `17.12`), com histórico de migrations espelhado em [`supabase/migrations/`](../supabase/migrations/).

### Tabela `public.users`
Definida em [`20261213170731_create_users_table.sql`](../supabase/migrations/20261213170731_create_users_table.sql):

| Coluna | Tipo | Restrições |
|---|---|---|
| `id` | `bigint` | `generated always as identity primary key` |
| `first_name` | `text` | `not null`, `char_length(btrim(first_name)) > 0` |
| `last_name` | `text` | `not null`, `char_length(btrim(last_name)) > 0` |
| `email` | `text` | `not null`, `position('@' in btrim(email)) > 1`, índice único case-insensitive `users_email_lower_idx` em `lower(btrim(email))` |
| `created_at` | `timestamptz` | `not null default now()` |

### Segurança de Banco (RLS)
- **RLS habilitado** (`alter table public.users enable row level security`), `0` alertas nos advisors de segurança do Supabase.
- **Princípio do menor privilégio (`20261214160405_harden_users_rls.sql` + `20261214161704_enable_email_otp_rls.sql`):** acesso de `anon` e `PUBLIC` totalmente revogado. Apenas `authenticated` tem acesso, validado por funções `SECURITY DEFINER` no schema `private` (`private.verified_auth_email()`, `private.is_registered_user()`, `private.users_count()`), garantindo que somente contas com e-mail verificado (`email` OTP ou `google`) e previamente cadastradas em `public.users` possam ler ou gerenciar registros (com bloqueio de auto-exclusão e exclusão do último usuário).

---

## 5. Pipeline de CI/CD e Ambientes

1. **Desenvolvimento / Edição:** alterações versionadas na branch `main` de `issoevinicius-ops/REV`.
2. **Deploy Automático:** o **Vercel GitHub App** detecta cada push na `main`, instala dependências via `package-lock.json`, publica os assets estáticos e implanta `api/users.js` em `gru1`.
3. **Variáveis de Ambiente:** mantidas exclusivamente na Vercel (veja contrato em [`.env.example`](../.env.example)), nunca commitadas no repositório público.
4. **Domínio & Proteção de Deploy:** Domínio customizado `https://rev.revbox.com.br` ativo via CNAME na Hostinger com SSL automático; Vercel SSO Protection ativo nos domínios `*.vercel.app` (`all_except_custom_domains`).
