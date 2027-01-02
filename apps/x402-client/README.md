# x402-client

Frente 3: carteiras de teste e, nas próximas issues, pagamento x402 e recuperação. Rede fixa: Base Sepolia (`eip155:84532`), com USDC de teste.

## Carteiras (issue 5)

Nos testes, cada pessoa usa a própria conta AWS e cria as próprias carteiras. É preciso estar autenticado nela (`aws login`), com permissão para `secretsmanager:CreateSecret` e `secretsmanager:DescribeSecret`.

```
npm install
npm run carteiras:criar
```

O comando cria uma carteira para o buyer e outra para o seller, grava as chaves no Secrets Manager (`us-east-1`) e mostra só os endereços públicos. Rodar de novo não troca as chaves.

| Segredo | Quem deve ler |
| --- | --- |
| `confere/buyer/carteira-testnet` | Só o serviço que assina o pagamento |
| `confere/seller/carteira-testnet` | Só o seller, se precisar assinar |

Depois, peça USDC em <https://faucet.circle.com> (rede Base Sepolia) para o endereço do buyer e confira:

```
npm run carteiras:saldo -- 0xEnderecoDoBuyer
```

As consultas à rede têm limite de 10 s por tentativa e até 2 novas tentativas. Para trocar o RPC público, defina `BASE_SEPOLIA_RPC_URL`.

## Preços anunciados pelo Seller

Cada oferta do manifesto inclui `precoReferenciaCentavos`, usado pelo Buyer para descontar o valor de referência em reais do teto da compra. Os valores são `36` para `consulta-basica` e `1403` para `dossie-completo`. O `payment.amount` é independente e representa unidades atômicas de USDC; para a demo, use `360` e `14030`, respectivamente. Na resposta `402`, `accepts[]` continua sendo a fonte autoritativa dos termos de pagamento.

## Compra (issue 17)

| Arquivo | O que faz |
| --- | --- |
| `src/ofertas.ts` | Consulta os vendedores do cadastro e escolhe a oferta mais barata do produto pedido que caiba no mandato |
| `src/policy-guard.ts` | Compara a oferta e o `402` com o cadastro e reserva o valor no ledger. Só ele gera a ordem de pagamento |
| `src/autorizacao.ts` | Assina a ordem (EIP-3009) e só devolve a assinatura depois de gravada |

- O endereço do vendedor e a carteira que recebe mudam de conta para conta: entram pelo cadastro, nunca pelo código.
- Para cada produto, o cadastro traz `offerId`, `caminho`, a faixa de preço em reais (`precoCentavos`) e o máximo em USDC (`maximoUsdcAtomico`). O que ficar fora é bloqueado, tanto na escolha quanto antes de assinar. Se o vendedor mudar o preço, atualize o cadastro.
- Limites fixos: 1 USDC de teste por pagamento e autorização válida por até 10 minutos.
- A oferta precisa trazer `precoReferenciaCentavos`, porque o mandato limita em reais. Sem esse campo, ela é descartada.

## Recuperação (issue 18)

`src/pagamento.ts` envia o pagamento e recupera o que ficou sem resposta. Primeiro pergunta ao vendedor pela `idempotencyKey`. Se ele não resolver, `src/nonce.ts` consulta a rede:

| Nonce na rede | O que acontece | Resultado |
| --- | --- | --- |
| Usado | Confirma o gasto no ledger e guarda o `txHash` | `pago_sem_relatorio`, até o vendedor entregar |
| Livre e válido | Reenvia a mesma autorização | `concluido` ou `aguardando` |
| Livre e vencido | Libera a reserva, 60 s depois do vencimento | `vencido` |

- Uma recusa do vendedor não libera a reserva: ele ainda tem uma assinatura que vale até vencer.
- Depois de `vencido`, uma nova tentativa precisa de outro `toolUseId`.
- Estados gravados: `AWAITING_PAYMENT`, `PAYMENT_SENT`, `COMPLETED`, `FAILED_RECOVERABLE` e `BLOCKED`.

As autorizações ficam na tabela do Buyer (`src/repositorio-dynamo.ts`), com `pk` = `COMPANY#<empresa>` e `sk` = `PAYMENT#<taskId>#<toolUseId>`. Quem grava precisa só de `dynamodb:GetItem` e `dynamodb:PutItem`. A versão em memória é para testes.

## Ligação com a triagem

`criarVerificacaoPaga` (`src/verificacao-paga.ts`) devolve o `PaidVerificationPort` que a triagem do Buyer Core espera. Basta passar em `createApp({ buyerCore, paidVerification })`, com o mesmo `buyerCore` nos dois.

- `basic` compra a consulta básica e `full`, o dossiê completo, com o mandato ativo da empresa.
- A chave da compra sai do CNPJ e do produto. Analisar de novo continua a compra que já começou, mesmo em outro processo.
- Um relatório com menos de 30 dias é reaproveitado, com custo zero. O dossiê completo também serve para quem pede a consulta básica, e vale no lugar dela. Uma compra que venceu sem cobrança dá lugar a outra.
- A triagem só recebe `null` quando não há relatório, mesmo que o pagamento já tenha saído. O motivo vai para `registrar`, por exemplo `pago_sem_relatorio` ou `sem_mandato`.

## Contrato com o seller (proposta)

`src/compra.ts` faz a compra inteira e `src/cliente-seller.ts` conversa com o seller pelo [x402 v2](https://github.com/x402-foundation/x402/blob/main/specs/transports-v2/http.md). **Falta o seller implementar esta parte:**

1. Cada oferta do manifesto traz `precoReferenciaCentavos` (inteiro, em centavos).
2. O pedido é `POST /v1/risk-dossier` com `cnpj` (sem pontuação), `ofertaId` (o `offerId` do manifesto) e `idempotencyKey`.

| Situação | Resposta do seller |
| --- | --- |
| Sem pagamento | `402` com `PAYMENT-REQUIRED`. O `accepts` traz a oferta pedida, com valor e `payTo` do manifesto e `maxTimeoutSeconds` de até 600 |
| Com `PAYMENT-SIGNATURE` válido | `200` com `cnpj`, `riskLevel` (`low` ou `high`) e `summary`, e `PAYMENT-RESPONSE` com a transação |
| Pagamento recusado | `402` com `PAYMENT-RESPONSE` e `success: false` |
| Mesma `idempotencyKey`, já paga, com ou sem pagamento | `200` com o mesmo relatório, sem cobrar |
| Mesma `idempotencyKey`, ainda confirmando | `202` |
| Mesma `idempotencyKey`, com outro CNPJ ou outra oferta | `409` |

Para validar e liquidar, o seller pode usar o facilitador `https://x402.org/facilitator`, que atende a Base Sepolia e paga o gás.

Se o serviço cair entre reservar o valor e gravar a autorização, `comprar` devolve `em_andamento`. Nada foi pago, mas a reserva fica presa no ledger. Pela triagem, novas análises desse CNPJ e produto também param aí, até alguém liberar a reserva no ledger.
