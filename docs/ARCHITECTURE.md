# Rev — Arquitetura Técnica (`ARCHITECTURE.md`)

> **Última atualização:** 2026-12-17

---

## 1. Visão Geral da Arquitetura

O **Rev** adota uma arquitetura enxuta, Zero-Trust, de baixa latência na América do Sul e sem exposição de segredos no frontend:

```mermaid
flowchart LR
  User["Navegador do Usuário"] -->|"HTTPS (Static + CSP/SRI)"| VercelCDN["Vercel Edge CDN\n(index.html, css/*, js/*)"]
  User -->|"OTP / Sessão\n(Publishable Key)"| GoTrue["Supabase Auth (GoTrue)\nEmail OTP 6–8 dígitos"]
  User -->|"WebRTC Audio + WSS\n(wss://*.jive.com · wss://*.goto.com)"| GoTo["GoTo Connect\n(WebRTC / OAuth 2.0 / Calls v2)"]
  User -->|"Bearer JWT\n/api/auth/* · /api/session · /api/users · /api/catalog · /api/prospect-queue · /api/prospects* · /api/goto/*"| VercelFn["Vercel Functions (Node.js)\nRegião gru1"]
  VercelFn -->|"OAuth 2.0 + REST\n(GOTO_CLIENT_ID / SECRET)"| GoTo
  VercelFn -->|"Promise.all: /auth/v1/user + /rest/v1/*\n(JWT do usuário · RLS Zero-Trust)"| Supabase["Supabase PostgreSQL 17\nProjeto REV · Região sa-east-1"]
  VercelFn -->|"SUPABASE_SECRET_KEY pós-AuthZ\nLookup, Upsert, Fila, Claim RPC & GoTo OAuth"| Catalog["public.company_catalog\npublic.prospect_queue\npublic.user_goto_connections\n(RLS deny-all)"]
  GitHub["GitHub\nissoevinicius-ops/REV (main)"] -->|"Auto Deploy on Push"| VercelCDN
  GitHub -->|"Auto Deploy on Push"| VercelFn
```

