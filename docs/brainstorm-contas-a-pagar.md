Ideia: Agente Antifraude para Boletos (Foco Buyer · AP2 + x402 + testnet)
 
  Problema: empresas perdem dinheiro diariamente com golpes de boleto falso/adulterado (beneficiário trocado, CNPJ laranja).
 
  Solução: antes de pagar um boleto, o agente faz uma triagem para checar a confiabilidade do cobrador e só gasta dinheiro comprando verificação externa
  quando há risco:
 
  • Ferramenta gratuita (BD interno): checa histórico de pagamentos, fornecedores cadastrados, valor médio e conta esperada. Se tudo bate → baixo risco,
  custo R$ 0.
  • Ferramenta paga (API antifraude via x402): acionada só em boleto desconhecido, divergente ou de valor alto. Retorna um dossiê de risco consolidado
  (idade do CNPJ + alterações recentes de sócios/CNAE + compatibilidade do ramo + denúncias/score) — não só a data de criação, porque isso é dado público
  gratuito.
 
  Segurança (AP2): o financeiro autoriza antes (fora do chat) teto por consulta, teto mensal, provedores permitidos e validade. O LLM nunca define preço
  nem fura limite.
 
  Os 3 cenários da demo:
 
  1. Concluída: boleto conhecido sai de graça; boleto suspeito/alto aciona a API paga em testnet, detecta risco e alerta antes do pagamento (com recibo e
  txHash).
  2. Bloqueada: pedido no chat acima do limite ou para provedor não autorizado é barrado em código.
  3. Falha recuperada: se cair após pagar a consulta, recupera o mesmo relatório sem cobrar duas vezes.
 
  Pontos fortes:
 
  • 100% digital (sem estoque, frete ou devolução) — bem mais rápida de entregar na AWS.
  • ROI óbvio: compara sem verificação paga vs. pagar consulta em todo boleto vs. nosso agente (grátis no recorrente + pago só no suspeito). Evitar 1
  golpe já paga meses de operação.
  • O agente não paga o boleto, só compra evidência antes da decisão.