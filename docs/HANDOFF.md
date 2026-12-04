# HANDOFF — C.O.S (fim do dia 04/12/2026)

> Para a nova conversa: leia este arquivo, depois `CLAUDE.md`, `docs/STATUS.md` e `docs/03-ENGENHARIA-REVERSA.md` (decisões D1–D16).

## Onde paramos
- **Fases 0, 1 e 2: CONCLUÍDAS e aceitas.**
- **04/12:** 4 itens do backlog feitos pelo Executor (Sonnet) e enviados ao `main`:
  - f78fa0d apagar pagamento de bill errado (owner/admin)
  - ee8ba7b editar despesa (owner/admin/pm/accounting; sem arquivo novo, mantém o recibo)
  - 18c6064 apagar foto do diário (registro + arquivo; owner/admin ou quem enviou)
  - 5aca893 apagar change order só em rascunho (owner/admin; o banco já impedia o resto)
  - 8bebb26 STATUS.md atualizado
  - Todo apagar pede confirmação (AlertDialog). Textos EN + PT-BR. Sem migration nova.
- Verificação: lint/tipos ok, **863 testes** ok, testes de tela dos arquivos afetados 8/8 (a suíte de tela inteira NÃO foi rodada hoje).
- Novo item no backlog: se pm/accounting troca o recibo de outra pessoa, o arquivo antigo fica sobrando no armazenamento.
- App de teste: https://cos-lkpo.vercel.app (banco cos-dev, só dados falsos).

## Decisão pendente do Joao: hospedagem (D12) — pesquisa feita em 04/12
Duas contas separadas: app no ar (Vercel) e dados (Supabase).
- **App:** Vercel Hobby proíbe uso comercial. Vercel Pro = US$20/mês (1 vaga de quem publica + US$20 de crédito; o sócio só usa o app, não paga vaga). Netlify grátis = 300 créditos/mês, 15 por publicação (~20 publicações/mês) e o site sai do ar quando acaba — não serve. Cloudflare grátis = limite de 3 MB (o app deve passar), adaptação trabalhosa — não recomendado.
- **Dados:** Supabase grátis = sem backup automático, pausa após 1 semana sem uso, só 1 GB de arquivos (fotos/recibos). Supabase Pro = US$25/mês (backup diário 7 dias, nunca pausa).
- **Opções apresentadas ao Joao:**
  - (A, recomendada) Vercel Pro US$20 + Supabase grátis com backup automático diário (grátis, para o PC do Joao) e aviso de espaço usado; passar ao Supabase Pro quando chegar perto de 1 GB.
  - (B) os dois pagos desde o início (US$45/mês).
  - (C) tudo grátis, aceitando os riscos.
- Pagar só quando a Skyrise for usar de verdade. O Joao assina; Claude nunca paga. Falta o Joao escolher A/B/C e dizer QUANDO começa o uso real (aí montar o cos-prod).

## Regras do Joao (sempre)
1. NUNCA gastar dinheiro sem autorização expressa (Vercel Pro, Supabase pago, Stripe, créditos Fable etc.).
2. Economizar tokens ao máximo. **Instruções para as janelas do Claude Code em INGLÊS.** Com o Joao: português simples, passo a passo (ele não é programador).
3. Joao autorizou responder "sim" a perguntas de migration **só no cos-dev**. Qualquer coisa no cos-prod, botão "Allow" ou dinheiro → perguntar ao Joao.
4. App EXCLUSIVO da Skyrise Construction (D13); bilíngue EN + PT-BR.

## Como trabalhamos (janelas do Claude Code, Remote Control, via Claude in Chrome)
- Em claude.ai/code as janelas aparecem como "desktop-i9tsiti-… · cos · Conectado". Se todas estiverem "Off-line", pedir ao Joao para abrir `claude` na pasta do projeto e ligar o Remote Control.
- **Executor:** Sonnet 5.5 (escolher no menu de modelo; `/model sonnet` não funciona). Antes de cada tarefa: `/clear` (Enter duas vezes) e conferir "Nenhuma mensagem ainda".
- **Auditor/planejador:** Opus 5.5 (só leitura, revisões e planos).
- **Instalador:** Haiku (skills/plugins; depois `/reload-plugins`).
- Regras nos prompts: só cos-dev com `npx supabase db push --remote --yes`; migration nova, nunca editar aplicada; nunca imprimir chaves; nada em segundo plano; e2e com `--global-timeout=900000`; não usar as skills deploy-to-vercel, vercel-cli-with-tokens, writing-guidelines (risco Snyk).
- Acompanhar pelo `git log` (device_bash) em vez de ler a tela inteira. **Não fazer commit/fetch pelo device_bash** (deixa arquivos .lock no .git); quem faz commit/push é a janela do Executor.
- Skills instaladas: superpowers, supabase + postgres-best-practices, caveman, vercel-labs agent-skills, ui-ux-pro-max.

## Outras pendências que dependem do Joao
- **Preços reais do catálogo:** Joao edita os itens "EDIT ·" conforme usa.
- **Advogado da Geórgia:** conferir lien waivers (emendas pós-2021) e assinatura eletrônica sem testemunha.
- **Contador:** limite do 1099 (US$600 em 2025; US$2.000 a partir de 2026).
- Conferir no painel do Supabase se o cadastro aberto ("Allow new users to sign up") está desligado no cos-dev e no cos-prod.
- **Uso semanal do plano em ~76%+ (reinicia ter., 08/12, 16:00).** Evitar tarefas grandes antes disso.

## Próximos passos sugeridos
1. Joao escolhe a hospedagem (A/B/C) e a data de uso real.
2. Joao testa o app com o sócio usando `docs/FASE-1-CHECKLIST.md` e `docs/FASE-2-CHECKLIST.md` (agora também testar os 4 botões novos).
3. Se escolher A: pedir ao Executor o backup automático diário do Supabase + aviso de espaço usado.
4. Fase 3 — Cliente (portal, selections, warranty, mensagens, forms), depois de terça. Stripe só com autorização. Começar pelo brainstorming/spec com o Opus.
