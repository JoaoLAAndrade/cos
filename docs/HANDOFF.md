# HANDOFF — C.O.S (fim do dia 03/12/2026)

> Para a nova conversa: leia este arquivo, depois `CLAUDE.md`, `docs/STATUS.md` e `docs/03-ENGENHARIA-REVERSA.md` (decisões D1–D16).

## Onde paramos
- **Fases 0, 1 e 2: CONCLUÍDAS e aceitas.** Último commit: `test: phase 2 acceptance` (c27eb0d), tudo enviado ao GitHub (`main`).
- Auditoria independente da Fase 2 (Opus): `docs/reviews/2026-12-04-auditoria-fase-2.md`. 0 crítico. ALTO-1, MÉDIO-1, MÉDIO-2, BAIXO-1, BAIXO-2, BAIXO-4 corrigidos (commit 2276a4a). O resto está no Backlog do `docs/STATUS.md`.
- Verificação final: lint/tipos/build ok, 832 testes, 52/52 testes de tela duas vezes, sem alerta de RLS no cos-dev.
- Home bonita + Dashboard visual (D16) feitos e aprovados pelo Joao ("Ta tudo otimo").
- App de teste: https://cos-lkpo.vercel.app (banco cos-dev, só dados falsos).

## Regras do Joao (sempre)
1. NUNCA gastar dinheiro sem autorização expressa (Vercel Pro, Supabase pago, Stripe, créditos Fable etc.).
2. Economizar tokens ao máximo. **Instruções para as janelas do Claude Code em INGLÊS** (pedido do Joao em 03/12). Com o Joao: português simples, passo a passo (ele não é programador).
3. Joao autorizou responder "sim" a perguntas de migration **só no cos-dev**. Qualquer coisa no cos-prod, botão "Allow" ou dinheiro → perguntar ao Joao.
4. App EXCLUSIVO da Skyrise Construction (D13); bilíngue EN + PT-BR.

## Como trabalhamos (3 janelas do Claude Code, Remote Control, via Claude in Chrome)
- **Executor:** Sonnet 5.5 (escolher no menu de modelo; `/model sonnet` não funciona). Antes de cada tarefa: `/clear` (Enter duas vezes) e conferir "Nenhuma mensagem ainda".
- **Auditor/planejador:** Opus 5.5 (só leitura, revisões e planos).
- **Instalador:** Haiku (skills/plugins; depois `/reload-plugins`).
- Regras nos prompts: só cos-dev com `npx supabase db push --remote --yes`; migration nova, nunca editar aplicada; nunca imprimir chaves; nada em segundo plano; e2e com `--global-timeout=900000`; não usar as skills deploy-to-vercel, vercel-cli-with-tokens, writing-guidelines (risco Snyk).
- Acompanhar pelo `git log` (device_bash) em vez de ler a tela inteira.
- Skills instaladas: superpowers, supabase + postgres-best-practices, caveman, vercel-labs agent-skills, ui-ux-pro-max.

## Pendências que dependem do Joao
- **Hospedagem (D12):** Vercel grátis proíbe uso comercial. Decidir: Vercel Pro (~US$20/mês, só com autorização) ou alternativa. Joao: "eu aviso quando formos mexer nisso".
- **cos-prod:** existe, mas sem tabelas. Montar quando a hospedagem estiver decidida.
- **Preços reais do catálogo:** Joao edita os itens "EDIT ·" conforme usa.
- **Advogado da Geórgia:** conferir lien waivers (emendas pós-2021) e assinatura eletrônica sem testemunha.
- **Contador:** limite do 1099 (US$600 em 2025; US$2.000 a partir de 2026).
- Conferir no painel do Supabase se o cadastro aberto ("Allow new users to sign up") está desligado no cos-dev e no cos-prod.
- Uso semanal do plano estava perto do limite (reinicia ter., 08/12, 16:00).

## Próximos passos sugeridos
1. Joao testa o app com o sócio usando `docs/FASE-1-CHECKLIST.md` e `docs/FASE-2-CHECKLIST.md` e anota o que mudar.
2. Pequenos itens do backlog (botão para apagar pagamento de bill errado, editar despesa, apagar foto etc.).
3. Fase 3 — Cliente (portal do cliente, selections, warranty, mensagens, forms). Pagamento online (Stripe) só com autorização. Começar pelo brainstorming/spec com o Opus.
