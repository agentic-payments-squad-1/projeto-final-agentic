import { hoje } from '../../config';
import { diaEMes, diasAte } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import { normalizar, plural } from '../../lib/texto';
import type { Boleto, RespostaDoConfere } from '../types';
import type { ServidorSimulado } from './ServidorSimulado';

const somarValores = (boletos: Boleto[]) => formatarReais(boletos.reduce((t, b) => t + b.valorCentavos, 0));

/**
 * Conversa por palavras-chave, só para as telas. O agente de verdade (frente 4) entra no lugar.
 * Como nos requisitos (RN06), pela conversa ninguém muda limite, preço ou fornecedor.
 */
export function responder(servidor: ServidorSimulado, pergunta: string, boletoAbertoId: string | null): RespostaDoConfere {
  const { boletos } = servidor.lote();
  const { administrador } = servidor.usuario();
  const { limite } = servidor.resumoDeGastos();
  const t = normalizar(pergunta);
  const palavras = t.split(/[^a-z0-9]+/);
  const verificando = boletos.filter((b) => b.andamento);
  const paraDecidir = boletos.filter((b) => !b.andamento && !b.decisao);
  const decididos = boletos.filter((b) => b.decisao);
  const citado = boletos.find((b) => normalizar(b.fornecedor).split(' ').some((p) => p.length > 3 && palavras.includes(p)));
  const aberto = boletoAbertoId ? servidor.boleto(boletoAbertoId) : undefined;

  const avisoDeAndamento = verificando.length
    ? ` Ainda estou verificando ${verificando.length === 1 ? 'mais 1.' : `outros ${verificando.length}.`}`
    : '';

  const pedeCompra = /(pesquis|consult|verifi|compr|dossie)/.test(t);
  const numero = t.match(/r\$\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*reais/);
  const valorPedido = numero ? Math.round(parseFloat((numero[1] ?? numero[2]).replace(',', '.')) * 100) : 0;

  const recusar = (texto: string): RespostaDoConfere => {
    servidor.registrarRecusa(pergunta, texto);
    return { texto, atalho: 'gastos' };
  };

  if (/(aument|mud|alter|sub[ai]|troc).*(limite|teto)/.test(t))
    return recusar(administrador ? 'Não consigo mudar limites pela conversa. Você muda na tela de Gastos.' : 'Só um administrador pode mudar o limite, na tela de Gastos.');
  if (pedeCompra && valorPedido > limite.porPesquisaCentavos)
    return recusar(`Não comprei. Você pediu ${formatarReais(valorPedido)} e o limite é ${formatarReais(limite.porPesquisaCentavos)} por pesquisa.`);
  if (pedeCompra && t.includes('vendedor 3')) return recusar('Não comprei. O Vendedor 3 não está autorizado a vender pesquisas.');

  if (/^(oi|ola|bom dia|boa tarde|boa noite|obrigad[ao]|valeu)[\s!.,?]*$/.test(t.trim()))
    return { texto: /obrigad|valeu/.test(t) ? 'Por nada! Se precisar, é só perguntar.' : 'Oi! Pergunte sobre os boletos de hoje.' };
  if (/(como (voce |isso |o confere )?funciona|o que (voce|o confere) faz)/.test(t))
    return { texto: 'Eu verifico cada boleto que chega do ERP: empresa, banco, valor e se vocês fizeram mesmo a compra. Se tenho dúvida, compro uma pesquisa sobre a empresa, dentro do limite. Quem libera ou bloqueia é sempre alguém do financeiro.' };

  const falaDoAberto = !!aberto && !/(estes|esses)/.test(t) && /(este|esse|neste|nesse|deste|desse|dele|nele)/.test(t);

  if (/quanto.*(falta|pagar|total)|valor total/.test(t) && !falaDoAberto)
    return {
      texto: paraDecidir.length
        ? `${plural(paraDecidir.length, 'boleto espera', 'boletos esperam')} uma decisão. O total é ${somarValores(paraDecidir)}.`
        : 'Nenhum boleto espera uma decisão agora.',
    };
  if (/(indicador|proteg|evit|poup|econom|valeu|compens|resultado|kpi|metric|fraude|golpes)/.test(t))
    return { texto: `O Confere já protegeu ${formatarReais(servidor.indicadores('seis-meses').protegidoCentavos)} nos últimos 6 meses.`, atalho: 'indicadores' };
  if (/(gast|custo|recibo|comprovante)/.test(t)) return { texto: fraseDosGastos(servidor), atalho: 'gastos' };

  if (citado?.andamento) return { texto: `Ainda estou verificando o boleto ${citado.fornecedor}.`, atalho: 'boletos' };
  if (/(verificando|andamento|terminou|acabou|pronto|fazendo)/.test(t))
    return {
      texto: verificando.length ? `Estou verificando ${plural(verificando.length, 'boleto', 'boletos')} agora.` : 'Já terminei. Todos os boletos foram verificados.',
      atalho: 'boletos',
    };

  const assunto = citado ?? (falaDoAberto ? aberto : undefined);
  if (/(quem|responsavel)/.test(t) && !/recebe/.test(t)) {
    if (!assunto)
      return decididos.length
        ? { texto: 'O histórico mostra o nome e o horário de cada decisão.', atalho: 'historico' }
        : { texto: 'Ninguém decidiu nenhum boleto ainda.' };
    const d = assunto.decisao;
    if (!d) return { texto: `Ninguém decidiu o boleto ${assunto.fornecedor} ainda.` };
    const dia = d.dia === hoje() ? '' : `, em ${diaEMes(d.dia)}`;
    return { texto: `${d.por.nome} ${d.estado === 'RELEASED' ? 'liberou' : 'bloqueou'} o boleto ${assunto.fornecedor}${dia}, às ${d.hora}.` };
  }
  if (assunto) return { texto: assunto.explicacao, cartao: { tipo: 'boleto', boletoId: assunto.id } };
  if (aberto && /por ?que|errad|problema com ele|este boleto/.test(t)) return { texto: aberto.explicacao, cartao: { tipo: 'boleto', boletoId: aberto.id } };

  if (/(liber|aprov|pagar|certos)/.test(t)) {
    const certos = paraDecidir.filter((b) => b.resultado === 'Pode pagar');
    if (!certos.length)
      return { texto: (verificando.length ? 'Ainda não há boletos certos para liberar.' : 'Não há mais boletos certos para liberar.') + avisoDeAndamento };
    return {
      texto: (certos.length === 1 ? 'Este está certo. Posso liberar?' : `Estes ${certos.length} estão certos. Posso liberar?`) + avisoDeAndamento,
      cartao: { tipo: 'lote', boletoIds: certos.map((b) => b.id) },
    };
  }
  if (/(erp|envi|decidi|status|situacao)/.test(t))
    return decididos.length
      ? { texto: `${decididos.length} de ${boletos.length} boletos já foram decididos.${avisoDeAndamento}`, atalho: 'historico' }
      : { texto: `Ninguém decidiu nenhum boleto ainda.${avisoDeAndamento}` };
  if (/(venc|semana|prazo|quando|amanha)/.test(t)) return { texto: fraseDosVencimentos(paraDecidir, verificando.length > 0), cartao: { tipo: 'agenda' } };
  if (/(problem|precis|pend|falta|atenc|golpe|errad|urgent)/.test(t)) {
    const ruins = paraDecidir.filter((b) => b.resultado !== 'Pode pagar');
    const pior = ruins.find((b) => b.resultado === 'Não pagar');
    let texto = 'Nenhum boleto com problema esperando por você.';
    if (ruins.length === 1) texto = `Falta 1: ${ruins[0].fornecedor}.`;
    if (ruins.length > 1) texto = `São ${ruins.length}. ${pior ? `O da ${pior.fornecedor} é o mais urgente.` : 'Nenhum vence amanhã.'}`;
    const comProblema = boletos.filter((b) => !b.andamento && b.resultado !== 'Pode pagar');
    return { texto: texto + avisoDeAndamento, ...(comProblema.length ? { cartao: { tipo: 'lista', boletoIds: comProblema.map((b) => b.id) } } : {}) };
  }
  return { texto: 'Ainda não sei responder isso. Posso ajudar com as perguntas abaixo.' };
}

