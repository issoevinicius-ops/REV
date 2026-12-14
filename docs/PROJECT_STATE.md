# Rev — Estado Atual do Projeto (`PROJECT_STATE.md`)

> **Última atualização:** 2026-12-14  
> **Branch principal:** `main` (`issoevinicius-ops/REV`)  
> **URL de Produção:** `https://rev.revbox.com.br` (domínio customizado ativo com HTTPS · alias `https://rev-two-chi.vercel.app` protegido por Vercel SSO)

---

## 1. Resumo Executivo (Onde Estamos)

A base de infraestrutura, o domínio customizado (`rev.revbox.com.br`), o design da barra lateral SaaS minimalista e o primeiro módulo funcional conectado ponta a ponta (**`Configurações → Usuários`**) estão construídos, integrados ao **Supabase** e publicados em produção na **Vercel**.

| Camada | Recurso | Região / Stack | Status |
|---|---|---|---|
| **Repositório** | `issoevinicius-ops/REV` (GitHub, público) | Branch `main` | Sincronizado e vinculado à Vercel |
| **Frontend + API** | Projeto **`rev`** na Vercel (`issoevinicius-8212's projects`) | `gru1` (São Paulo) · Static + Node.js Function | **READY** (`dpl_3maLomHZkXkkmguBDcqEtXzLGRyr` · commit `bc2820b`) |
| **Domínio & DNS** | `rev.revbox.com.br` (DNS na Hostinger → CNAME Vercel) | SSL/TLS automático (Vercel) | **Verificado e Ativo** (`HTTP/2 200` + HSTS) |
| **Banco de Dados** | Projeto **`REV`** no Supabase (`ISSOEVINICIUS`) | `sa-east-1` (São Paulo) · PostgreSQL `17.12` | **ACTIVE_HEALTHY** · 1 tabela (`public.users`) |
| **Integração Env** | 9 variáveis de ambiente (`SUPABASE_*`, `NEXT_PUBLIC_SUPABASE_*`, `VITE_SUPABASE_*`) | `production`, `preview`, `development` | Configuradas na Vercel (encrypted) |

---

## 2. Histórico Cronológico de Evoluções

1. **Provisionamento & Integração Inicial (2026-12-11):**
   - Criado o projeto **`REV`** no Supabase (`ISSOEVINICIUS`, região `sa-east-1`).
   - Criado o projeto **`rev`** na Vercel (`issoevinicius-8212's projects`), autorizado o Vercel GitHub App para `issoevinicius-ops/REV` e configuradas todas as variáveis de ambiente de integração entre Vercel e Supabase.
2. **Primeira Barra Lateral SaaS — Teste de Deploy (`d9b4c8a`, 2026-12-11):**
   - Protótipo inicial estilo Apple HIG × Google Material 3 com navegação expandida, retração `⌘B`, Command Palette `⌘K` e seletor de tema; validou o pipeline automático GitHub → Vercel.
3. **Simplificação para Rail Minimalista Fixo (`6329a42`, 2026-12-11):**
   - Removida a retração e todos os módulos fictícios; barra passou para rail fixo (`80px`) com ícones e rótulos apenas no hover.
4. **Módulo `Configurações → Usuários` + Backend Supabase (`5a33704`, 2026-12-13):**
   - Aplicada migration `20261213170731_create_users_table` criando `public.users` (`id`, `first_name`, `last_name`, `email`, `created_at`) com índice único case-insensitive em `email` e RLS ativo (`0` alertas nos advisors de segurança).
   - Inserido o usuário inicial do Vinicius diretamente no banco de produção no Supabase.
   - Criada a Vercel Function [`api/users.js`](../api/users.js) na região `gru1` com suporte completo a `GET`, `POST`, `PATCH` e `DELETE` + Custom Metrics (`users.operations`, `users.duration_ms`).
   - Implementada a tela `Configurações → Usuários` e o modal de cadastro estritamente com **Nome**, **Sobrenome** e **Email**, validados ponta a ponta em produção (criação, listagem, exclusão e persistência após reload).
