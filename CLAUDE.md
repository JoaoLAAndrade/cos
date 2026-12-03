# C.O.S — Construction Operating System

Sistema de gestão interno e EXCLUSIVO da Skyrise Construction (GA). Não é SaaS (decisão D13). A estrutura multiempresa já construída fica, mas não será vendida a terceiros.
Planta-base funcional: JobTread (recriar funções, nunca copiar código/texto/marca).

## Dono do projeto
Joao — NÃO é programador. Explique tudo em português simples, passo a passo. Mostre só o que mudou, não arquivos inteiros.

## Regras inegociáveis
1. NUNCA gastar dinheiro, assinar plano pago, criar conta paga ou ativar trial com cartão sem autorização expressa do Joao.
2. Só planos gratuitos (Supabase, Vercel, GitHub).
3. Economizar tokens: respostas curtas, uma tarefa por sessão, ler só os arquivos necessários.

## Stack
Next.js (App Router) + TypeScript + Supabase (Postgres, Auth, Storage, RLS) + Tailwind + shadcn/ui. Deploy: Vercel. Mobile: PWA.

## Convenções
- Toda tabela tem `organization_id` + RLS. Nenhuma query sem filtro de empresa.
- Interface bilíngue EN + PT-BR (i18n desde o início). Documentos para cliente em EN por padrão.
- Dinheiro em centavos (integer). Fuso America/New_York. Formatos EUA (USD, MM/DD/YYYY, sq ft).
- Fluxo central: Estimate → Proposal (assinada) → Budget → PO/Time/Change Order → Invoice → Payment → Job Costing.

## Onde está o resto
- docs/01-SKILLS.md — skills instaladas e hábitos de economia
- docs/02-PESQUISA-MELHOR-APP.md — por que JobTread; requisitos EUA/GA
- docs/03-ENGENHARIA-REVERSA.md — módulos, modelo de dados, fases, decisões
- docs/plans/ — planos de implementação (criados pelo Claude Code)
