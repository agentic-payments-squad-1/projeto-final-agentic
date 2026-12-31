import type { Boleto, Decisao, FaseVerificacao, TipoVerificacao, Verificacao } from '../../api/types';
import type { NomeDoIcone } from '../../components/Icone';
import { APARENCIA, type Tom } from '../../components/resultado';
import { formatarReais } from '../../lib/dinheiro';

export const VERIFICACOES: Record<TipoVerificacao, { nome: string; icone: NomeDoIcone }> = {
  recebedor: { nome: 'Quem recebe', icone: 'predio' },
  banco: { nome: 'Banco', icone: 'banco' },
  reputacao: { nome: 'Reputação da empresa', icone: 'lupa' },
  valor: { nome: 'Valor', icone: 'barras' },
  cobranca: { nome: 'Cobrança esperada', icone: 'caixa' },
  repetido: { nome: 'Boleto repetido', icone: 'copia' },
};

export const SITUACOES: Record<Verificacao['situacao'], { tom: Tom; icone: NomeDoIcone; texto: string }> = {
  ok: { tom: 'pode-pagar', icone: 'ok', texto: 'Certo' },
  atencao: { tom: 'confirmar', icone: 'exclamacao', texto: 'Atenção' },
  problema: { tom: 'nao-pagar', icone: 'fechar', texto: 'Problema' },
  'sem-dados': { tom: 'neutro', icone: 'traco', texto: 'Sem dados' },
};

export const temProblema = (v: Verificacao) => v.situacao === 'problema' || v.situacao === 'atencao';

const FASES: Record<FaseVerificacao, { texto: string; icone: NomeDoIcone }> = {
  NA_FILA: { texto: 'Na fila', icone: 'relogio' },
  CADASTRO: { texto: 'Lendo o PDF e comparando com o cadastro', icone: 'predio' },
  VALOR: { texto: 'Conferindo o valor e se a compra existe', icone: 'barras' },
  AVALIANDO: { texto: 'Vendo se precisa pesquisar a empresa', icone: 'lupa' },
  PESQUISANDO: { texto: 'Pesquisando a empresa', icone: 'recibo' },
  LENDO_PESQUISA: { texto: 'Lendo o resultado da pesquisa', icone: 'lupa' },
};

export function lerAndamento({ fase, parado, precoDaPesquisaCentavos }: NonNullable<Boleto['andamento']>) {
  if (parado === 'PAUSA') return { texto: 'Parado: as compras estão pausadas', icone: FASES[fase].icone };
  if (parado === 'LIMITE') return { texto: 'Parado: a pesquisa passa do limite autorizado', icone: FASES[fase].icone };
  if (fase === 'PESQUISANDO') return { ...FASES[fase], texto: `${FASES[fase].texto} por ${formatarReais(precoDaPesquisaCentavos)}` };
  return FASES[fase];
}

export function lerErp({ erp }: Decisao): { texto: string; tom: Tom; icone: NomeDoIcone } {
  if (erp.estado === 'FALHOU') return { texto: 'O ERP não respondeu', tom: 'nao-pagar', icone: 'exclamacao' };
  if (erp.estado === 'ENVIANDO') return { texto: 'Enviando ao ERP', tom: 'neutro', icone: 'relogio' };
  return { texto: `ERP recebeu às ${erp.hora}`, tom: 'pode-pagar', icone: 'ok' };
}

export function lerDecisao(d: Decisao): { texto: string; tom: Tom; icone: NomeDoIcone } {
  return d.estado === 'RELEASED'
    ? { texto: `Liberado por ${d.por.nome}`, tom: 'pode-pagar', icone: 'ok' }
    : { texto: `Bloqueado por ${d.por.nome}`, tom: 'nao-pagar', icone: 'veto' };
}

/** Uma linha para qualquer situação, usada nas listas da conversa. */
export function resumirSituacao(b: Boleto): { texto: string; tom: Tom; icone: NomeDoIcone } {
  if (b.andamento) return { texto: 'Verificando', tom: 'neutro', icone: 'relogio' };
  if (b.decisao) {
    const decisao = lerDecisao(b.decisao);
    const erp = lerErp(b.decisao);
    return { texto: `${decisao.texto}. ${erp.texto}`, tom: erp.tom, icone: decisao.icone };
  }
  return { texto: b.resultado, ...APARENCIA[b.resultado] };
}

export function separar(boletos: Boleto[]) {
  const verificando = boletos.filter((b) => b.andamento);
  const paraDecidir = boletos.filter((b) => !b.andamento && !b.decisao);
  return {
    verificando,
    paraDecidir,
    decididos: boletos.filter((b) => b.decisao),
    comProblema: paraDecidir.filter((b) => b.resultado !== 'Pode pagar'),
    certos: paraDecidir.filter((b) => b.resultado === 'Pode pagar'),
    prontos: boletos.length - verificando.length,
  };
}

export const somarValores = (boletos: { valorCentavos: number }[]) => boletos.reduce((t, b) => t + b.valorCentavos, 0);
