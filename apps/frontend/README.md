# Confere: telas

Frontend do Confere em React, TypeScript e Vite. Nesta etapa existem **só as telas**: os dados são simulados no navegador e somem ao recarregar a página.

## Rodar

Precisa do Node 22.12 ou mais novo.

```bash
cd apps/frontend
npm install
npm run dev        # http://localhost:5173
```

| E-mail de exemplo | Perfil |
|---|---|
| `marina@aurora.exemplo` | Financeiro: vê os próprios gastos |
| `rafael@aurora.exemplo` | Administrador: vê os gastos de todos, muda limites e gerencia a equipe |
| `julia@aurora.exemplo` | Financeiro, sem gastos |

Qualquer senha preenchida funciona. O login simulado não protege nada; quem vai proteger é o Cognito.

Outros comandos: `npm run typecheck`, `npm run lint`, `npm test` e `npm run build` (gera `dist/`, um site estático).

### Variáveis

Copie `.env.example` para `.env` se quiser mudar algo. Tudo que começa com `VITE_` fica visível no navegador: **nunca coloque segredos aqui**.

| Variável | Uso |
|---|---|
| `VITE_API_MODE` | De onde vêm os dados. Por enquanto só existe `mock` |
| `VITE_MOCK_FALHA_ERP` | Com `true`, o ERP falha uma vez para a Transportadora Vale Verde, para testar o "Tentar de novo" |

## Como está organizado

```
src/
  api/         tipos, interface ConfereApi, consultas e o servidor simulado (mock/)
  auth/        sessão, rotas protegidas e login simulado
  app/         rotas, cabeçalho e estrutura da página
  components/  botão, cartão, modal, avisos e outras peças comuns
  features/    uma pasta por tela
  hooks/  lib/  styles/
```

As telas pedem dados só pela interface `ConfereApi` e pelo `AuthService`. Elas não sabem que os dados são simulados.

## Como ligar o backend

1. Crie `src/api/http/` com uma classe que implementa `ConfereApi` (`src/api/ConfereApi.ts`).
2. Crie a versão do Cognito de `AuthService` (`src/auth/AuthService.ts`).
3. Escolha as duas em `src/api/index.ts`, conforme `VITE_API_MODE`.

A situação abaixo é a dos PRs abertos do Buyer Core em 30/12/2026. Confira antes de integrar.

| Tela | Dado | Rota provável | Situação |
|---|---|---|---|
| Boletos | Incluir boleto | `POST /v1/boletos/analyze` | Existe em PR |
| Boletos | Lista do dia e andamento da verificação | | Não encontrada |
| Boletos | Liberar em lote | `POST /v1/decisions/batch-release` | Existe em PR |
| Boleto | Liberar, bloquear, mudar a decisão | `POST /v1/decisions/:linha/release`, `/hold`, `/undo` | Existe em PR |
| Boleto | Situação do envio ao ERP e reenvio | | Não encontrada |
| Gastos | Limite autorizado, pausa e gasto do mês | `/v1/mandates` e `/v1/mandates/:id/ledger` | Existe em parte |
| Gastos | Comprovante da pesquisa | | Não encontrada |
| Histórico | Decisões | `/v1/audit` | Existe em parte: faltam filtros e páginas |
| Indicadores | Todos os números | | Não encontrada |
| Conversa | Perguntas e respostas | | Não encontrada |
| Organização | Equipe e convites | | Não encontrada (Cognito) |

Valores circulam em centavos, datas em `AAAA-MM-DD`, e o boleto é identificado pela linha digitável só com números, como no Buyer Core.

As regras (motivo obrigatório, lote só com "Pode pagar", o que cada perfil vê) estão nas telas e no servidor simulado, mas **precisam valer no backend**.
