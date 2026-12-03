# Como publicar o C.O.S

> **Regra (decisão D12):** o plano grátis da Vercel (Hobby) serve **só para testes**, com o banco **cos-dev** e **dados falsos**. Ele proíbe uso comercial. Antes do uso real da Skyrise é preciso decidir (Vercel Pro, pago, só com autorização do Joao, ou outra hospedagem). **Se qualquer tela pedir cartão ou oferecer trial: não aceite.**

## Primeira vez (conta Vercel)

1. Abra **vercel.com/signup**.
2. Escolha **Hobby** (uso pessoal, grátis) e **Continue with GitHub**. Autorize com a conta que tem o repositório `cos`.
3. No painel, clique em **Add New… → Project**.
4. Na lista do GitHub, ao lado de `cos`, clique em **Import**. Se o `cos` não aparecer: **Adjust GitHub App Permissions** e libere só o repositório `cos`.
5. Não mude nada em *Framework Preset* (deve estar **Next.js**).
6. Abra **Environment Variables** e crie estas 3:

| Nome (copie igual) | Valor: onde pegar |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | supabase.com → projeto **cos-dev** → Project Settings → Data API → **Project URL** |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | cos-dev → Project Settings → API Keys → **Publishable key** |
| `SUPABASE_SECRET_KEY` | cos-dev → Project Settings → API Keys → **Secret key** (revelar e copiar) |

   Os mesmos três valores estão no arquivo `.env.local` na pasta do projeto, no seu computador. A *secret key* é uma senha: não mande no chat e não salve no GitHub.
7. Clique em **Deploy** e espere (2 a 4 minutos).
8. Copie o endereço que termina em `.vercel.app`.

## IP de quem assina (depende da Vercel)

Ao assinar por link, o C.O.S guarda o IP da pessoa. Ele confia no cabeçalho `x-vercel-forwarded-for` (depois `x-real-ip`, depois `x-forwarded-for`), que a **Vercel** preenche e o visitante não consegue falsificar. Se um dia o sistema for para outra hospedagem, revise `src/lib/signing/client-ip.ts`: fora da Vercel esses cabeçalhos podem ser forjados.

## Instalar no celular

- **iPhone (Safari):** abra o endereço → botão Compartilhar → **Adicionar à Tela de Início**.
- **Android (Chrome):** abra o endereço → menu ⋮ → **Instalar app** (ou **Adicionar à tela inicial**).

## Publicar mudanças

Cada `git push` na branch `main` do GitHub publica sozinho. Antes do push: `npm run lint && npm run typecheck && npm test`.

Se mudar uma variável na Vercel (Project → Settings → Environment Variables), faça **Redeploy** para valer.

## Mudanças no banco (migrations)

A Vercel **não** atualiza o banco. Quando houver arquivo novo em `supabase/migrations/`, aplique no **cos-dev** **antes** do push:

```
npx supabase migration list --remote
npx supabase db push --remote
```

O primeiro comando mostra o que falta; o segundo aplica. Nunca edite uma migration já publicada: crie outra.

O banco **cos-prod** (uso real) ainda não é usado.
