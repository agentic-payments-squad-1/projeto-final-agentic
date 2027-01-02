# Confere: requisitos iniciais

Versão 0.1, 29/12/2026. Rascunho para revisão da equipe. O nome do produto é provisório.

## 1. Problema

Empresas perdem dinheiro com boletos falsos ou adulterados: beneficiário trocado, CNPJ laranja, cobrança de serviço que ninguém pediu. O financeiro precisa decidir rápido, e conferir cada boleto à mão não é viável.

## 2. Solução

Um agente que confere o boleto antes do pagamento, integrado ao ERP da empresa.

- **Conferência grátis:** compara o boleto com cadastro, histórico e pedidos em aberto.
- **Verificação paga:** compra um dossiê externo só quando o boleto é desconhecido, divergente ou de valor alto.

O agente compra evidência. Ele não paga nem libera boletos: a decisão é sempre de uma pessoa.

**Foco no desafio:** Buyer. O vendedor da verificação é um serviço de referência, mantido simples.

## 3. Quem participa

| Participante | O que faz |
| --- | --- |
| Analista financeiro | Confere o lote, analisa exceções, libera ou segura boletos |
| Gestor financeiro | Define e assina os limites de gasto, acompanha o resultado |
| Agente comprador | Faz a triagem e compra a verificação dentro da autorização |
| Vendedor da verificação | Publica preço, cobra por consulta e entrega o dossiê |

A POC ainda não separa os perfis de analista e gestor.

## 4. Fluxo principal

1. Os boletos chegam do ERP.
2. O agente faz a conferência grátis de todos.
3. Nos casos de risco, compra a verificação, se a autorização permitir.
4. Cada boleto recebe um resultado: **Pode pagar**, **Confirmar antes** ou **Não pagar**.
5. O analista libera de uma vez os que podem ser pagos e trata as exceções.
6. A decisão volta para o ERP, onde o pagamento acontece.

## 5. Requisitos funcionais

Situação na POC: **Feito** (funciona, com dados fictícios), **Simulado** (o fluxo aparece, mas a integração não é real) ou **Falta**.

### Conferência grátis

| ID | Requisito | POC |
| --- | --- | --- |
| RF01 | Receber os boletos a pagar do ERP | Simulado |
| RF02 | Permitir incluir um boleto pela linha digitável, com nome e CNPJ de quem recebe | Feito |
| RF03 | Ler banco, valor e vencimento da linha digitável e validar os dígitos de controle | Feito |
| RF04 | Comparar CNPJ, banco, valor e cobrança esperada com o cadastro e o histórico | Feito |
| RF05 | Identificar boleto que já foi pago | Feito |
| RF06 | Ler contas de consumo e tributos (48 dígitos) | Falta |
| RF24 | Comparar o CNPJ impresso no boleto com o CNPJ de quem recebe o dinheiro (`cnpjQueRecebe`) | Falta |

**Sobre o RF24:** a linha digitável não traz o CNPJ de quem recebe. Um golpista pode imprimir o CNPJ do fornecedor verdadeiro em um boleto que paga a outra pessoa. O `cnpjQueRecebe` vem de uma base simulada no backend, consultada pela linha digitável, e nunca do formulário, do PDF ou do chat. Em produção, o dado viria do banco.

### Verificação paga

| ID | Requisito | POC |
| --- | --- | --- |
| RF07 | Acionar a verificação só em boleto desconhecido, divergente ou de valor alto | Feito |
| RF08 | O agente escolhe, conforme o contexto, entre consulta básica, dossiê completo, não comprar ou chamar uma pessoa | Falta |
| RF09 | Pagar a consulta por x402, em testnet | Simulado |
| RF10 | Receber o resultado: idade e situação do CNPJ na consulta básica; também mudanças de sócios, ramo e denúncias no dossiê completo | Simulado |
| RF11 | Reaproveitar o dossiê do mesmo CNPJ por 30 dias, sem nova cobrança | Feito |
| RF12 | Não comprar quando a consulta não muda a resposta ou não compensa pelo valor | Feito |
| RF13 | Após perder a confirmação, consultar o estado do pedido antes de pagar de novo | Simulado |
| RF25 | Gravar a autorização de pagamento assinada, com o nonce e a validade, antes de enviá-la | Falta |

