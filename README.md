# Rev

Aplicação web SaaS construída com estética refinada inspirada nas diretrizes **Apple Human Interface Guidelines (HIG)** e **Google Material 3**, hospedada na **Vercel** e integrada ao banco **PostgreSQL no Supabase** (ambos em São Paulo — `gru1` / `sa-east-1`).

> **Documentação viva para humanos e agentes de IA:**
> - [AGENTS.md](./AGENTS.md) — Acordo de trabalho, regras de design fechadas, política de segurança e uso obrigatório da skill `rev-preflight`.
> - [docs/PROJECT_STATE.md](./docs/PROJECT_STATE.md) — Estado atual do projeto, histórico cronológico de evoluções, limitações conhecidas e próximos passos.
> - [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Arquitetura técnica, fluxos de autenticação e API, schema SQL, security headers e variáveis de ambiente.

---

## O que está construído hoje

- **Infraestrutura ponta a ponta conectada:**
  - **GitHub (`issoevinicius-ops/REV`)** vinculado ao projeto **`rev`** na **Vercel** (deploy automático a cada `git push` na branch `main`).
  - Domínio customizado **`https://rev.revbox.com.br`** com SSL/TLS automático e cabeçalhos de segurança (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`).
  - **Supabase** projeto **`REV`** (`sa-east-1`, PostgreSQL 17) conectado à Vercel via variáveis de ambiente gerenciadas e SMTP customizado da Hostinger.
- **Auth Gate (Email OTP 6–8 dígitos + Allowlist):**
  - Acesso bloqueado por padrão até validação Zero-Trust da sessão no servidor (`/api/session`).
  - Disparo de código OTP protegido no servidor (`/api/auth/send-otp`), enviando e-mail apenas para endereços previamente cadastrados em `public.users` (com resposta neutra anti-enumeração).
- **Topbar & Barra Lateral Minimalista (Rail Fixo `80px`, Light-only):**
  - Topbar com wordmark **`Rev`** à esquerda e e-mail do usuário autenticado + botão **`Sair`** à direita.
  - Topo do rail com **iniciais do usuário autenticado** em medalhão circular tonal (1 clique retorna à Home, tooltip com nome completo no hover).
  - Rodapé limpo contendo somente o ícone de **Configurações** (engrenagem geométrica `D6` de 6 dentes com micro-rotação mecânica de `30°`/`60°`), sem retração e sem alternador de tema.
- **Módulo `Oportunidades` (`#oportunidades` — tela padrão pós-login):**
  - Grid responsivo de cartões (sem estágios/Kanban) traduzindo e humanizando os 12 campos da planilha corporativa (Title Case, pills de plano, chips de canais de venda e logística, contatos deduplicados com Copiar/WhatsApp/E-mail).
  - Modal **Nova oportunidade** com consulta sob demanda na planilha por ID ou CNPJ via **Google Sheets API v4 (Service Account)** (`/api/opportunities/lookup`), trava única estritamente por `empresa_id` e suporte a múltiplos resultados por CNPJ.
  - Slide-over Drawer lateral para editar **Responsável** e **Notas** e acionar contatos em 1 clique.
- **Módulo `Configurações → Usuários`:**
  - Clicar na engrenagem abre a visão de **Usuários** conectada ao Supabase via `/api/users` (protegida por JWT + RLS).
  - CRUD completo (listar, criar, editar e excluir) com formulário estritamente enxuto de **3 campos**: **Nome**, **Sobrenome** e **Email**, e proteção contra auto-exclusão ou exclusão do último usuário.

---

## Stack & Estrutura do Repositório

```text
REV/
├── index.html                                         # Auth Gate (Email OTP), rail 80px, Oportunidades, Usuários, Modal e Drawer
├── styles.css                                         # Design System Apple HIG × Google Material 3 (Light-only)
├── css/
│   └── opportunities.css                              # Estilos do módulo Oportunidades (cartões, modal de busca, drawer)
├── js/
│   ├── main.js                                        # Entrypoint ES Module (auth, roteamento #oportunidades / #configuracoes/usuarios)
│   ├── core/                                          # auth.js, api.js, dom.js
│   └── modules/
│       ├── users/users.view.js                        # Submódulo Configurações → Usuários
│       └── opportunities/                             # dictionary.js, opportunities.api.js, opportunities.view.js, capture.modal.js, opportunity.drawer.js
├── api/
│   ├── _lib/
│   │   ├── auth.js                                    # Helper Zero-Trust (fast-fail JWT + GoTrue + PostgREST paralelo)
│   │   └── sheets.js                                  # Cliente nativo Google Sheets API v4 (Service Account JWT + cache A2:B)
│   ├── auth/
│   │   └── send-otp.js                                # Disparo de OTP restrito à allowlist public.users
│   ├── opportunities/
│   │   ├── index.js                                   # GET, POST (re-validação no Sheets + 1x por ID), PATCH
│   │   └── lookup.js                                  # GET ?q=<id|cnpj> sob demanda na planilha
│   ├── auth-config.js                                 # Configuração pública do Supabase (SWR)
│   ├── session.js                                     # Validação de sessão (+ ?include=users)
│   └── users.js                                       # Vercel Function CRUD /api/users + Custom Metrics
├── supabase/
│   └── migrations/
│       ├── 20261213170731_create_users_table.sql      # Tabela inicial public.users
│       ├── 20261214160405_harden_users_rls.sql        # Revogação de anon e RLS via schema private
│       ├── 20261214161704_enable_email_otp_rls.sql    # Suporte a Email OTP e Google OAuth no RLS
│       └── 20261214194330_create_opportunities_table.sql # Tabela public.opportunities (1x por empresa_id, sem estágios, RLS)
├── docs/
│   ├── ARCHITECTURE.md                                # Arquitetura, contratos de API, schema e segurança
│   └── PROJECT_STATE.md                               # Estado vivo, evoluções, limitações e roadmap
├── AGENTS.md                                          # Diretrizes para agentes de IA e contrato de trabalho
├── CLAUDE.md                                          # Ponteiro para AGENTS.md
├── .env.example                                       # Nomes das variáveis de ambiente (sem valores/segredos)
├── package.json                                       # Dependências de runtime (@vercel/functions)
├── package-lock.json                                  # Lockfile pinado
└── vercel.json                                        # Pin de região gru1 + Security Headers (CSP, X-Frame-Options)
```

---

## Variáveis de Ambiente e Segurança

Este repositório é **público**. **Nenhum segredo, token, chave de API, URL compartilhável com token ou e-mail pessoal/corporativo** deve ser versionado no Git.

As credenciais de integração da Vercel com o **Supabase** e a **Google Sheets API v4 (Service Account / GCP)** ficam armazenadas exclusivamente como variáveis criptografadas no projeto `rev` da Vercel (veja o contrato de nomes em [`.env.example`](./.env.example)).

---

## Fluxo de Deploy

Qualquer alteração enviada para a branch `main` dispara automaticamente o build e o deploy de produção na Vercel (`https://rev.revbox.com.br`):

1. Edite o código (e, se houver alteração de banco, aplique a migration no Supabase e salve o `.sql` correspondente em `supabase/migrations/`).
2. Atualize [`docs/PROJECT_STATE.md`](./docs/PROJECT_STATE.md) (e [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) / `README.md` se houver mudança estrutural).
3. Faça `commit` e `push` para `origin/main` após auditar que nenhum dado sensível entrou no diff.