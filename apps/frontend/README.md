# Confere: telas

Frontend do Confere em React, TypeScript e Vite. O login pode ser simulado ou do Amazon Cognito. **Os dados ainda são simulados** no navegador e somem ao recarregar a página.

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

Qualquer senha preenchida funciona. O login simulado não protege nada; quem protege é o Cognito.

Outros comandos: `npm run typecheck`, `npm run lint`, `npm test` e `npm run build` (gera `dist/`, um site estático).

### Variáveis

Copie `.env.example` para `.env` se quiser mudar algo. Tudo que começa com `VITE_` fica visível no navegador: **nunca coloque segredos aqui**.

| Variável | Uso |
|---|---|
| `VITE_API_MODE` | De onde vêm os dados. Por enquanto só existe `mock` |
| `VITE_CONFIG` | Outro arquivo de configuração, para testar o Cognito no computador. O padrão é `/config.json` |
| `VITE_MOCK_FALHA_ERP` | Com `true`, o ERP falha uma vez para a Transportadora Vale Verde, para testar o "Tentar de novo" |

## Login com o Cognito

O site lê `public/config.json` ao abrir. O do repositório usa o login simulado. Para o Cognito, o arquivo fica assim, com as saídas `CognitoUserPoolId` e `CognitoClientId` do deploy da infra:

```json
{ "login": { "modo": "cognito", "userPoolId": "us-east-1_xxxx", "clienteId": "xxxx" } }
```

- **No site publicado:** troque o `config.json` dentro de `dist/` antes de enviar. O build é o mesmo.
- **No computador:** crie `public/config.local.json` (fora do Git) e ponha `VITE_CONFIG=/config.local.json` no `.env`.
- Se o arquivo faltar ou estiver errado, o site não abre. Ele nunca cai no login simulado sozinho.

| Situação | O que acontece |
|---|---|
| Primeiro acesso | A pessoa entra com a senha provisória do e-mail e cria a sua |
| Esqueci a senha | Chega um código por e-mail. A resposta é a mesma se o e-mail não existir |
| Recarregar a página | A pessoa continua na conta |
| Fechar a aba, ou 10 minutos sem usar | Precisa entrar de novo |
| Sem empresa, ou com mais de uma | Não entra. A empresa vem dos grupos (`empresa-alpha`), e o perfil, do grupo `admin` |

Pontos de atenção:

- **O perfil no site só ajusta as telas.** Quem protege os dados é a API, conferindo o token.
- **A tela Organização some com o Cognito**, porque ainda não há uma rota que crie ou remova pessoas de verdade.
- **Com o Cognito, as duas empresas veem os mesmos boletos de exemplo**, até o backend entrar.
- **A regra de senha** está em `src/auth/senha.ts` e em `infra/lib/login.ts`. Mude nos dois.
- **A verificação em duas etapas** ainda não tem tela. Quem ligar não consegue entrar.

## Como está organizado

```
src/
  api/         tipos, interface ConfereApi, consultas e o servidor simulado (mock/)
  auth/        sessão, rotas protegidas e os dois logins (simulado e Cognito)
  app/         rotas, cabeçalho e estrutura da página
  components/  botão, cartão, modal, avisos e outras peças comuns
  features/    uma pasta por tela
  hooks/  lib/  styles/
```

As telas pedem dados só pela interface `ConfereApi` e pelo `AuthService`. Elas não sabem que os dados são simulados.

## Como ligar o backend

1. Crie `src/api/http/` com uma classe que implementa `ConfereApi` (`src/api/ConfereApi.ts`).
2. Envie o token em cada pedido: `Authorization: Bearer` com o valor de `auth.token()`. Se a API responder `401`, feche a sessão.
3. Escolha a versão em `src/api/index.ts`, conforme `VITE_API_MODE`.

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