5. **Refinamento Final do Rail e Redesenho do Ícone de Configurações (`eaaccba`, 2026-12-13):**
   - Eliminado o logo `R` no topo, substituído por um medalhão circular tonal com as **iniciais do usuário** (sincronizadas dinamicamente com `/api/users`).
   - Eliminado o nome do usuário no rodapé e **desfeito completamente** todo o código/estilo de modo escuro e toggle de luz.
   - Subagentes especialistas em design (**Apple HIG** e **Google Material 3**) diagnosticaram desalinhamento concêntrico no SVG antigo e projetaram a nova engrenagem geométrica `D6` de 6 dentes (`viewBox="0 0 24 24"`, traço `1.75px`, micro-rotação `30°` no hover / `60°` ativa).
   - Deploy `dpl_3Ju6vTjsipN4X3rjUzQH5frYd8Yx` publicado com status `READY`.
6. **Documentação Completa no GitHub & Skill `rev-preflight` (2026-12-14):**
   - Espelhada a migration SQL em `supabase/migrations/`, adicionados `.env.example`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/PROJECT_STATE.md` e `docs/ARCHITECTURE.md`.
   - Criada a skill global **`rev-preflight`** para pré-voo automático em todas as próximas sessões.
7. **Domínio Customizado `rev.revbox.com.br` Ativo (2026-12-14):**
   - Adicionado `rev.revbox.com.br` ao projeto `rev` na Vercel e configurado `CNAME` na Hostinger (`36a0f1166f6576d5.vercel-dns-017.com`).
   - DNS propagado, domínio verificado na Vercel (`misconfigured: false`) e certificado SSL/TLS ativo (`HTTP/2 200`).
8. **Autenticação por Código no E-mail (OTP 6 dígitos) + Endurecimento RLS Zero-Trust (2026-12-14):**
   - Aplicadas migrations `20261214160405_harden_users_rls` e `20261214161704_enable_email_otp_rls` revogando todos os privilégios de `anon`/`PUBLIC` e restringindo `public.users` via funções `SECURITY DEFINER` no schema `private` (`private.verified_auth_email()`, `private.is_registered_user()`, `private.users_count()`), com `0` alertas nos advisors de segurança.
   - Implementada verificação Zero-Trust de JWT e disparo protegido de OTP no servidor ([`api/_lib/auth.js`](../api/_lib/auth.js), [`api/auth/send-otp.js`](../api/auth/send-otp.js), [`api/session.js`](../api/session.js), [`api/auth-config.js`](../api/auth-config.js) e [`api/users.js`](../api/users.js)): OTP só é disparado se o e-mail existir em `public.users` (anti-enumeração com `200 { ok: true }`), e sessões são validadas no GoTrue (`/auth/v1/user`) + allowlist sob JWT do usuário.
   - Implementado Auth Gate minimalista (Apple HIG × Material 3) em 2 passos (**E-mail → Código de 6–8 dígitos**, card `380×412px`, controles `44px`, wordmark `Rev` a `28px`) + Popover de Conta/Logout no medalhão de iniciais do topo.
   - Adicionados Security Headers (`CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`) em [`vercel.json`](../vercel.json), hash SRI no SDK `@supabase/supabase-js` e auditoria independente aprovada por subagente Auditor de Segurança (`0` CRITICAL/HIGH/MEDIUM).
9. **Otimização de Latência de Boot Zero-Trust (2026-12-14):**
   - Paralelizadas as chamadas GoTrue + PostgREST via `Promise.all` com fast-fail local de JWT malformado/expirado em [`api/_lib/auth.js`](../api/_lib/auth.js).
   - Adicionado opt-in `?include=users` em [`api/session.js`](../api/session.js) para eliminar a segunda ida a `/api/users` no carregamento de `#configuracoes/usuarios`, atualização local de cache após `POST`/`PATCH`, cache SWR de `/api/auth-config` em `localStorage` e `<script defer>` + `preconnect` no `<head>` de [`index.html`](../index.html).
   - Auditado e aprovado pelo subagente Auditor de Segurança (`PASS` em todos os itens Zero-Trust).

