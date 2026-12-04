# C.O.S — Status (03/12/2026): Fase 1 concluída

App no ar: **https://cos-lkpo.vercel.app**. Ele usa o banco de **testes** (cos-dev). Por enquanto, só **dados falsos**.

## O que o app faz hoje

- Clientes, leads, subempreiteiros e fornecedores.
- Obras, com status (lead até garantia).
- Catálogo de itens com custo e margem.
- Orçamento por cômodo (área e % de perda), com várias versões.
- Proposta em PDF com link para o cliente assinar no celular.
- Budget (o orçamento aprovado) e change orders (aditivos) assinados pelo cliente.
- Faturas (sinal, aditivo, final) e registro de pagamentos.
- Despesas com foto do recibo.
- Custos da obra: vendido, gasto, recebido e lucro.
- Diário de obra com fotos.
- Telas em inglês e português. Documentos do cliente saem em inglês.
- Instala no celular como aplicativo.
- Membros: hoje só os papéis **owner** e **admin**.

O app **não envia e-mail** e **não cobra cartão**. Você copia o link e manda ao cliente. O pagamento você registra à mão.

## Como usar: obra → orçamento → proposta → pagamento

1. **Configurações:** preencha dados da empresa, logo, % de sinal, instruções de pagamento e termos da proposta. Salve.
2. **Catálogo:** troque os itens "EDIT ·" pelos seus preços reais.
3. **Contatos → Novo contato:** cadastre o cliente.
4. **Obras → Nova obra:** escolha o cliente, dê um nome e confira o % de sinal. Criar obra.
5. Aba **Orçamento → Criar orçamento → Adicionar cômodo:** informe comprimento, largura e % de perda.
6. Em cada cômodo, **Adicionar item** (do catálogo ou linha livre). Confira o total.
7. Aba **Proposta → Gerar proposta.** Copie o link na hora e mande ao cliente.
8. O cliente abre o link, escreve o nome, marca a caixa, desenha a assinatura e aceita. A obra vira "vendida", e o app cria o **budget** e a **fatura de sinal** (rascunho).
9. Aba **Faturas:** abra a fatura de sinal → **Enviar fatura** → copie o link e mande.
10. Quando o dinheiro chegar: **Registrar pagamento** → valor, forma e referência → Salvar.
11. Mudou o serviço? Aba **Aditivos → Criar change order**, adicione itens, **Enviar para assinatura**. Aceito, ele entra no budget e gera fatura própria.
12. No fim: aba **Faturas → Criar fatura final**, envie e registre o pagamento.
13. Durante a obra: lance **Despesas** e o **Diário de obra** (botões "Tirar foto" ou "Escolher foto").
14. Aba **Custos da obra:** veja quanto vendeu, gastou, recebeu e o lucro.

Roteiro de conferência para os sócios: `docs/FASE-1-CHECKLIST.md`.

## Pendências ANTES de usar com clientes reais

- [ ] **Preços do catálogo:** trocar todos os itens "EDIT ·" pelos preços reais (D11).
- [ ] **Texto de consentimento da assinatura e termos da proposta:** revisão por advogado.
- [ ] **Hospedagem (D12):** o Vercel grátis proíbe uso comercial. Decidir: Vercel Pro (pago, só com sua autorização) ou outra opção.
- [ ] **Trocar a secret key do Supabase:** criar uma nova no painel, atualizar na Vercel e no arquivo `.env.local`, fazer Redeploy e apagar a antiga. Nunca mande a chave no chat.
- [ ] **Desligar cadastro aberto:** no painel do Supabase, Authentication → Sign In / Providers → desligar "Allow new users to sign up". Fazer no cos-dev e no cos-prod.
- [ ] **Criar/usar o cos-prod:** o projeto existe, mas está sem as tabelas. Falta aplicar as migrations, criar o usuário e a empresa, apontar a hospedagem para ele e rodar de novo a checagem de segurança. Crie sua conta e a empresa antes de desligar o cadastro, ou crie o usuário pelo painel.

## Backlog da Fase 2

- Cronograma e tarefas.
- Ponto da equipe com GPS.
- Ordens de compra (PO), contas a pagar e portal do sub.
- W-9/1099, COI com alerta e lien waivers da Geórgia.
- Painel (dashboard) da empresa.
- Matriz de papéis (PM, campo, contabilidade) antes de liberar esses acessos.
- Link de fatura com validade e botão "Revogar link".
- Gerar proposta sem perder o link antigo se algo falhar.
- Proteção contra edição simultânea de proposta ou aditivo.
- Registro mais confiável do IP na assinatura.
- Melhorias pequenas: editar despesa, apagar uma foto, apagar change order em rascunho.

## Backlog da auditoria da Fase 2 (não corrigido ainda)

Detalhes em `docs/reviews/2026-12-04-auditoria-fase-2.md`.

- **BAIXO-3:** a imagem da assinatura feita no portal não conta no limite diário de envios; se der erro, o arquivo fica sobrando.
- **BAIXO-5:** mudar um contato de sub para vendor tira o bloqueio de pagamento sem registrar quem mudou.
- **BAIXO-6:** accounting vê a localização (GPS) do ponto. O GPS vem do celular: é só indicativo.
- **BAIXO-7:** o PM consegue ler todas as colunas do COI, não só status e validade.
- **BAIXO-8:** o código do link do portal aparece no endereço da página (logs e histórico do navegador).
- Pagamento de bill errado: o banco já deixa owner/admin apagar, mas **ainda não existe botão na tela**.
- Não há exceção para o owner lançar pagamento antigo de sub com COI vencido hoje.

## Checagem final (03/12/2026)

- Testes: 363 automáticos e 30 de tela passaram; lint, tipos e build sem erro. Um teste de "adicionar membro" falhou uma vez e depois passou (instável, anotado no backlog).
- Segurança do banco (Supabase advisors): nenhum alerta de RLS no cos-dev nem no cos-prod (este ainda vazio).
- No cos-dev há 5 avisos: 4 funções que usuários logados podem chamar (são usadas pelo app e checam quem chama) e "proteção contra senha vazada" desligada (recurso do plano pago do Supabase; não ativar sem sua autorização).
- Os testes automáticos criam empresas falsas no cos-dev; as que têm assinatura não podem ser apagadas.