**Escolha do agente (RF08).** O agente informa só o boleto, a oferta e o motivo. O código define preço e destinatário e valida limite, fornecedor e validade. Se a verificação era necessária e não foi comprada, o resultado é "Confirmar antes".

| Contexto | Escolha esperada |
| --- | --- |
| Fornecedor novo, boleto de R$ 800 | Consulta básica |
| O mesmo fornecedor, boleto de R$ 48.000 | Dossiê completo |
| Já existe dossiê recente do CNPJ | Não comprar |
| Vence hoje e a API está fora do ar | Chamar uma pessoa |

**Recuperação do pagamento (RF13 e RF25).** Primeiro, consultar o vendedor pelo `idempotencyKey`. Se ele não resolver, consultar o nonce na rede:

| Situação do nonce | O que fazer |
| --- | --- |
| Já usado | Foi pago: recuperar o relatório e o `txHash`, sem nova cobrança |
| Não usado e ainda válido | Reenviar a mesma autorização, nunca assinar outra |
| Não usado e vencido | Liberar o valor reservado e permitir nova tentativa |

### Decisão

| ID | Requisito | POC |
| --- | --- | --- |
| RF14 | Mostrar o resultado com o motivo e a comparação entre boleto e histórico | Feito |
| RF15 | Liberar em lote os boletos classificados como "Pode pagar" | Feito |
| RF16 | Exigir registro de texto para liberar boleto em "Confirmar antes" ou "Não pagar" | Feito |
| RF17 | Permitir segurar um boleto e desfazer uma decisão | Feito |
| RF18 | Devolver a decisão ao ERP | Falta |

### Autorização, chat e acompanhamento

| ID | Requisito | POC |
| --- | --- | --- |
| RF19 | Definir teto por consulta, teto mensal, fornecedores permitidos e validade | Feito |
| RF20 | Assinar a autorização como mandato AP2 e permitir revogação | Simulado |
| RF21 | Explicar resultados e responder sobre pendências e gastos pelo chat | Simulado |
| RF22 | Mostrar recibo de cada compra e o motivo de cada bloqueio | Simulado |
| RF23 | Comparar o custo de não verificar, usar só a conferência grátis, verificar tudo e usar o Confere | Feito, menos "só a conferência grátis" |

## 6. Regras de negócio

| ID | Regra | Valor inicial |
| --- | --- | --- |
| RN01 | Variação de valor aceita sobre a média do fornecedor | 15% |
| RN02 | Valor alto, que exige verificação mesmo se tudo bater | R$ 10.000 |
| RN03 | Valor mínimo do boleto para comprar verificação | R$ 140 |
| RN04 | Teto por consulta | R$ 15 |
| RN05 | Teto mensal de consultas | R$ 500 |
| RN06 | Limites são aplicados em código. O chat não muda limite, preço nem fornecedor permitido | Fixa |
| RN07 | O preço vem da oferta do vendedor, nunca do texto do usuário | Fixa |
| RN08 | Um mesmo pedido de consulta é cobrado no máximo uma vez | Fixa |

**De onde vêm os valores**

