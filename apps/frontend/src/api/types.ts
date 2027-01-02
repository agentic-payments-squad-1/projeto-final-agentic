/**
 * Tipos do que as TELAS precisam, não uma cópia do backend.
 * Onde o Buyer Core já tem um nome (resultado, estado da decisão, centavos), usamos o mesmo.
 */

export type Resultado = 'Pode pagar' | 'Confirmar antes' | 'Não pagar';
export type EstadoDecisao = 'PENDING' | 'RELEASED' | 'HELD';
export type EstadoErp = 'ENVIANDO' | 'RECEBIDO' | 'FALHOU';

export interface Pessoa {
  id: string;
  nome: string;
}

export interface Usuario extends Pessoa {
  iniciais: string;
  email: string;
  administrador: boolean;
  empresa: string;
}

// ---------- Boletos ----------

export type TipoVerificacao = 'recebedor' | 'banco' | 'reputacao' | 'valor' | 'cobranca' | 'repetido';
export type SituacaoVerificacao = 'ok' | 'atencao' | 'problema' | 'sem-dados';

export interface Verificacao {
  tipo: TipoVerificacao;
  situacao: SituacaoVerificacao;
  resumo: string;
  comparacao?: {
    noBoleto: { rotulo: string; valor: string };
    esperado: { rotulo: string; valor: string };
  };
  fatos?: { nome: string; valor: string; explicacao: string }[];
  nota?: string;
}

export type FaseVerificacao = 'NA_FILA' | 'CADASTRO' | 'VALOR' | 'AVALIANDO' | 'PESQUISANDO' | 'LENDO_PESQUISA';

export interface Decisao {
  estado: Exclude<EstadoDecisao, 'PENDING'>;
  por: Pessoa;
  dia: string;
  hora: string;
  motivo: string | null;
  erp: { estado: EstadoErp; hora: string | null };
}

export interface Boleto {
  /** Linha digitável só com números. É o identificador usado pelo Buyer Core. */
  id: string;
  fornecedor: string;
  cnpj: string;
  banco: string;
  valorCentavos: number;
  vencimento: string;
  numeroDocumento: string | null;
  resultado: Resultado;
  /** Uma linha, para listas. */
  resumo: string;
  /** Título do resultado na tela do boleto. */
  titulo: string;
  explicacao: string;
  verificacoes: Verificacao[];
  /** Últimos pagamentos ao mesmo fornecedor, do mais antigo ao mais novo. */
  pagamentosAnteriores: { mes: string; valorCentavos: number }[];
  mediaCentavos: number | null;
  incluidoPor: Pessoa | null;
  comprovanteId: string | null;
  /** Preenchido enquanto o Confere ainda verifica o boleto. */
  andamento: { fase: FaseVerificacao; parado: 'PAUSA' | 'LIMITE' | null; precoDaPesquisaCentavos: number } | null;
  decisao: Decisao | null;
  /** Boleto de um lote antigo: a decisão não muda mais. */
  encerrado: boolean;
}

export interface LoteDoDia {
  boletos: Boleto[];
  verificadoAs: string | null;
}

export interface NovoBoleto {
  linhaDigitavel: string;
  beneficiarioNome: string;
  beneficiarioCnpj: string;
}

// ---------- Histórico ----------

export interface BoletoDoRegistro {
  id: string;
  fornecedor: string;
  valorCentavos: number;
}

interface RegistroBase {
  id: string;
  dia: string;
  hora: string;
  pessoa: Pessoa;
}

export interface RegistroDecisao extends RegistroBase {
  tipo: 'decisao';
  acao: 'RELEASE' | 'HOLD' | 'UNDO';
  resultado: Resultado;
  boletos: BoletoDoRegistro[];
  problemas: string[];
  motivo: string | null;
  /** Em UNDO: como estava antes. */
  antes: string | null;
  erp: { estado: EstadoErp; hora: string | null; falhas: number };
}

export interface RegistroCompra extends RegistroBase {
  tipo: 'compra';
  comprovanteId: string;
  fornecedor: string;
  porque: string;
  descoberta: string;
  custoCentavos: number;
}

export interface RegistroRecusa extends RegistroBase {
  tipo: 'recusa';
  pedido: string;
  explicacao: string;
}

