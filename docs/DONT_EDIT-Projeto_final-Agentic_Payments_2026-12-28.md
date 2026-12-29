# Projeto final - Agentic Payments

**Equipes de 4 pessoas · Tema aberto · 15 minutos por equipe na banca**

## O desafio

Como sua empresa pode gerar valor ao **comprar com agentes** ou **vender para agentes**? Escolham uma oportunidade de negócio, construam um MVP funcional na AWS e mostrem à banca quem se beneficia, como o pagamento viabiliza a solução e em que condições ela compensa.

O tema é livre. Escolham uma das duas perspectivas para orientar o produto.

| Foco | Produto principal | O que completa a demonstração |
|---|---|---|
| **Buyer · Comprar com agentes** | Um agente decide o que contratar e paga em nome de uma pessoa ou empresa, dentro da autorização recebida. | Um serviço vendedor de referência ou uma integração com um fornecedor em ambiente de testes. |
| **Seller · Vender para agentes** | Um serviço que agentes conseguem descobrir, avaliar, contratar e pagar, com entrega e comprovante vinculados ao pedido. | Um agente comprador de referência desenvolvido pela equipe, capaz de escolher uma oferta ou desistir da compra. |

Cada equipe demonstra os dois lados da transação de forma independente. Concentrem a complexidade no produto principal e mantenham a outra ponta simples. Integrações entre equipes ficam fora do escopo.

## Como escolher um bom problema

- **Buyer:** como o cliente decide hoje? Quanto custa uma decisão ruim? Quando o agente deve comprar, desistir ou pedir aprovação?
- **Seller:** quem pagaria pela oferta, com que frequência e por que a escolheria? Quanto custa atender cada pedido? A venda gera receita adicional ou substitui uma venda de outro canal?
- **Para ambos:** qual indicador de negócio permite comparar a situação atual com a solução?

### Exemplos com potencial de retorno

Os exemplos são pontos de partida. Cada equipe pode propor outro domínio e deve testar sua hipótese de retorno.

| Oportunidade | Como funciona a jornada | Como verificar se compensa |
|---|---|---|
| **Buyer · Reposição de estoque em uma rede de lojas** | Diante de uma provável ruptura, comparar a transferência entre lojas com a compra emergencial. Pagar pelo transporte ou pelo pedido autorizado. | Comparar a margem das vendas recuperadas com os custos extras de compra, frete e estoque. Verificar se a transferência causou falta na loja de origem. |
| **Buyer · Frete para pedidos com prazo contratual** | Ler as condições do pedido, consultar transportadoras e contratar o frete expresso quando o risco de atraso justificar o adicional. | Comparar frete e multas por atraso nos mesmos pedidos. Acompanhar também a taxa de entregas no prazo para detectar perda de qualidade. |
| **Buyer · Manutenção de equipamentos em campo** | Interpretar o chamado e o histórico do equipamento. Comprar um diagnóstico remoto ou contratar uma visita técnica conforme a urgência e o custo da parada. | Comparar o custo total por chamado resolvido, incluindo diagnóstico, visitas repetidas e horas de parada. Verificar se houve aumento no tempo de resolução. |
| **Seller · Coleta de cargas em rotas com capacidade ociosa** | O agente de uma loja consulta horários e preços, paga pela reserva e recebe um código de coleta. | Calcular a margem adicional das vagas vendidas, descontando desvios, manuseio, taxas e vendas que migraram de outro canal. |
| **Seller · Diagnóstico remoto de equipamentos** | Um agente de manutenção compra uma análise dos sinais de falha e recebe uma recomendação antes de enviar um técnico. | Comparar o preço com o custo das visitas que o cliente evita. Para o vendedor, descontar processamento, revisão humana e suporte por diagnóstico. |

## Escopo técnico

- **Aplicação na AWS.** Entreguem frontend, autenticação e backend funcionais. Protejam as operações do agente e os dados de cada usuário. A jornada deve funcionar com os serviços locais desligados.
- **Decisão de compra.** Mostrem como uma mudança de contexto altera a escolha do agente. No foco buyer, expliquem a decisão e o resultado ao usuário. No foco seller, publiquem preço, condições e descrição das ofertas em formato que o agente de referência consiga consultar.
- **Entrega do seller.** Se o vendedor for o produto principal, validem o pagamento contra a oferta e o pedido antes de liberar o recurso. O comprador deve conseguir consultar o estado da contratação e recuperar o comprovante.

- **Pagamento em testnet.** Executem ao menos uma transação confirmada em rede de testes e vinculem o comprovante à tarefa. Os dados de negócio podem ser fictícios. Usem somente ativos de teste.
- **Autorização e custódia.** Apliquem em código as regras de gasto, os destinatários permitidos e as situações que exigem aprovação humana. O prompt não pode ampliar permissões. Restrinjam o acesso à assinatura e protejam as chaves privadas.
- **Falhas e auditoria.** Tratem falhas como indisponibilidade do fornecedor, recusa ou confirmação pendente. Evitem cobranças duplicadas em novas tentativas. Registrem a decisão, a autorização, o valor e o estado do pagamento por tarefa.
- **Engenharia em equipe.** Definam a infraestrutura como código. Trabalhem no GitHub com pull requests, revisão entre colegas e testes automatizados para as regras críticas.

### Escolha do protocolo

Implementem **pelo menos um protocolo aberto** na autorização da compra, no checkout ou no pagamento. A escolha é da equipe. Expliquem que necessidade do produto orientou essa decisão e mostrem o protocolo em uso na jornada.