- **Dossiê completo, R$ 14,03:** preço de referência de uma [consulta de risco de empresa](https://www.directd.com.br/central-de-ajuda/apis/catalogo/BoaVistaRiscoPositivoPJ). Por isso o teto por consulta é de R$ 15.
- **Consulta básica, R$ 0,36:** preço de referência de uma [consulta de CNPJ na Receita Federal](https://www.directd.com.br/central-de-ajuda/apis/catalogo/ReceitaFederalPessoaJuridica), visto em 2026-12-30. Substitui a hipótese anterior de R$ 2, que não tinha fonte.
- **Teto mensal, R$ 500:** supõe 1.000 boletos por mês e 100 suspeitos, com 80 consultas básicas e 20 completas. O gasto seria de cerca de R$ 309 (80 × R$ 0,36 + 20 × R$ 14,03).
- **Valor mínimo, R$ 140:** preço do dossiê completo dividido por uma chance suposta de 10% de evitar um golpe.

Em testnet, o pagamento usa um valor simbólico, mostrado separado do preço de referência em reais.

**Como o resultado é definido**

| Situação | Resultado |
| --- | --- |
| O CNPJ impresso é diferente do CNPJ de quem recebe | Não pagar |
| Não foi possível saber quem recebe | Confirmar antes |
| Tudo bate e o valor não é alto | Pode pagar |
| Tudo bate, o valor é alto e o dossiê indica risco baixo | Pode pagar |
| Há divergência ou o fornecedor é desconhecido, sem risco alto no dossiê | Confirmar antes |
| A verificação era necessária e não foi comprada | Confirmar antes |
| O dossiê indica risco alto | Não pagar |
| O boleto já foi pago ou a linha digitável é inválida | Não pagar |

## 7. Requisitos não funcionais

Valem para a versão final. A POC roda só no navegador e não atende a esta lista.

| ID | Requisito |
| --- | --- |
| RNF01 | Frontend, autenticação e backend na AWS, funcionando com os serviços locais desligados |
| RNF02 | Cada empresa acessa somente os próprios dados |
| RNF03 | Regras de gasto executadas no backend |
| RNF04 | Chaves privadas protegidas e acesso à assinatura restrito |
| RNF05 | Registro de decisão, autorização, valor e estado do pagamento por tarefa |
| RNF06 | Infraestrutura como código |
| RNF07 | Testes automatizados das regras críticas |
| RNF08 | Pull requests com revisão entre colegas |
| RNF09 | Somente ativos de teste e dados fictícios |

## 8. Cenários de aceite

**1. Transação concluída**
- Dado um boleto conhecido, com dados e valor normais, o resultado é "Pode pagar" e o custo é zero.
- Dado um boleto com nome de fornecedor conhecido e outro CNPJ, o agente compra o dossiê, alerta "Não pagar" e guarda o recibo com o hash da transação.
- Dado um boleto com o CNPJ do fornecedor impresso, mas que paga a outro CNPJ, o resultado é "Não pagar", sem custo de consulta.
- Dado o mesmo fornecedor novo com um boleto de R$ 800 e outro de R$ 48.000, o agente escolhe consultas diferentes e explica o motivo.

**2. Operação bloqueada**
- Dado um pedido no chat por consulta acima do teto ou de fornecedor não autorizado, a compra é recusada, nada é cobrado e o motivo fica registrado.

**3. Falha recuperada**
- Dada uma queda de conexão depois do pagamento, o agente consulta o estado do pedido, recebe o mesmo relatório e não há segunda cobrança.
- Dada uma queda antes de receber o `txHash`, o sistema usa a autorização gravada para descobrir se o pagamento passou.

## 9. Indicador de negócio

**Proposta de KPI principal:** custo total por boleto, somando perdas com golpes, consultas e operação.

A comparação usa os mesmos boletos em quatro formas de trabalho:

1. Sem verificação.
2. Só com a conferência grátis.
3. Com verificação paga em todos.
4. Com o Confere.

O ganho do Confere é medido contra a forma 2, porque é ela que mostra o que a consulta paga acrescenta. Informar também quantos boletos legítimos foram retidos.

**Amostra:** hoje é o lote fictício de 12 boletos, pequena para sustentar uma conclusão. A meta é gerar cerca de 200 boletos fictícios por script, cada um marcado como golpe ou legítimo. O agente não vê essa marcação.

**Ainda falta:** fontes para a frequência e o valor médio dos golpes. Até lá, são hipóteses. A memória de cálculo deve indicar com qual taxa de golpes o ganho acaba.

## 10. Fora do escopo

- Pagar o boleto.
- Integração com outras equipes.
- Uso de dinheiro real.
- Vender a verificação como produto principal.

## 11. Decisões em aberto

| Pergunta | Hoje na POC |
| --- | --- |
| Comprar dossiê quando só o valor diverge? Ele avalia a empresa, não explica o valor | Compra |
| Analista e gestor terão acessos diferentes? | Não |
| Quais números reais sustentam o cálculo de retorno? | Hipóteses |
| Qual ERP ou formato de arquivo será a primeira integração? | Simulado |
| Quais serviços AWS, rede de teste e modelo de linguagem serão usados? | A POC cita Base Sepolia e USDC, sem uso real |
| O que diz o restante do enunciado, cortado após a tabela de cenários? | Não considerado |
