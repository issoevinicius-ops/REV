# Rev — Arquitetura Técnica (`ARCHITECTURE.md`)

> **Última atualização:** 2026-12-16

---

## 1. Visão Geral da Arquitetura

O **Rev** adota uma arquitetura enxuta, Zero-Trust, de baixa latência na América do Sul e sem exposição de segredos no frontend:

```mermaid
flowchart LR
  User["Navegador do Usuário"] -->|"HTTPS (Static + CSP/SRI)"| VercelCDN["Vercel Edge CDN\n(index.html, css/*, js/*)"]
  User -->|"OTP / Sessão\n(Publishable Key)"| GoTrue["Supabase Auth (GoTrue)\nEmail OTP 6–8 dígitos"]
  User -->|"Bearer JWT\n/api/auth/* · /api/session · /api/users · /api/catalog/* · /api/opportunities*"| VercelFn["Vercel Functions (Node.js)\nRegião gru1"]
  VercelFn -->|"Promise.all: /auth/v1/user + /rest/v1/*\n(JWT do usuário · RLS Zero-Trust)"| Supabase["Supabase PostgreSQL 17\nProjeto REV · Região sa-east-1"]
  VercelFn -->|"SUPABASE_SECRET_KEY pós-AuthZ\nLookup exato + Upsert em lote"| Catalog["public.company_catalog\n(RLS deny-all para anon/authenticated)"]
  GitHub["GitHub\nissoevinicius-ops/REV (main)"] -->|"Auto Deploy on Push"| VercelCDN
  GitHub -->|"Auto Deploy on Push"| VercelFn
```

