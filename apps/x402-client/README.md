# x402-client

Frente 3: carteiras de teste e, nas próximas issues, pagamento x402 e recuperação. Rede fixa: Base Sepolia (`eip155:84532`), com USDC de teste.

## Carteiras (issue 5)

É preciso estar autenticado na conta AWS da equipe, com permissão para `secretsmanager:CreateSecret` e `secretsmanager:DescribeSecret`.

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
