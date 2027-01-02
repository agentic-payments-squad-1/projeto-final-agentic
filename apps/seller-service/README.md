# Seller Service

## Descoberta

O serviço publica o mesmo manifesto de ofertas, público e declaratório, em:

- `GET /.well-known/x402`
- `GET /.well-known/x402.json`

O manifesto anuncia a consulta básica e o dossiê completo. A decisão da Frente 1 é adotar como baseline do MVP a proposta do PR #32, seção 3.1; os campos `offerId` e `conditions` identificam as ofertas do RF08. A Frente 3 foi marcada para revisar a compatibilidade com o SDK x402, mas a implementação segue essa proposta. O `accepts[]` da futura resposta `402 Payment Required` continua sendo a fonte autoritativa dos termos de pagamento; o Buyer deve rejeitar divergências com o manifesto ou o mandato.

Cada oferta inclui `precoReferenciaCentavos` para o teto de compra do Buyer: `36` na consulta básica e `1403` no dossiê completo. Esse valor de referência em reais é separado de `payment.amount`, que representa unidades atômicas de USDC.

## Configuração

Configure estas variáveis de ambiente antes de iniciar o serviço:

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `SELLER_PAY_TO` | Sim | Endereço público da carteira recebedora |
| `SELLER_ASSET` | Sim | Contrato do token USDC na Base Sepolia |
| `SELLER_BASIC_AMOUNT` | Sim | Valor inteiro positivo em unidades atômicas do token para a consulta básica |
| `SELLER_FULL_AMOUNT` | Sim | Valor inteiro positivo em unidades atômicas do token para o dossiê completo; deve ser maior que o básico |
| `SELLER_NAME` | Não | Nome do Seller; padrão `Confere Seller` |
| `SELLER_NETWORK` | Não | Rede CAIP-2; padrão `eip155:84532` (Base Sepolia) |
| `PORT` | Não | Porta HTTP; padrão `3000` |

Os valores de pagamento são unidades do token na testnet, não os preços de referência em reais dos requisitos do projeto. Não há valores de pagamento padrão: o serviço falha ao iniciar se os dados obrigatórios estiverem ausentes ou inválidos.

## Contrato inicial do dossiê

`POST /v1/risk-dossier` aceita:

```json
{
  "ofertaId": "consulta-basica",
  "cnpj": "11222333000181",
  "idempotencyKey": "00000000-0000-4000-8000-000000000001"
}
```

`ofertaId` aceita `consulta-basica` ou `dossie-completo`. `cnpj` deve conter 14 dígitos após remover caracteres não numéricos e `idempotencyKey` deve ser um UUID. Campos extras e campos que tentam fornecer preço, moeda, rede ou carteira são rejeitados com `400`.

Uma requisição válida sem pagamento retorna `402` com `PAYMENT-REQUIRED` em base64 no formato x402 v2. O cabeçalho contém `resource` e `accepts[]` autoritativos; o corpo JSON mantém o mesmo conteúdo de diagnóstico, além de `error` e `expiresAt`. A validade é de 300 segundos, dentro do limite de 600 segundos adotado pelo Buyer.

Cada item de `accepts[]` contém `scheme`, rede, contrato do ativo, carteira `payTo`, valor da oferta selecionada, `maxTimeoutSeconds` e `extra` para USDC/EIP-3009 (`name: "USDC"`, `version: "2"`, `assetTransferMethod: "eip3009"` e `paymentFlow: "authorization"`). Nesta etapa o endpoint não verifica pagamentos nem entrega o dossiê.

Execute os testes e o build TypeScript com `npm test --prefix apps/seller-service` e `npm run build --prefix apps/seller-service`.
