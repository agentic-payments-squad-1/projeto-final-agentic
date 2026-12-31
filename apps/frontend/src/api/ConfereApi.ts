import type {
  Boleto, Comprovante, FiltroDecisoes, FiltroGastos, Indicadores, LimiteDeGasto, LoteDoDia,
  NovoBoleto, NovoFuncionario, Organizacao, PaginaDeRegistros, PeriodoIndicadores,
  RegistroDecisao, RegistroGasto, RespostaDoConfere, ResumoDeGastos,
} from './types';

/**
 * Tudo que as telas pedem ao backend. Hoje quem responde é o mock (`api/mock`).
 * Para integrar, crie outra implementação desta interface e troque em `api/index.ts`;
 * as telas não mudam. Veja no README quais rotas já existem no Buyer Core.
 */
export interface ConfereApi {
  listarBoletos(): Promise<LoteDoDia>;
  buscarBoleto(id: string): Promise<Boleto>;
  incluirBoleto(novo: NovoBoleto): Promise<void>;
  /** `motivo` é obrigatório quando o resultado não é "Pode pagar". */
  liberar(id: string, motivo?: string): Promise<void>;
  /** Só aceita boletos "Pode pagar". */
  liberarEmLote(ids: string[]): Promise<void>;
  bloquear(id: string, motivo: string): Promise<void>;
  desfazerDecisao(id: string): Promise<void>;
  reenviarAoErp(ids: string[]): Promise<void>;

  listarDecisoes(filtro: FiltroDecisoes): Promise<PaginaDeRegistros<RegistroDecisao>>;
  listarGastos(filtro: FiltroGastos): Promise<PaginaDeRegistros<RegistroGasto>>;
  resumirGastos(): Promise<ResumoDeGastos>;
  mudarLimite(limite: LimiteDeGasto): Promise<void>;
  pausarCompras(pausar: boolean): Promise<void>;
  buscarComprovante(id: string): Promise<Comprovante>;

  buscarIndicadores(periodo: PeriodoIndicadores): Promise<Indicadores>;
  perguntar(texto: string, boletoAbertoId: string | null): Promise<RespostaDoConfere>;

  buscarOrganizacao(): Promise<Organizacao>;
  criarFuncionario(novo: NovoFuncionario): Promise<void>;
  mudarAcesso(id: string, administrador: boolean): Promise<void>;
  removerFuncionario(id: string): Promise<void>;
}

/** Erro com mensagem pronta para mostrar à pessoa. */
export class ErroDaApi extends Error {}
