# 01 — Skills recomendadas para o C.O.S

> Pesquisa feita no GitHub em 02/12/2026. Estrelas (⭐) = popularidade no GitHub naquele dia.
> **Todas são gratuitas.** Nenhuma exige cartão. Se alguma pedir plano pago, **não assine** — me avise.

## O que é uma "skill" (em linguagem simples)

Uma skill é um arquivo de instruções que ensina o Claude Code a fazer um tipo de trabalho do jeito certo
(ex.: "como montar um banco de dados Supabase seguro"). Um **plugin** é um pacote com várias skills.
Você instala uma vez e o Claude Code passa a usar sozinho quando o assunto aparece.

## Como instalar (passo a passo)

1. Abra o **Claude Code** no terminal, dentro da pasta do projeto:
   `D:\Programas Claude\C.O.S - Construction Operating System`
2. Digite o comando da coluna "Instalar" (os que começam com `/` são digitados **dentro** do Claude Code).
3. Os que começam com `npx` precisam do **Node.js** instalado (gratuito, nodejs.org). Rode no terminal normal (PowerShell), não dentro do Claude Code.
4. Depois de instalar, feche e abra o Claude Code de novo.

⚠️ **Não instale tudo de uma vez.** Cada skill instalada ocupa um pouquinho de contexto (= tokens) em toda conversa. Instale só o grupo "AGORA" e o resto quando chegar a fase certa.

---

## A) Para CONSTRUIR o app

| # | Skill / Plugin | ⭐ | O que faz | Quando usar | Instalar |
|---|---|---|---|---|---|
| 1 | **obra/superpowers** — AGORA | 331k | Método de trabalho: antes de programar, faz perguntas (brainstorm), escreve um plano, programa com testes e revisa. Evita retrabalho (retrabalho é o que mais gasta token). | Sempre. Você só diz "vamos criar o módulo de orçamentos" e ele conduz. | `/plugin install superpowers@claude-plugins-official` |
| 2 | **supabase/agent-skills** (oficial Supabase) — AGORA | 3k | Boas práticas de Supabase e Postgres: tabelas, segurança por empresa (RLS), performance. | Toda vez que mexer em banco de dados. | `/plugin marketplace add supabase/agent-skills` → `/plugin install supabase@supabase-agent-skills` → `/plugin install postgres-best-practices@supabase-agent-skills` |
| 3 | **vercel-labs/agent-skills** (oficial Vercel) — AGORA | 35k | Boas práticas de React/Next.js e de publicação na Vercel. | Telas e deploy. | `npx skills add vercel-labs/agent-skills` |
| 4 | **anthropics/skills** (oficial Anthropic) — FASE 1 | 203k | Gerar **PDF, Word, Excel**; design de front-end; testar web app; criar skills próprias. | Propostas em PDF, faturas, lien waivers, relatórios em Excel. | `/plugin marketplace add anthropics/skills` → `/plugin install document-skills@anthropic-agent-skills` |
| 5 | **nextlevelbuilder/ui-ux-pro-max-skill** — FASE 1 | 157k | "Inteligência de design": cores, tipografia, layouts profissionais para não parecer app genérico feito por IA. | Quando começar as telas. | `/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill` → `/plugin install ui-ux-pro-max@ui-ux-pro-max-skill` |
| 6 | **dleerdefi/claude-code-construction** — FASE 2 | 71 | Dá ao Claude o conhecimento de um *Project Engineer* americano: separar plantas, ler especificações, tabular e comparar bids, revisar submittals, escrever RFIs. | Referência de domínio para os módulos de obra; e também para o seu dia a dia na Skyrise. Precisa de **Python** e **Git for Windows** (gratuitos). | `/plugin marketplace add dleerdefi/claude-code-construction` → `/plugin install construction@construction-skills` |
| 7 | **datadrivenconstruction/DDC_Skills…** — CONSULTA | 462 | Biblioteca com 238 skills de construção (estimativa de custo, cronograma, controle de documentos). | **Não instalar inteira** (gasta token). Usar como "livro de consulta": pegar só a skill que precisarmos. | (copiar skill específica quando precisar) |
| 8 | **microsoft/playwright-mcp** — FASE 1 | 40k | Deixa o Claude abrir um navegador e **testar o app clicando** como um usuário. | Testar telas sem você precisar clicar em tudo. | `claude mcp add playwright npx @playwright/mcp@latest` (no PowerShell) |
| 9 | **trailofbits/skills** — ANTES DE VENDER | 8.6k | Auditoria de segurança (empresa de segurança famosa). | Antes de abrir o app para outras empresas (SaaS). | `/plugin marketplace add trailofbits/skills` |