---

## 3. O que Está Ativo e Funcionando

- **Auth Gate (Email OTP + Allowlist):**
  - Acesso bloqueado por padrão (`checking` → `unauthenticated` → `otp_sent` → `authenticated` ou `unauthorized`).
  - Disparo de código OTP protegido no servidor (`/api/auth/send-otp`): só envia e-mail para endereços cadastrados em `public.users` (evitando gasto de cota SMTP e contas órfãs), mantendo resposta neutra anti-enumeração.
- **Topbar & Rail Lateral (`80px`, Light-only):**
  - Topbar esquerda: wordmark permanente **Rev** (sem breadcrumb de título); direita: e-mail do usuário autenticado + botão **Sair**.
  - Rail topo: medalhão circular com iniciais sincronizadas do **usuário autenticado**; clique retorna à tela inicial com 1 clique (tooltip com nome completo no hover).
  - Rail rodapé: engrenagem `D6` de **Configurações** com tooltip no hover; clique abre `Configurações → Usuários` (`#configuracoes/usuarios`).
- **Submódulo `Usuários`:**
  - Listagem e CRUD autenticados (`GET/POST/PATCH/DELETE /api/users`) protegidos por JWT + RLS, com bloqueio de auto-exclusão e de exclusão do último usuário cadastrado.

---

## 4. Limitações Conhecidas & Débitos Técnicos

> Registrar com transparência para que qualquer humano ou IA entenda os limites atuais antes de evoluir o sistema:

1. **SMTP Customizado & `SUPABASE_SECRET_KEY` Configurados:**
   - `SUPABASE_SECRET_KEY` configurada na Vercel para que `/api/auth/send-otp` valide a allowlist antes de disparar e-mails.
   - SMTP customizado da Hostinger ativo no **Supabase Dashboard** (`Authentication → Notifications → SMTP Settings`), removendo o limite de 2–4 e-mails/hora do SMTP padrão.
   - Google OAuth permanece suportado no backend/RLS para ativação futura quando desejado.
2. **Vercel Deployment Protection (SSO) em `*.vercel.app`:**
   - Os domínios `*.vercel.app` mantêm proteção SSO (`all_except_custom_domains`). O domínio customizado `https://rev.revbox.com.br` é público na internet e protegido agora pelo **Auth Gate** do próprio REV.
3. **Ausência de `favicon.ico`:**
   - O navegador gera um `404` inofensivo ao buscar `/favicon.ico`. Fácil de resolver adicionando um ícone SVG leve.
4. **Stack Vanilla sem Bundler/Framework:**
   - Hoje o frontend é HTML + CSS + JS vanilla servido direto na Vercel, ideal pela simplicidade e velocidade de deploy (~5s). Se surgirem múltiplos módulos complexos com estado compartilhado e rotas profundas, avaliar migração planejada (ex.: Vite ou Next.js).
5. **Observabilidade de Custom Metrics:**
   - `api/users.js` e `api/session.js` emitem métricas via `@vercel/functions` (`4.0.0`); em plano Hobby a chamada funciona como *no-op* seguro sem quebrar o runtime.
6. **Sem Confirmação de Exclusão em Usuários:**
   - O botão de excluir na linha remove o registro diretamente via `DELETE /api/users?id=...` (com proteção contra auto-exclusão e exclusão do último usuário). Vale adicionar um diálogo simples de confirmação antes de escalar para uso em equipe.

---

## 5. Próximos Passos Sugeridos

- [ ] Validar o recebimento e login com código OTP de 6 dígitos em `https://rev.revbox.com.br` (e configurar SMTP próprio no Supabase se precisar de maior volume).
- [ ] (Opcional/Futuro) Ativar **Google OAuth** no Supabase Dashboard quando quiser oferecer login social além do código por e-mail.
- [ ] Definir os próximos módulos de negócio que entrarão no rail lateral (ícones + tooltips + submódulos).
- [ ] Adicionar confirmação antes de excluir um usuário e incluir `favicon` minimalista.
