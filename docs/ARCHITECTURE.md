# Rev — Arquitetura Técnica (`ARCHITECTURE.md`)

> **Última atualização:** 2026-12-14

---

## 1. Visão Geral da Arquitetura

O **Rev** adota uma arquitetura enxuta, Zero-Trust, de baixa latência na América do Sul e sem exposição de segredos no frontend:

```mermaid
flowchart LR
  User["Navegador do Usuário"] -->|"HTTPS (Static + CSP/SRI)"| VercelCDN["Vercel Edge CDN\n(index.html, styles.css, app.js)"]
  User -->|"OTP / Sessão\n(Publishable Key)"| GoTrue["Supabase Auth (GoTrue)\nEmail OTP 6–8 dígitos"]
  User -->|"Bearer JWT\n/api/auth/* · /api/session · /api/users"| VercelFn["Vercel Functions (Node.js)\nRegião gru1"]
  VercelFn -->|"Promise.all: /auth/v1/user + /rest/v1/users\n(JWT do usuário · SUPABASE_SECRET_KEY só em send-otp)"| Supabase["Supabase PostgreSQL 17\nProjeto REV · Região sa-east-1"]
  GitHub["GitHub\nissoevinicius-ops/REV (main)"] -->|"Auto Deploy on Push"| VercelCDN
  GitHub -->|"Auto Deploy on Push"| VercelFn
```

