# REV — Estado Atual do Projeto (`PROJECT_STATE.md`)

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

---

## 3. O que Está Ativo e Funcionando

- **Rail Lateral (`80px`, Light-only):**
  - Topo: avatar circular com iniciais do usuário (`VR` por padrão / sincronizado via `/api/users`), tooltip com nome completo no hover e clique retornando à tela inicial limpa.
  - Rodapé: engrenagem `D6` de **Configurações** com tooltip no hover; clique abre `Configurações → Usuários` (`#configuracoes/usuarios`).
- **Submódulo `Usuários`:**
  - Listagem ao vivo do Supabase (`GET /api/users`) com contador dinâmico.
  - Botão **Novo usuário** abrindo modal apenas com **Nome**, **Sobrenome** e **Email** (`POST /api/users`), validação de e-mail duplicado (`HTTP 409`).
  - Ações discretas no hover de cada linha para **Editar** (`PATCH /api/users`) e **Excluir** (`DELETE /api/users?id=...`).

---

## 4. Limitações Conhecidas & Débitos Técnicos

> Registrar com transparência para que qualquer humano ou IA entenda os limites atuais antes de evoluir o sistema:

1. **Sem Autenticação / Sessão de Login ainda (PRIORIDADE DE SEGURANÇA):**
   - O sistema ainda não possui fluxo de login (Supabase Auth / OAuth).
   - Por isso, as políticas RLS de `public.users` atualmente permitem `SELECT/INSERT/UPDATE/DELETE` para as roles `anon` e `authenticated` a fim de viabilizar o protótipo funcional.
   - **Ação obrigatória futura:** assim que autenticação for implementada, restringir imediatamente as políticas RLS para usuários autenticados/autorizados e usar tokens de sessão reais.
2. **Iniciais do Usuário no Topo vêm do Primeiro Registro:**
   - Sem sessão autenticada, `syncTopUserInitials()` em [`app.js`](../app.js) lê o primeiro registro retornado por `/api/users` (`usersCache[0]`). Quando houver login, deve refletir o usuário autenticado na sessão.
3. **Vercel Deployment Protection (SSO) em `*.vercel.app`:**
   - Os domínios `*.vercel.app` mantêm proteção SSO (`all_except_custom_domains`). Já o domínio customizado `https://rev.revbox.com.br` está **público na internet** sem login da Vercel — o que reforça a prioridade do item 1 (autenticação própria).
4. **Ausência de `favicon.ico`:**
   - O navegador gera um `404` inofensivo ao buscar `/favicon.ico`. Fácil de resolver adicionando um ícone SVG leve.
5. **Stack Vanilla sem Bundler/Framework:**
   - Hoje o frontend é HTML + CSS + JS vanilla servido direto na Vercel, ideal pela simplicidade e velocidade de deploy (~5s). Se surgirem múltiplos módulos complexos com estado compartilhado e rotas profundas, avaliar migração planejada (ex.: Vite ou Next.js).
6. **Observabilidade de Custom Metrics:**
   - `api/users.js` já emite `users.operations` e `users.duration_ms` via `@vercel/functions` (`4.0.0`); em plano Hobby a chamada funciona como *no-op* seguro sem quebrar o runtime (a consulta de métricas no painel requer Pro/Enterprise com Observability Plus).
7. **Sem Confirmação de Exclusão em Usuários:**
   - O botão de excluir na linha remove o registro diretamente via `DELETE /api/users?id=...`. Vale adicionar um diálogo simples de confirmação antes de escalar para uso em equipe.
8. **Última Inspeção Visual Pós-Commit `eaaccba`:**
   - O deploy `dpl_3Ju6vTjsipN4X3rjUzQH5frYd8Yx` concluiu em `READY` e foi validado sintaticamente (`node --check`), porém a captura visual final do commit `eaaccba` foi interrompida pelo encerramento da sessão — vale fazer um check visual rápido na abertura da próxima sessão se desejado.

---

## 5. Próximos Passos Sugeridos

- [ ] Definir os próximos módulos de negócio que entrarão no rail lateral (ícones + tooltips + submódulos).
- [ ] Adicionar autenticação (Supabase Auth / login por e-mail ou Google) e endurecer as políticas RLS de `public.users`.
- [ ] Vincular o avatar de iniciais no topo ao usuário efetivamente autenticado (com menu de logout).
- [ ] Adicionar confirmação antes de excluir um usuário e incluir `favicon` minimalista.