- **x402** para cobrar por chamadas a APIs ou serviços via HTTP.
- **AP2** para registrar e verificar, por meio de mandatos, o que o usuário autorizou o agente a comprar e pagar.
- **UCP** para integrar o agente ao checkout de um estabelecimento.

Incentivamos a exploração de um protocolo novo para a equipe, especialmente o AP2 em cenários de delegação de autoridade. Quem optar apenas pelo x402 deve demonstrar uma evolução técnica em relação ao desafio anterior, como recuperar uma compra após perda de confirmação sem duplicar o pagamento ou a reserva.

A combinação de protocolos é opcional. A2A e MCP podem complementar a solução na comunicação entre agentes ou no acesso a ferramentas. Para cumprir o requisito, a equipe precisa implementar também o fluxo de autorização, checkout ou pagamento com um protocolo aberto e concluir a transação em testnet.

## Resultado de negócio e viabilidade

Escolham **um KPI principal** e comparem o processo atual com a solução nos mesmos casos. Informem o tamanho da amostra, o valor inicial, o resultado e a variação. Dados simulados são aceitos e devem ser identificados. Expliquem as hipóteses usadas.

Estimem o custo de operar a solução no volume escolhido. Incluam AWS, inferência, dados, taxas de pagamento e custos de implantação relevantes. Separem o valor da compra das taxas para evitar dupla contagem. Indiquem quando o benefício deixa de cobrir o custo.

**Buyer · Exemplo simulado de logística.** Nos mesmos 100 pedidos, o frete passou de R$ 4.000 para R$ 4.300 e as multas caíram de R$ 900 para R$ 250. O custo de frete e multas por pedido caiu de R$ 49 para R$ 45,50. Com R$ 100 de operação da solução no período, a economia líquida foi de **R$ 250**. Se a operação custasse mais de R$ 350, o ganho desapareceria.

**Seller · Exemplo simulado de capacidade ociosa.** Em uma rota com 200 vagas mensais, a transportadora vendia 140. Com o novo canal, vendeu 170. A ocupação passou de 70% para 85%. Assumindo 30 vendas adicionais a R$ 40, custo variável de R$ 25 por venda e R$ 300 fixos por mês para manter o canal, o ganho mensal foi de **R$ 150**. O canal cobre seus custos a partir de 20 vendas adicionais.

## Entrega técnica

Compartilhem o link do código e reúnam no README ou em documentos vinculados:

- Arquitetura, instruções de configuração, testes, deploy e acesso à aplicação na AWS.
- Protocolo escolhido, justificativa, limitações e alternativas consideradas. Vinculem uma evidência do fluxo à transação de teste.
- Exemplos de pull requests revisados e uma descrição breve das contribuições de cada integrante.
- Passos e evidências para reproduzir os três cenários abaixo, com dados sensíveis ocultos.
- Comparação do KPI e memória de cálculo da viabilidade, com fontes e hipóteses.

Usem a coluna correspondente ao foco da equipe.

| Cenário | Buyer | Seller |
|---|---|---|
| Transação concluída | O agente escolhe, paga e usa o que comprou. | O agente de referência encontra a oferta, contrata, paga e recebe o recurso e o comprovante. |
| Operação bloqueada | Uma regra exige aprovação ou bloqueia a compra, mesmo que o chat peça o contrário. | O serviço recusa a liberação de um pedido quando o pagamento corresponde a outra oferta. |
| Falha ou incerteza | Após perder a confirmação, o agente verifica o estado antes de tentar pagar novamente. | Após uma interrupção, o cliente recupera o resultado sem nova cobrança nem duplicação da entrega. |

## Apresentação para a banca

**10 minutos de apresentação + 5 minutos de perguntas. Slides opcionais.** Usem a narrativa **problema → solução → resultado**. Escolham uma jornada que mostre por que o produto faz sentido para o negócio.

| Bloco | Tempo sugerido | O que apresentar |
|---|---:|---|
| Problema | 2 min | Quem é o cliente, como ele compra ou vende hoje e qual é o valor inicial do KPI? |
| Solução | 3 min | Como o produto funciona? Mostrem a arquitetura na AWS, a decisão do agente, o papel do protocolo escolhido e como a equipe controla a compra ou a entrega. |
| Resultado | 5 min | Demonstrem um pedido na AWS. Mostrem a ação do agente e o desfecho. Comparem o KPI, expliquem o impacto financeiro e indiquem o próximo passo. |
| Perguntas | 5 min | A banca pode dirigir perguntas técnicas ou de negócio a qualquer integrante. |

Preparem-se para responder à seguinte pergunta da banca com base nos registros da solução:

> Se um cliente contestar uma transação, como vocês demonstram o que foi autorizado, o que foi pago e o que foi entregue? Como localizam uma eventual falha?

### Participação dos quatro integrantes

Todos devem participar ativamente da apresentação e conhecer a solução de ponta a ponta. A equipe decide como distribuir as falas e o tempo. Uma divisão possível:

| Integrante | Participação sugerida | Tempo |
|---|---|---:|
| A | Contextualiza o problema, apresenta o usuário e o KPI inicial. | 2 min |
| B | Explica a solução, a arquitetura e as decisões técnicas. | 3 min |
| C | Conduz a demo na AWS, do pedido ao resultado. | 3 min |
| D | Compara os resultados, discute a viabilidade e apresenta o próximo passo. | 2 min |

### Preparação

Ensaiem as transições entre integrantes e deixem a aplicação e a carteira de teste prontas. Tenham um vídeo curto ou capturas de tela como alternativa. Protejam credenciais e dados sensíveis durante a demo. Se algo estiver incompleto, mostrem o que funciona, o bloqueio e o que tentaram.
 