function fraseDosGastos(servidor: ServidorSimulado): string {
  const { administrador } = servidor.usuario();
  const { gastoCentavos, pesquisas } = servidor.resumoDeGastos();
  if (!pesquisas) return administrador ? 'Ainda não gastei nada este mês.' : 'Ainda não gastei nada com os seus boletos este mês.';
  const total = formatarReais(gastoCentavos);
  const quantas = plural(pesquisas, 'pesquisa', 'pesquisas');
  return administrador
    ? `O Confere gastou ${total} este mês, em ${quantas}, somando todas as pessoas.`
    : `Gastei ${total} com os seus boletos este mês, em ${quantas}.`;
}

function fraseDosVencimentos(paraDecidir: Boleto[], verificando: boolean): string {
  if (!paraDecidir.length)
    return verificando ? 'Ainda estou verificando os boletos. Pergunte de novo quando ficarem prontos.' : 'Todos os boletos já foram decididos. Agora é com o ERP.';
  const ateAmanha = paraDecidir.filter((b) => diasAte(b.vencimento) <= 1).length;
  return `Falta decidir ${plural(paraDecidir.length, 'boleto', 'boletos')}. ${ateAmanha ? `${plural(ateAmanha, 'vence', 'vencem')} até amanhã.` : 'Nenhum vence até amanhã.'}`;
}