### Princípios Arquiteturais
- **Proximidade geográfica:** Vercel Functions pinadas em **`gru1` (São Paulo)** via [`vercel.json`](../vercel.json), falando diretamente com o Supabase em **`sa-east-1` (São Paulo)**.
- **Fronteira de credenciais no servidor:** o navegador recebe apenas `SUPABASE_URL` e a chave pública (`SUPABASE_PUBLISHABLE_KEY`) via `GET /api/auth-config`. `SUPABASE_SECRET_KEY` fica **exclusivamente** no servidor em `/api/auth/send-otp`, [`api/_lib/catalog.js`](../api/_lib/catalog.js), [`api/_lib/prospect-queue.js`](../api/_lib/prospect-queue.js) e [`api/_lib/goto.js`](../api/_lib/goto.js) (acessando tabelas `deny-all` somente após verificação de JWT + `hasModuleAccess` ou `state` HMAC). As credenciais GoTo (`GOTO_CLIENT_ID`, `GOTO_CLIENT_SECRET`, `GOTO_TOKEN_ENCRYPTION_KEY`) e os tokens OAuth criptografados por usuário ficam **exclusivamente** no servidor. Todas as demais operações de dados em `/api/users`, `/api/session` e `/api/prospects/*` usam o **JWT do próprio usuário** sob RLS.
- **Zero build step no frontend:** HTML, CSS e ES Modules nativos (`<script type="module">` para `js/main.js` + `<script defer>` com SRI `sha384` para `@supabase/supabase-js`) entregues direto pela CDN da Vercel com Security Headers (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`).

---

## 2. Camada de Frontend (Vanilla ES Modules)

Arquivos principais:

| Arquivo | Responsabilidade |
|---|---|
| [`index.html`](../index.html) | Auth Gate (Email → OTP), shell com rail fixo (`80px`), topbar contextual (nome do módulo ativo + pill **Conectar GoTo** + e-mail/Sair), módulo **Prospecção**, módulo `Configurações → Usuários` + `Base de empresas` + `Lista de prospecção`, `#no-modules-state`, modal de captura 1×, **Modal Centralizado de 3 Folhas** e **Pílula Flutuante de Ligação (`#call-dock`)**. |
| [`styles.css`](../styles.css) + [`css/prospects.css`](../css/prospects.css) + [`css/goto-callback.css`](../css/goto-callback.css) | Design System **Apple HIG × Google Material 3** em modo **Light-only** (tokens CSS, Auth Gate, checkboxes/pills de módulos, dropzone/progresso CSV, grid compacto de cartões de Prospecção, modal de lookup, Modal Centralizado de 3 Folhas, pílula flutuante *Dynamic Island* de ligação WebRTC, timeline vertical e janela de callback OAuth). |
| [`js/main.js`](../js/main.js) + [`js/goto-callback.js`](../js/goto-callback.js) | Entrypoint `<script type="module">` conectando Auth, API client, visibilidade do rail por `allowed_modules` e roteamento por hash; + script CSP-safe de `postMessage` do callback OAuth GoTo. |
| [`js/core/`](../js/core/) | `auth.js` (Auth Gate + SWR config), `api.js` (`apiFetch` com Bearer JWT), `dom.js` (`escapeHtml`, `getInitials`, `copyToClipboard`) e `csv.js` (parser CSV RFC-4180 streaming compartilhado). |
| [`js/modules/users/users.view.js`](../js/modules/users/users.view.js) | Submódulo `Configurações → Usuários` (CRUD autenticado com checkboxes de `allowed_modules`, pills de acesso e trava visual no próprio usuário). |
| [`js/modules/companies/companies-import.view.js`](../js/modules/companies/companies-import.view.js) | Submódulo `Configurações → Base de empresas` (validação de cabeçalho, parser CSV RFC-4180 em streaming no navegador e envio em lotes de 1.000 linhas com retry e cancelamento). |
| [`js/modules/prospect-list/prospect-list-import.view.js`](../js/modules/prospect-list/prospect-list-import.view.js) | Submódulo `Configurações → Lista de prospecção` (importação CSV em lotes com deduplicação entre lotes, substituição da fila pendente anterior e preservação do histórico já puxado). |
| [`js/modules/prospects/`](../js/modules/prospects/) | `dictionary.js` (humanização dos 12 campos da base + deduplicação de contatos), `prospects.api.js`, `prospects.view.js` (grid compacto sem estágios + botão **Buscar próximo** atômico da fila + status GoTo na topbar), `capture.modal.js` (busca por ID/CNPJ com múltiplos resultados), `goto.oauth.js` (popup OAuth 2.0 por usuário), `call.dock.js` (pílula flutuante não-bloqueante no centro superior estilo *Dynamic Island* com WebRTC + WebSocket GoTo, Mudo, Encerrar e cronômetro) e `prospect.drawer.js` (Modal Centralizado de 3 Folhas). |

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
| [`api/catalog.js`](../api/catalog.js) | `GET/POST` | `Bearer <JWT>` + `settings` | `GET` retorna contagem total e última atualização de `public.company_catalog` (zero PII); `POST` gerencia importação em lotes (`stage` em `company_catalog_staging`, `finalize` com troca atômica via RPC e `cancel` para limpeza). |
| [`api/prospect-queue.js`](../api/prospect-queue.js) | `GET/POST` | `Bearer <JWT>` + (`settings` ou `prospects` no `GET`) | `GET` retorna `pending_count`, `pulled_count` e `last_imported_at` de `public.prospect_queue`; `POST` (restrito a `settings`) substitui a fila pendente quando `replace_pending: true` e insere lotes de até 1.000 linhas preservando histórico. |
| [`api/prospects/next.js`](../api/prospects/next.js) | `POST` | `Bearer <JWT>` + `prospects` | Executa `claim_next_prospect(p_user_id)` atomicamente (`FOR UPDATE SKIP LOCKED`), pula empresas já existentes em `public.prospects` e retorna o novo prospect criado. |
| [`api/prospects/lookup.js`](../api/prospects/lookup.js) | `GET` | `Bearer <JWT>` + `prospects` | Consulta exata por ID ou CNPJ em `public.company_catalog` (`api/_lib/catalog.js`) + marca `already_imported` contra `public.prospects`. |
| [`api/prospects/index.js`](../api/prospects/index.js) | `GET/POST/PATCH` | `Bearer <JWT>` + `prospects` | Lista prospecções, cria 1× (re-consultando `public.company_catalog` no servidor antes de gravar) e atualiza `notes` / `owner_user_id`. |
| [`api/prospects/[id].js`](../api/prospects/%5Bid%5D.js) | `GET/PATCH` | `Bearer <JWT>` + `prospects` | Single-fetch com embedding PostgREST (`prospect`, `contacts`, `interactions`, `tickets`) para o modal de 3 folhas e atualização de `notes` / `owner_user_id`. |
| [`api/prospects/[id]/contacts.js`](../api/prospects/%5Bid%5D/contacts.js) | `POST/DELETE` | `Bearer <JWT>` + `prospects` | Cadastra e remove contatos adicionais encontrados na empresa (dispara evento `contact_added` via trigger). |
| [`api/prospects/[id]/phone-status.js`](../api/prospects/%5Bid%5D/phone-status.js) | `PATCH/DELETE` | `Bearer <JWT>` + `prospects` | Marca ou limpa validação de telefone (`valid`/`invalid`) por `(prospect_id, phone_digits)` cobrindo Folha 1 e Folha 2, com trigger automático na timeline. |
| [`api/prospects/[id]/tickets.js`](../api/prospects/%5Bid%5D/tickets.js) | `POST/PATCH/DELETE` | `Bearer <JWT>` + `prospects` | Gerencia links HTTPS de tickets de suporte monitorados no prospect (`monitoring` / `closed`, extrai ID para exibição e dispara eventos na timeline via trigger). |
| [`api/prospects/[id]/interactions.js`](../api/prospects/%5Bid%5D/interactions.js) | `POST` | `Bearer <JWT>` + `prospects` | Registra interações manuais (`whatsapp`, `call`, `email`, `meeting`, `note`) na timeline vertical. |
| [`api/goto/oauth.js`](../api/goto/oauth.js) | `GET/POST/DELETE` | `Bearer <JWT>` + `prospects` | Consulta status de conexão GoTo do usuário, gera URL OAuth (`state` HMAC-SHA256) e desconecta a conta. |
| [`api/goto/oauth/callback.js`](../api/goto/oauth/callback.js) | `GET` | Pública (HMAC `state` validado) | Troca `code` por `access_token` + `refresh_token`, resolve linha primária, persiste tokens criptografados em `public.user_goto_connections` e notifica o popup via [`js/goto-callback.js`](../js/goto-callback.js). |
| [`api/goto/call.js`](../api/goto/call.js) | `POST` | `Bearer <JWT>` + `prospects` | Normaliza telefone E.164, dispara chamada Click-to-Call na GoTo (`calls/v2/calls`) usando o token/linha do usuário e registra evento `call` na timeline. |
| [`api/goto/webrtc.js`](../api/goto/webrtc.js) | `POST` | `Bearer <JWT>` + `prospects` | Sinalização WebRTC server-side por usuário (`session`, `call`, `hangup`, `log`) mantendo `GOTO_*` e tokens OAuth isolados do navegador. |

### Helpers Compartilhados
- [`api/_lib/auth.js`](../api/_lib/auth.js): fast-fail local de JWT + `Promise.all` em GoTrue (`/auth/v1/user`) e PostgREST (`/rest/v1/users`) com checagem estrita de sessão, allowlist e `hasModuleAccess()`.
- [`api/_lib/catalog.js`](../api/_lib/catalog.js): lookup exato por ID/CNPJ (`LIMIT 25`), estatísticas (`HEAD count=exact`) e upsert idempotente em lote em `public.company_catalog` usando `SUPABASE_SECRET_KEY` exclusivamente no servidor após verificação de JWT + permissão de módulo.
- [`api/_lib/prospect-queue.js`](../api/_lib/prospect-queue.js): estatísticas da fila, substituição da fila pendente + inserção em lote e execução da RPC atômica `claim_next_prospect`.
- [`api/_lib/prospects.js`](../api/_lib/prospects.js): seletores PostgREST, hidratação em memória de usuários e validadores compartilhados pelos endpoints `/api/prospects/*`.
- [`api/_lib/goto.js`](../api/_lib/goto.js): cliente GoTo Connect OAuth 2.0 por usuário (criptografia AES-256-GCM em repouso via HKDF, `state` assinado por HMAC-SHA256, refresh com single-flight lock por `userId`, descoberta de linha primária e sinalização Click-to-Call / WebRTC).

### Telemetria (Vercel Custom Metrics)
Instrumentado via `@vercel/functions` (`4.0.0`, pinado em [`package.json`](../package.json)):
- `users.operations` / `users.duration_ms`
- `auth.session` / `auth.session_duration_ms`
- `auth.send_otp` / `auth.send_otp_duration_ms`
- `catalog.stats` / `catalog.stats_duration_ms`
- `catalog.import` / `catalog.import_duration_ms`
- `prospect_queue.stats` / `prospect_queue.stats_duration_ms`
- `prospect_queue.import` / `prospect_queue.import_duration_ms`
- `prospects.claim_next` / `prospects.claim_next_duration_ms`
- `prospects.lookup` / `prospects.lookup_duration_ms`
- `prospects.operations` / `prospects.duration_ms`
- `goto.call` / `goto.call_duration_ms`
- `goto.webrtc` / `goto.webrtc_duration_ms`
- `goto.oauth` / `goto.oauth_duration_ms`
- `goto.oauth_callback` / `goto.oauth_callback_duration_ms`

---

## 4. Camada de Dados (Supabase PostgreSQL)

Banco gerenciado no projeto **`REV`** (`sa-east-1`, PostgreSQL `17.12`), com histórico de migrations espelhado em [`supabase/migrations/`](../supabase/migrations/).

### Tabela `public.users`
Definida em [`20261213170731_create_users_table.sql`](../supabase/migrations/20261213170731_create_users_table.sql) e endurecida por [`20261214160405_harden_users_rls.sql`](../supabase/migrations/20261214160405_harden_users_rls.sql), [`20261214161704_enable_email_otp_rls.sql`](../supabase/migrations/20261214161704_enable_email_otp_rls.sql), [`20261215190435_add_user_allowed_modules.sql`](../supabase/migrations/20261215190435_add_user_allowed_modules.sql) e [`20261216165301_rename_opportunities_to_prospects.sql`](../supabase/migrations/20261216165301_rename_opportunities_to_prospects.sql) (permissões por módulo `allowed_modules text[]` com valores `prospects` e `settings`, validadas por `private.has_module_access()`).

### Tabela `public.prospects`
Definida inicialmente em [`20261214194330_create_opportunities_table.sql`](../supabase/migrations/20261214194330_create_opportunities_table.sql) e renomeada em [`20261216165301_rename_opportunities_to_prospects.sql`](../supabase/migrations/20261216165301_rename_opportunities_to_prospects.sql):
- **Sem carga da base completa** (armazena apenas empresas puxadas pelo usuário) e **sem coluna de estágio/funil**.
- **Unicidade estrita por `empresa_id_digits`** (`UNIQUE`), permitindo múltiplos IDs sob um mesmo CNPJ.
- Snapshot das 12 colunas originais + `origin` (`'queue'` | `'catalog'`), `notes` (`<= 4000`), `owner_user_id`, `created_by_user_id`, `source_row_number`, `created_at` e `updated_at` (trigger `private.set_updated_at()`).
- **RLS Zero-Trust:** `anon` e `PUBLIC` revogados; `authenticated` limitado a `SELECT`, `INSERT` e `UPDATE` validados por `(select private.has_module_access('prospects'))`.

### Tabelas `public.prospect_contacts` & `public.prospect_interactions`
Definidas inicialmente em [`20261215142920_add_opportunity_contacts_and_interactions.sql`](../supabase/migrations/20261215142920_add_opportunity_contacts_and_interactions.sql), ajustadas por [`20261215150705_remove_planilha_wording.sql`](../supabase/migrations/20261215150705_remove_planilha_wording.sql) e renomeadas/endurecidas em [`20261216165301_rename_opportunities_to_prospects.sql`](../supabase/migrations/20261216165301_rename_opportunities_to_prospects.sql):
- **`prospect_contacts`**: contatos adicionais descobertos na empresa (`name`, `role`, `phone`, `email`, `created_by_user_id`) vinculados por FK `ON DELETE CASCADE` e protegidos por `(select private.has_module_access('prospects'))`.
- **`prospect_interactions`**: timeline vertical append-only (`SELECT` e `INSERT` apenas para `source = 'manual'` com `private.has_module_access('prospects')`); eventos `source = 'system'` (`imported`, `owner_changed`, `notes_updated`, `contact_added`) são gravados atomicamente por triggers `SECURITY DEFINER` com texto neutro (`"Prospecção importada da base de origem."`).

### Tabela `public.company_catalog`
Definida em [`20261216131235_create_company_catalog_table.sql`](../supabase/migrations/20261216131235_create_company_catalog_table.sql) e endurecida em [`20261216131255_harden_company_catalog_zero_trust.sql`](../supabase/migrations/20261216131255_harden_company_catalog_zero_trust.sql):
- Armazena a base corporativa importada via CSV (~186k empresas) com índices exatos em `empresa_id_digits` (`UNIQUE`) e `empresa_cnpj_digits`.
- **RLS Zero-Trust (`deny-all`):** `anon` e `authenticated` bloqueados; leitura e upsert em lote mediados exclusivamente por [`api/_lib/catalog.js`](../api/_lib/catalog.js) após validação de JWT + `hasModuleAccess()`.

### Tabela `public.prospect_queue` & RPCs Atômicas
Definidas em [`20261216173744_create_prospect_queue_and_claim_rpc.sql`](../supabase/migrations/20261216173744_create_prospect_queue_and_claim_rpc.sql) e endurecidas em [`20261216174419_harden_prospect_queue_rpc.sql`](../supabase/migrations/20261216174419_harden_prospect_queue_rpc.sql):
- Fila FIFO de prospecção com os mesmos 12 campos do CSV, `status` (`'pending' | 'pulled' | 'skipped'`), índice único parcial em `empresa_id_digits` (`WHERE status = 'pending'`), índice FIFO parcial (`source_row_number ASC NULLS LAST, id ASC`).
- **RLS Zero-Trust (`deny-all`):** acesso exclusivo via `service_role` em [`api/_lib/prospect-queue.js`](../api/_lib/prospect-queue.js).
- **RPCs (`SECURITY DEFINER`, `SET search_path = ''`, restritas a `service_role`):** `public.import_prospect_queue_batch` (substituição transacional da fila pendente + insert idempotente) e `public.claim_next_prospect(p_user_id)` (`FOR UPDATE SKIP LOCKED` + filtro `NOT EXISTS` em `public.prospects`).

### Tabela `public.user_goto_connections`
Definida em [`20261216213542_create_user_goto_connections_table.sql`](../supabase/migrations/20261216213542_create_user_goto_connections_table.sql):
- Armazena a conexão OAuth 2.0 GoTo Connect individual de cada usuário (`user_id` PK FK `ON DELETE CASCADE`, `encrypted_refresh_token`, `encrypted_access_token`, `access_token_expires_at`, `primary_line_id`, `primary_line_number`, `primary_line_name`, `organization_id`).
- **RLS Zero-Trust (`deny-all`):** `anon`, `PUBLIC` e `authenticated` revogados; acesso exclusivo via `SUPABASE_SECRET_KEY` em [`api/_lib/goto.js`](../api/_lib/goto.js), com tokens criptografados em repouso via `AES-256-GCM` + `HKDF`.

---

## 5. Pipeline de CI/CD, Segurança e Ambientes

1. **Desenvolvimento / Edição:** alterações versionadas na branch `main` de `issoevinicius-ops/REV`.
2. **Deploy Automático:** o **Vercel GitHub App** detecta cada push na `main`, instala dependências via `package-lock.json`, publica os assets estáticos e implanta as functions em `gru1`.
3. **Variáveis de Ambiente:** mantidas exclusivamente na Vercel (veja contrato em [`.env.example`](../.env.example)), nunca commitadas no repositório público.
4. **Domínio, Headers & Proteção de Deploy:** Domínio customizado `https://rev.revbox.com.br` ativo via CNAME na Hostinger com SSL automático e Security Headers (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`) em [`vercel.json`](../vercel.json); Vercel SSO Protection ativo nos domínios `*.vercel.app` (`all_except_custom_domains`).