## B) Para ECONOMIZAR TOKENS

| # | Skill / Ferramenta | ⭐ | O que faz | Observação | Instalar |
|---|---|---|---|---|---|
| 1 | **JuliusBrussee/caveman** — AGORA | 124k | Faz o Claude responder curto e ler menos saída de comandos. O autor diz ~43% de economia por sessão (teste dele mesmo, não independente). | Use só a **skill**. O repositório também oferece um app/proxy ("Caveman Code") — não precisamos dele agora. | `/plugin marketplace add JuliusBrussee/caveman` → `/plugin install caveman@caveman` |
| 2 | **OthmanAdi/planning-with-files** — AGORA | 28k | Guarda o plano e o progresso em arquivos `.md`. Assim você pode limpar a conversa (`/clear`) sem perder onde parou. | Combina com a regra "uma tarefa por sessão". | `/plugin marketplace add OthmanAdi/planning-with-files` (seguir o README para o install) |
| 3 | **upstash/context7** — FASE 1 | 66k | Busca a documentação **atualizada** das bibliotecas. Evita o Claude "chutar" código velho e ter que refazer. | Tem uso gratuito. Se pedir plano pago, não assine. | `npx ctx7 setup` (PowerShell) |
| 4 | **phuryn/claude-usage** — OPCIONAL | 2.3k | Painel local mostrando quanto você gastou de tokens por sessão. | Bom para ver o que está consumindo mais. | ver README do repositório |
| 5 | **oraios/serena** — FASE 3 | 32k | Faz o Claude ler só o pedaço de código que precisa (em vez do arquivo inteiro). | Vale a pena quando o projeto estiver grande. | ver README |
| 6 | **yamadashy/repomix** — QUANDO AUDITAR | 30k | Junta o projeto inteiro em 1 arquivo compacto. | Para mandar o código para uma sessão de auditoria de uma vez só. | `npx repomix` |
| 7 | **thedotmack/claude-mem** — NÃO AGORA | 121k | Memória entre sessões. | Envia estatísticas anônimas por padrão (`npx claude-mem telemetry disable` desliga) e também consome tokens. O planning-with-files + CLAUDE.md já resolvem. | — |

---

## C) Hábitos que economizam MAIS do que qualquer skill

1. **Escolha do modelo no Claude Code** (comando `/model`):
   - **Sonnet** → padrão para programar (90% do tempo). Bem mais barato que Opus.
   - **Opus** → só para planejar arquitetura, decisões difíceis e auditorias.
   - **Haiku** → tarefas bobas (renomear, formatar, perguntas rápidas).
2. **Uma tarefa por sessão.** Terminou? Digite `/clear`. Conversa longa = cada mensagem nova relê tudo.
3. **`/compact`** quando a conversa ficar grande e você ainda não terminou a tarefa.
4. **CLAUDE.md curto.** Ele é lido em toda mensagem. Detalhes ficam em `docs/` e o Claude só abre quando precisa.
5. **Não cole logs gigantes.** Cole só a mensagem de erro (as últimas ~20 linhas).
6. **Peça "mostre só o que mudou"** em vez de "me mostre o arquivo inteiro".
7. **Eu (Claude no chat) escrevo os prompts** para o Claude Code — prompt bem escrito = menos idas e vindas.