### Princípios Arquiteturais
- **Proximidade geográfica:** Vercel Functions pinadas em **`gru1` (São Paulo)** via [`vercel.json`](../vercel.json), falando diretamente com o Supabase em **`sa-east-1` (São Paulo)**.
- **Fronteira de credenciais no servidor:** o navegador recebe apenas `SUPABASE_URL` e a chave pública (`SUPABASE_PUBLISHABLE_KEY`) via `GET /api/auth-config`. `SUPABASE_SECRET_KEY` fica **exclusivamente** no servidor em `/api/auth/send-otp` e [`api/_lib/catalog.js`](../api/_lib/catalog.js) (acessando `public.company_catalog` somente após verificação de JWT + `hasModuleAccess`), e todas as demais operações de dados em `/api/users`, `/api/session` e `/api/opportunities/*` usam o **JWT do próprio usuário** sob RLS.
- **Zero build step no frontend:** HTML, CSS e ES Modules nativos (`<script type="module">` para `js/main.js` + `<script defer>` com SRI `sha384` para `@supabase/supabase-js`) entregues direto pela CDN da Vercel com Security Headers (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`).

---

## 2. Camada de Frontend (Vanilla ES Modules)

Arquivos principais:

| Arquivo | Responsabilidade |
|---|---|
| [`index.html`](../index.html) | Auth Gate (Email → OTP), shell com rail fixo (`80px`), topbar contextual (nome do módulo ativo + e-mail/Sair), módulo **Oportunidades**, módulo `Configurações → Usuários` + `Base de empresas`, `#no-modules-state`, modal de captura 1× e **Modal Centralizado de 3 Folhas**. |
| [`styles.css`](../styles.css) + [`css/opportunities.css`](../css/opportunities.css) | Design System **Apple HIG × Google Material 3** em modo **Light-only** (tokens CSS, Auth Gate, checkboxes/pills de módulos, dropzone/progresso CSV, grid compacto de cartões de Oportunidades, modal de lookup, Modal Centralizado de 3 Folhas e timeline vertical). |
| [`js/main.js`](../js/main.js) | Entrypoint `<script type="module">` conectando Auth, API client, visibilidade do rail por `allowed_modules`, roteamento por hash (`#oportunidades`, `#configuracoes/usuarios`, `#configuracoes/base` e fallback `#no-modules-state`) e módulos. |
| [`js/core/`](../js/core/) | `auth.js` (Auth Gate + SWR config), `api.js` (`apiFetch` com Bearer JWT) e `dom.js` (`escapeHtml`, `getInitials`, `copyToClipboard`). |
| [`js/modules/users/users.view.js`](../js/modules/users/users.view.js) | Submódulo `Configurações → Usuários` (CRUD autenticado com checkboxes de `allowed_modules`, pills de acesso e trava visual no próprio usuário). |
| [`js/modules/companies/companies-import.view.js`](../js/modules/companies/companies-import.view.js) | Submódulo `Configurações → Base de empresas` (validação de cabeçalho, parser CSV RFC-4180 em streaming no navegador e envio em lotes de 1.000 linhas com retry e cancelamento). |
| [`js/modules/opportunities/`](../js/modules/opportunities/) | `dictionary.js` (humanização dos 12 campos da base + deduplicação de contatos), `opportunities.api.js`, `opportunities.view.js` (grid compacto sem estágios), `capture.modal.js` (busca por ID/CNPJ com múltiplos resultados) e `opportunity.drawer.js` (Modal Centralizado de 3 Folhas: importação, contatos adicionais + registrar interação com `Nota`, timeline vertical e responsável no rodapé). |

---

## 3. Camada de Backend (Vercel Functions)

Todos os endpoints executam em **Node.js Web Fetch Handler** na região `gru1` (Node.js `>=22`).

### Endpoints

| Rota | Método | Autenticação | Responsabilidade |
|---|---|---|---|
| [`api/auth-config.js`](../api/auth-config.js) | `GET` | Pública | Retorna `{ supabaseUrl, supabaseKey }` com `Cache-Control: public, max-age=300, stale-while-revalidate=86400`. |
| [`api/auth/send-otp.js`](../api/auth/send-otp.js) | `POST` | Pública (Allowlist server-side) | Verifica `public.users` via `SUPABASE_SECRET_KEY`; só dispara OTP no GoTrue se o e-mail existir, retornando `200 { ok: true }` neutro. |
| [`api/session.js`](../api/session.js) | `GET` | `Bearer <JWT>` | Valida sessão via `authenticateRequest()` e retorna `{ user }` (ou `{ user, users }` quando `?include=users`), com `Cache-Control: no-store`. |
| [`api/users.js`](../api/users.js) | `GET/POST/PATCH/DELETE` | `Bearer <JWT>` (`settings` em `POST/PATCH/DELETE`) | `GET` retorna usuários para hidratação de sessão/responsável; `POST/PATCH/DELETE` exigem módulo `settings` (`403` caso contrário), validam `allowed_modules` e impedem auto-remoção de `settings` (`Cache-Control: no-store`). |
| [`api/catalog/stats.js`](../api/catalog/stats.js) | `GET` | `Bearer <JWT>` + `settings` | Retorna contagem total e última atualização de `public.company_catalog` (zero PII). |
| [`api/catalog/import.js`](../api/catalog/import.js) | `POST` | `Bearer <JWT>` + `settings` | Recebe lotes de até 1.000 linhas (teto 2,5 MB), deduplica por `empresa_id_digits` e executa upsert idempotente em `public.company_catalog`. |
| [`api/opportunities/lookup.js`](../api/opportunities/lookup.js) | `GET` | `Bearer <JWT>` + `opportunities` | Consulta exata por ID ou CNPJ em `public.company_catalog` (`api/_lib/catalog.js`) + marca `already_imported` contra `public.opportunities`. |
| [`api/opportunities/index.js`](../api/opportunities/index.js) | `GET/POST/PATCH` | `Bearer <JWT>` + `opportunities` | Lista oportunidades, cria 1× (re-consultando `public.company_catalog` no servidor antes de gravar) e atualiza `notes` / `owner_user_id`. |
| [`api/opportunities/[id].js`](../api/opportunities/%5Bid%5D.js) | `GET/PATCH` | `Bearer <JWT>` + `opportunities` | Single-fetch com embedding PostgREST (`opportunity`, `contacts`, `interactions`) para o modal de 3 folhas e atualização de `notes` / `owner_user_id`. |
| [`api/opportunities/[id]/contacts.js`](../api/opportunities/%5Bid%5D/contacts.js) | `POST/DELETE` | `Bearer <JWT>` + `opportunities` | Cadastra e remove contatos adicionais encontrados na empresa (dispara evento `contact_added` via trigger). |
| [`api/opportunities/[id]/interactions.js`](../api/opportunities/%5Bid%5D/interactions.js) | `POST` | `Bearer <JWT>` + `opportunities` | Registra interações manuais (`whatsapp`, `call`, `email`, `meeting`, `note`) na timeline vertical. |

### Helpers Compartilhados
- [`api/_lib/auth.js`](../api/_lib/auth.js): fast-fail local de JWT + `Promise.all` em GoTrue (`/auth/v1/user`) e PostgREST (`/rest/v1/users`) com checagem estrita de sessão, allowlist e `hasModuleAccess()`.
- [`api/_lib/catalog.js`](../api/_lib/catalog.js): lookup exato por ID/CNPJ (`LIMIT 25`), estatísticas (`HEAD count=exact`) e upsert idempotente em lote em `public.company_catalog` usando `SUPABASE_SECRET_KEY` exclusivamente no servidor após verificação de JWT + permissão de módulo.
- [`api/_lib/opportunities.js`](../api/_lib/opportunities.js): seletores PostgREST, hidratação em memória de usuários e validadores compartilhados pelos endpoints `/api/opportunities/*`.

### Telemetria (Vercel Custom Metrics)
Instrumentado via `@vercel/functions` (`4.0.0`, pinado em [`package.json`](../package.json)):
- `users.operations` / `users.duration_ms`
- `auth.session` / `auth.session_duration_ms`
- `auth.send_otp` / `auth.send_otp_duration_ms`
- `catalog.stats` / `catalog.stats_duration_ms`
- `catalog.import` / `catalog.import_duration_ms`
- `opportunities.lookup` / `opportunities.lookup_duration_ms`
- `opportunities.operations` / `opportunities.duration_ms`

---

## 4. Camada de Dados (Supabase PostgreSQL)

Banco gerenciado no projeto **`REV`** (`sa-east-1`, PostgreSQL `17.12`), com histórico de migrations espelhado em [`supabase/migrations/`](../supabase/migrations/).

### Tabela `public.users`
Definida em [`20261213170731_create_users_table.sql`](../supabase/migrations/20261213170731_create_users_table.sql) e endurecida por [`20261214160405_harden_users_rls.sql`](../supabase/migrations/20261214160405_harden_users_rls.sql), [`20261214161704_enable_email_otp_rls.sql`](../supabase/migrations/20261214161704_enable_email_otp_rls.sql) e [`20261215190435_add_user_allowed_modules.sql`](../supabase/migrations/20261215190435_add_user_allowed_modules.sql) (permissões por módulo `allowed_modules text[]` validadas por `private.has_module_access()`).

### Tabela `public.opportunities`
Definida em [`20261214194330_create_opportunities_table.sql`](../supabase/migrations/20261214194330_create_opportunities_table.sql) e endurecida por [`20261215190435_add_user_allowed_modules.sql`](../supabase/migrations/20261215190435_add_user_allowed_modules.sql):
- **Sem carga da base completa** (armazena apenas empresas puxadas pelo usuário) e **sem coluna de estágio/funil**.
- **Unicidade estrita por `empresa_id_digits`** (`UNIQUE`), permitindo múltiplos IDs sob um mesmo CNPJ.
- Snapshot das 12 colunas originais + `notes` (`<= 4000`), `owner_user_id`, `created_by_user_id`, `source_row_number`, `created_at` e `updated_at` (trigger `private.set_updated_at()`).
- **RLS Zero-Trust:** `anon` e `PUBLIC` revogados; `authenticated` limitado a `SELECT`, `INSERT` e `UPDATE` validados por `(select private.has_module_access('opportunities'))`.

### Tabelas `public.opportunity_contacts` & `public.opportunity_interactions`
Definidas em [`20261215142920_add_opportunity_contacts_and_interactions.sql`](../supabase/migrations/20261215142920_add_opportunity_contacts_and_interactions.sql), ajustadas por [`20261215150705_remove_planilha_wording.sql`](../supabase/migrations/20261215150705_remove_planilha_wording.sql) e endurecidas por [`20261215190435_add_user_allowed_modules.sql`](../supabase/migrations/20261215190435_add_user_allowed_modules.sql):
- **`opportunity_contacts`**: contatos adicionais descobertos na empresa (`name`, `role`, `phone`, `email`, `created_by_user_id`) vinculados por FK `ON DELETE CASCADE` e protegidos por `(select private.has_module_access('opportunities'))`.
- **`opportunity_interactions`**: timeline vertical append-only (`SELECT` e `INSERT` apenas para `source = 'manual'` com `private.has_module_access('opportunities')`); eventos `source = 'system'` (`imported`, `owner_changed`, `notes_updated`, `contact_added`) são gravados atomicamente por triggers `SECURITY DEFINER` com texto neutro (`"Oportunidade importada da base de origem."`).

---

## 5. Pipeline de CI/CD, Segurança e Ambientes

1. **Desenvolvimento / Edição:** alterações versionadas na branch `main` de `issoevinicius-ops/REV`.
2. **Deploy Automático:** o **Vercel GitHub App** detecta cada push na `main`, instala dependências via `package-lock.json`, publica os assets estáticos e implanta as functions em `gru1`.
3. **Variáveis de Ambiente:** mantidas exclusivamente na Vercel (veja contrato em [`.env.example`](../.env.example)), nunca commitadas no repositório público.
4. **Domínio, Headers & Proteção de Deploy:** Domínio customizado `https://rev.revbox.com.br` ativo via CNAME na Hostinger com SSL automático e Security Headers (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`) em [`vercel.json`](../vercel.json); Vercel SSO Protection ativo nos domínios `*.vercel.app` (`all_except_custom_domains`).