export interface RegistroLimite extends RegistroBase {
  tipo: 'limite';
  acao: string;
  detalhe: string;
  resumo: string;
}

export type RegistroGasto = RegistroCompra | RegistroRecusa | RegistroLimite;
export type Registro = RegistroDecisao | RegistroGasto;

export type Periodo = 'tudo' | 'hoje' | '7dias' | 'mes' | 'mes-passado' | 'ano' | 'datas';

interface FiltroBase {
  busca: string;
  periodo: Periodo;
  de: string;
  ate: string;
  pessoaId: string;
  pagina: number;
}

export interface FiltroDecisoes extends FiltroBase {
  resultado: Resultado | '';
  acao: 'RELEASE' | 'RELEASE_COM_AVISO' | 'HOLD' | 'UNDO' | '';
}

export interface FiltroGastos extends FiltroBase {
  tipo: 'compra' | 'outros' | '';
}

export interface PaginaDeRegistros<R extends Registro> {
  registros: R[];
  total: number;
  compras: number;
  gastoCentavos: number;
  /** Totais do mês inteiro, mesmo quando ele continua em outra página. */
  meses: Record<string, { registros: number; compras: number; gastoCentavos: number }>;
  pagina: number;
  paginas: number;
  porPagina: number;
  /** Pessoas que aparecem nos registros, para montar o filtro. */
  pessoas: Pessoa[];
}

// ---------- Gastos ----------

export interface LimiteDeGasto {
  porPesquisaCentavos: number;
  porMesCentavos: number;
  validoAte: string;
}

export interface LimiteAutorizado extends LimiteDeGasto {
  por: Pessoa;
  em: string;
  pausado: boolean;
}

export interface ResumoDeGastos {
  limite: LimiteAutorizado;
  /** Do mês: de todos para administradores; só os próprios para as demais pessoas. */
  gastoCentavos: number;
  pesquisas: number;
  porPessoa: { pessoa: Pessoa; pesquisas: number; gastoCentavos: number }[];
}

export interface Comprovante {
  id: string;
  fornecedor: string;
  valorBoletoCentavos: number;
  porque: string;
  descoberta: string;
  custoCentavos: number;
  dia: string;
  hora: string;
  dono: Pessoa;
  autorizadoPor: Pessoa;
  codigoPagamento: string;
  simulado: boolean;
  observacao: string | null;
  boletoId: string | null;
}

// ---------- Indicadores ----------

export type PeriodoIndicadores = 'mes' | 'seis-meses';
export type TipoDeProblema = 'golpe' | 'ja-pago' | 'nao-pedido' | 'valor-a-mais';

export interface CustoPorBoleto {
  perdasCentavos: number;
  pesquisasCentavos: number;
  trabalhoCentavos: number;
}

export interface Indicadores {
  protegidoCentavos: number;
  gastoCentavos: number;
  esperando: { boletos: number; valorCentavos: number };
  porMes: { mes: string; protegidoCentavos: number; esperandoCentavos: number; noPeriodo: boolean }[];
  golpesBarrados: number;
  certosSemAnalise: { quantidade: number; total: number };
  noPrazo: { quantidade: number; total: number };
  problemas: { tipo: TipoDeProblema; boletos: number; valorCentavos: number }[];
  /** Só para administradores. */
  custos: { semVerificar: CustoPorBoleto; pesquisandoTodos: CustoPorBoleto; comConfere: CustoPorBoleto } | null;
}

// ---------- Conversa ----------

export type CartaoDaResposta =
  | { tipo: 'boleto'; boletoId: string }
  | { tipo: 'lista'; boletoIds: string[] }
  | { tipo: 'lote'; boletoIds: string[] }
  | { tipo: 'agenda' };

export type AtalhoDaResposta = 'boletos' | 'indicadores' | 'gastos' | 'historico';

export interface RespostaDoConfere {
  texto: string;
  cartao?: CartaoDaResposta;
  atalho?: AtalhoDaResposta;
}

// ---------- Organização ----------

export interface Funcionario extends Usuario {
  convitePendente: boolean;
  ultimoAcesso: string | null;
}

export interface NovoFuncionario {
  nome: string;
  email: string;
  administrador: boolean;
}

export interface Organizacao {
  funcionarios: Funcionario[];
  mudancas: { quando: string; texto: string }[];
}