### Princípios Arquiteturais
- **Proximidade geográfica:** Vercel Functions pinadas em **`gru1` (São Paulo)** via [`vercel.json`](../vercel.json), falando diretamente com o Supabase em **`sa-east-1` (São Paulo)**.
- **Fronteira de credenciais no servidor:** o navegador recebe apenas `SUPABASE_URL` e a chave pública (`SUPABASE_PUBLISHABLE_KEY`) via `GET /api/auth-config` (para o SDK `@supabase/supabase-js` verificar OTP e gerenciar sessão). `SUPABASE_SECRET_KEY` fica **exclusivamente** no servidor em `/api/auth/send-otp` para checar a allowlist antes de disparar e-mails, e todas as operações de dados em `/api/users` e `/api/session` usam o **JWT do próprio usuário** sob RLS.
- **Zero build step no frontend:** HTML, CSS e JS puros entregues direto pela CDN da Vercel com `<script defer>`, SRI (`sha384`) e Security Headers (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`).

---

## 2. Camada de Frontend

Arquivos na raiz do repositório:

| Arquivo | Responsabilidade |
|---|---|
| [`index.html`](../index.html) | Auth Gate (Email → OTP 6–8 dígitos), shell com rail lateral fixo (`80px`), topbar (`Rev` à esquerda + e-mail/Sair à direita), visão de `Configurações → Usuários` e modal de 3 campos (`Nome`, `Sobrenome`, `Email`). |
| [`styles.css`](../styles.css) | Design System **Apple HIG × Google Material 3** em modo **Light-only** (tokens CSS, Auth Gate `380×412px` com animação GPU no wordmark `Rev`, micro-interações spring e tooltips flutuantes no hover). |
| [`app.js`](../app.js) | Fluxo Auth Gate (`checking` → `unauthenticated` → `otp_sent` → `authenticated` / `unauthorized`), cache SWR de `/api/auth-config` em `localStorage`, roteamento por hash (`#configuracoes/usuarios`), escape seguro contra XSS (`escapeHtml`) e CRUD autenticado contra `/api/users`. |

### Padrões de Interface & Iconografia
- **Rail Fixo (`80px`):** `padding: 16px 10px`, sem retração.
  - **Topo:** medalhão circular (`36×36px`, gradiente porcelana-cobalto `#FFFFFF → #EBF2FE`, texto `#174EA6`) exibindo as iniciais do usuário autenticado + tooltip com nome completo no hover + retorno à Home com 1 clique.
  - **Rodapé:** botão de **Configurações** (`40×40px`, `border-radius: 11px`) com engrenagem geométrica `D6` (`viewBox="0 0 24 24"`, 6 dentes simétricos, círculo interno `r="3"`, `stroke-width="1.75"`) e rotação mecânica de `30°` no hover / `60°` ativa.
- **Topbar (`48px`):** wordmark **`Rev`** fixo à esquerda e e-mail do usuário autenticado + botão **`Sair`** à direita.
- **Acessibilidade e Semântica:** `role="dialog"`, `aria-modal="true"`, `role="tooltip"`, fechamento do modal por `Escape`, suporte a `prefers-reduced-motion: reduce`.

---

## 3. Camada de Backend (Vercel Functions)

Todos os endpoints executam em **Node.js Web Fetch Handler** na região `gru1` (Node.js `>=22`).

### Endpoints

| Rota | Método | Autenticação | Responsabilidade |
|---|---|---|---|
| [`api/auth-config.js`](../api/auth-config.js) | `GET` | Pública | Retorna `{ supabaseUrl, supabaseKey }` (chaves públicas) com `Cache-Control: public, max-age=300, stale-while-revalidate=86400`. |
| [`api/auth/send-otp.js`](../api/auth/send-otp.js) | `POST` | Pública (Allowlist server-side) | Verifica `public.users` via `SUPABASE_SECRET_KEY`; só dispara OTP no GoTrue se o e-mail existir, retornando `200 { ok: true }` neutro (anti-enumeração). |
| [`api/session.js`](../api/session.js) | `GET` | `Bearer <JWT>` | Valida sessão via `authenticateRequest()` e retorna `{ user }` (ou `{ user, users }` quando `?include=users` no boot de `#configuracoes/usuarios`), com `Cache-Control: no-store`. |
| [`api/users.js`](../api/users.js) | `GET/POST/PATCH/DELETE` | `Bearer <JWT>` | CRUD de `public.users` sob o JWT do usuário + RLS (`Cache-Control: no-store`). |

### Helper Compartilhado (`api/_lib/auth.js`)
`authenticateRequest(request)` executa:
1. **Fast-fail local:** descarta tokens ausentes, malformados ou com `exp` expirado (`401`) antes de acionar o Supabase.
2. **Validação paralela (`Promise.all`):** consulta `GET /auth/v1/user` (GoTrue) e `GET /rest/v1/users` (PostgREST sob RLS) usando o mesmo `Bearer <JWT>`.
3. **Ordem estrita de checagem:** valida primeiro `authRes.ok` (`401`), `!is_anonymous`, provider `email` ou `google` verificado (`app_metadata`) e `email_confirmed_at` (`403`), e só então confirma presença na allowlist `public.users` (`403`).

### Resolução de Variáveis de Ambiente
- `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` (com fallbacks `SUPABASE_ANON_KEY`, `NEXT_PUBLIC_*` e `VITE_*`) em `getSupabaseConfig()`.
- `SUPABASE_SECRET_KEY` (fallback `SUPABASE_SERVICE_ROLE_KEY`) exclusivamente em `api/auth/send-otp.js`.

### Telemetria (Vercel Custom Metrics)
Instrumentado via `@vercel/functions` (`4.0.0`, pinado em [`package.json`](../package.json)):
- `users.operations` e `users.duration_ms` em [`api/users.js`](../api/users.js)
- `auth.session` e `auth.session_duration_ms` em [`api/session.js`](../api/session.js)
- `auth.send_otp` e `auth.send_otp_duration_ms` em [`api/auth/send-otp.js`](../api/auth/send-otp.js)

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
- **RLS habilitado** (`alter table public.users enable row level security`).
- **Princípio do menor privilégio (`20261214160405_harden_users_rls.sql` + `20261214161704_enable_email_otp_rls.sql`):** acesso de `anon` e `PUBLIC` totalmente revogado. Apenas `authenticated` tem acesso, validado por funções `SECURITY DEFINER` no schema `private` (`private.verified_auth_email()`, `private.is_registered_user()`, `private.users_count()`), garantindo que somente contas com e-mail verificado (`email` OTP ou `google`) e previamente cadastradas em `public.users` possam ler ou gerenciar registros (com bloqueio de auto-exclusão e exclusão do último usuário).

---

## 5. Pipeline de CI/CD, Segurança e Ambientes

1. **Desenvolvimento / Edição:** alterações versionadas na branch `main` de `issoevinicius-ops/REV`.
2. **Deploy Automático:** o **Vercel GitHub App** detecta cada push na `main`, instala dependências via `package-lock.json`, publica os assets estáticos e implanta as functions em `gru1`.
3. **Variáveis de Ambiente:** mantidas exclusivamente na Vercel (veja contrato em [`.env.example`](../.env.example)), nunca commitadas no repositório público.
4. **Domínio, Headers & Proteção de Deploy:** Domínio customizado `https://rev.revbox.com.br` ativo via CNAME na Hostinger com SSL automático e Security Headers (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`) em [`vercel.json`](../vercel.json); Vercel SSO Protection ativo nos domínios `*.vercel.app` (`all_except_custom_domains`).
