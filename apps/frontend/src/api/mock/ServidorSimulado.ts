import { config, hoje } from '../../config';
import { dataNumerica, somarDias } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import { lerLinhaDigitavel, soDigitos } from '../../lib/linhaDigitavel';
import { iniciaisDe, normalizar } from '../../lib/texto';
import { ErroDaApi } from '../ConfereApi';
import type {
  Boleto, BoletoDoRegistro, Comprovante, CustoPorBoleto, Decisao, FaseVerificacao, FiltroDecisoes, FiltroGastos,
  Funcionario, Indicadores, LimiteAutorizado, LimiteDeGasto, LoteDoDia, NovoBoleto, NovoFuncionario, Organizacao,
  PaginaDeRegistros, Periodo, PeriodoIndicadores, Pessoa, Registro, RegistroCompra, RegistroDecisao, RegistroGasto,
  ResumoDeGastos, Resultado, TipoDeProblema, Usuario, Verificacao,
} from '../types';
import { gerarPassado, remontarBoleto, type CompraAntiga, type MesAntigo } from './passado';
import {
  DOMINIO_DE_EMAIL, EMPRESA, LIMITE_INICIAL, PRECO_DA_PESQUISA, criarBoletoIncluido, criarBoletosDeHoje, criarPessoas,
  type BoletoBase, type PessoaDaSemente,
} from './semente';

const FASES: FaseVerificacao[] = ['CADASTRO', 'VALOR', 'AVALIANDO', 'PESQUISANDO', 'LENDO_PESQUISA'];
const FASE_DA_COMPRA = FASES.indexOf('PESQUISANDO');
/** Ordem em que os boletos do dia são verificados. */
const ORDEM_DA_FILA = [
  'Ferragens União', 'Embalagens Sul', 'Internet Fibra Max', 'Madeireira Paraná', 'Contabilidade Prado', 'Aço Forte Perfis',
  'Tintas Cor Viva', 'Anuário Moveleiro', 'Papelaria Central', 'Locadora Pátio Leste', 'Espumas Confort', 'Transportadora Vale Verde',
];
const BOLETOS_AO_MESMO_TEMPO = 3;
const POR_PAGINA = 15;
const MINIMO_DO_MOTIVO = 5;
const CUSTO_DA_HORA = 4000;
const MINUTOS_POR_BOLETO = { semVerificar: 1, pesquisandoTodos: 5, comConfere: 1.5 };

interface BoletoVivo {
  base: BoletoBase;
  /** -1 na fila, 0 a 4 na fase, null quando pronto. */
  fase: number | null;
  parado: 'PAUSA' | 'LIMITE' | null;
  comprovanteId: string | null;
  decisao: Decisao | null;
  registroId: string | null;
  tentouErp: boolean;
}

export interface OpcoesDoServidor {
  /** Começa com todos os boletos do dia já verificados. */
  jaVerificado?: boolean;
  falhaErp?: boolean;
  /** Avança sozinho com o relógio. Nos testes, fica desligado. */
  automatico?: boolean;
}

const rotulos: Record<Verificacao['tipo'], string> = {
  recebedor: 'Quem recebe', banco: 'Banco', reputacao: 'Reputação da empresa', valor: 'Valor',
  cobranca: 'Cobrança esperada', repetido: 'Boleto repetido',
};
const temProblema = (v: Verificacao) => v.situacao === 'problema' || v.situacao === 'atencao';
const minuscula = (t: string) => t[0].toLowerCase() + t.slice(1);
const somar = <T,>(lista: T[], valor: (x: T) => number) => lista.reduce((t, x) => t + valor(x), 0);

/** Faz o papel do backend no navegador. Some ao recarregar a página. */
export class ServidorSimulado {
  usuarioId: string | null = null;
  readonly pessoas: PessoaDaSemente[] = criarPessoas();

  private readonly vivos = new Map<string, BoletoVivo>();
  private ordem: string[] = [];
  private fila: string[] = [];
  private verificadoAs: string | null = null;
  private registros: Registro[] = [];
  private readonly antigos = new Map<string, Boleto>();
  private readonly comprovantes = new Map<string, Comprovante>();
  private readonly meses: MesAntigo[];
  private limite: LimiteAutorizado;
  private mudancas: Organizacao['mudancas'] = [
    { quando: '01/12/2026', texto: 'Rafael Lima criou o acesso de Júlia Nunes' },
    { quando: '01/12/2026', texto: 'Rafael Lima criou o acesso de Marina Costa' },
  ];
  private ultimoId = 0;
  private readonly inicio = Date.now();
  private relogios: Record<'verificacao' | 'erp', ReturnType<typeof setInterval> | null> = { verificacao: null, erp: null };

  constructor(private readonly opcoes: OpcoesDoServidor = {}) {
    const boletos = criarBoletosDeHoje();
    const { eventos, meses } = gerarPassado(boletos);
    this.meses = meses;
    this.limite = { ...LIMITE_INICIAL, por: this.pessoa('raf'), em: '2026-12-01', pausado: false };
    this.carregarPassado(boletos, eventos);
    for (const base of boletos) {
      this.vivos.set(base.id, { base, fase: -1, parado: null, comprovanteId: null, decisao: null, registroId: null, tentouErp: false });
    }
    this.ordem = boletos.map((b) => b.id);
    this.fila = ORDEM_DA_FILA.map((nome) => boletos.find((b) => b.fornecedor === nome)!.id);
    if (opcoes.jaVerificado) while (this.fila.length) this.avancarVerificacao();
  }

  // ---------- Pessoas ----------

  pessoa(id: string): Pessoa {
    const p = this.pessoas.find((x) => x.id === id);
    if (!p) throw new ErroDaApi('Pessoa não encontrada.');
    return { id: p.id, nome: p.nome };
  }

  usuario(): Usuario {
    const p = this.pessoas.find((x) => x.id === this.usuarioId && !x.removida);
    if (!p) throw new ErroDaApi('Entre na sua conta de novo.');
    return { id: p.id, nome: p.nome, iniciais: p.iniciais, email: p.email, administrador: p.administrador, empresa: p.empresa };
  }

  /** Alguém entrou pelo Cognito, ou saiu. Os dados simulados passam a ser vistos por essa pessoa. */
  receber(usuario: Usuario | null) {
    this.usuarioId = usuario?.id ?? null;
    if (!usuario) return;
    const dados = { ...usuario, convitePendente: false, removida: false, ultimoAcesso: null };
    const conhecida = this.pessoas.find((p) => p.id === usuario.id);
    if (conhecida) Object.assign(conhecida, dados);
    else this.pessoas.push(dados);
  }

  private eu = (): Pessoa => {
    const { id, nome } = this.usuario();
    return { id, nome };
  };

  private exigirAdministrador() {
    if (!this.usuario().administrador) throw new ErroDaApi('Só um administrador pode fazer isso.');
  }

  hora(): string {
    const minutos = 481 + Math.floor((Date.now() - this.inicio) / 60_000);
    return `${String(Math.floor(minutos / 60) % 24).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
  }

  private novoId = () => `r${++this.ultimoId}`;

  // ---------- Boletos ----------

  private paraTela(id: string): Boleto {
    const antigo = this.antigos.get(id);
    const vivo = this.vivos.get(id);
    if (!vivo) {
      if (antigo) return antigo;
      throw new ErroDaApi('Não encontramos este boleto.');
    }
    const { compra: _compra, ...base } = vivo.base;
    return {
      ...base,
      comprovanteId: vivo.comprovanteId,
      andamento: vivo.fase === null ? null : { fase: vivo.fase < 0 ? 'NA_FILA' : FASES[vivo.fase], parado: vivo.parado, precoDaPesquisaCentavos: PRECO_DA_PESQUISA },
      decisao: vivo.decisao && { ...vivo.decisao, erp: { ...vivo.decisao.erp } },
      encerrado: false,
    };
  }

  lote(): LoteDoDia {
    this.usuario();
    this.ligar('verificacao');
    return { boletos: this.ordem.map((id) => this.paraTela(id)), verificadoAs: this.verificadoAs };
  }

  boleto(id: string): Boleto {
    this.usuario();
    return this.paraTela(soDigitos(id));
  }

  incluir(novo: NovoBoleto) {
    const por = this.eu();
    const leitura = lerLinhaDigitavel(novo.linhaDigitavel);
    if (leitura.situacao !== 'ok') throw new ErroDaApi(leitura.mensagem);
    const id = soDigitos(novo.linhaDigitavel);
    const fornecedor = novo.beneficiarioNome.trim();
    if (!fornecedor) throw new ErroDaApi('Escreva o nome de quem recebe.');
    if (soDigitos(novo.beneficiarioCnpj).length !== 14) throw new ErroDaApi('O CNPJ precisa ter 14 números.');
    if (this.vivos.has(id) || this.antigos.has(id)) throw new ErroDaApi('Este boleto já está no Confere.');
    const cnpj = soDigitos(novo.beneficiarioCnpj).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    const base = criarBoletoIncluido({
      id, fornecedor, cnpj, banco: leitura.banco, valorCentavos: leitura.valorCentavos, vencimento: leitura.vencimento, por,
    });
    this.vivos.set(id, { base, fase: -1, parado: null, comprovanteId: null, decisao: null, registroId: null, tentouErp: false });
    this.ordem = [id, ...this.ordem];
    this.fila = [id, ...this.fila];
    this.verificadoAs = null;
    this.ligar('verificacao');
  }

  private motivoParaNaoComprar(): 'PAUSA' | 'LIMITE' | null {
    const { pausado, porPesquisaCentavos, porMesCentavos, validoAte } = this.limite;
    if (pausado) return 'PAUSA';
    const passaDoMes = this.comprasDoMes().length * PRECO_DA_PESQUISA + PRECO_DA_PESQUISA > porMesCentavos;
    return PRECO_DA_PESQUISA > porPesquisaCentavos || passaDoMes || validoAte < hoje() ? 'LIMITE' : null;
  }

  /** Um passo da verificação: até três boletos andam juntos. */
  avancarVerificacao() {
    for (const id of this.fila) {
      const v = this.vivos.get(id)!;
      if (v.fase === null || v.fase < 0) continue;
      const proxima = v.fase + 1;
      if (v.base.compra && proxima === FASE_DA_COMPRA) {
        v.parado = this.motivoParaNaoComprar();
        if (v.parado) continue;
      }
      if (v.base.compra && proxima === FASE_DA_COMPRA + 1) this.registrarCompra(v);
      const ultima = v.base.compra ? FASES.length - 1 : FASE_DA_COMPRA - 1;
      v.fase = proxima > ultima ? null : proxima;
    }
    this.fila = this.fila.filter((id) => this.vivos.get(id)!.fase !== null);
    let livres = BOLETOS_AO_MESMO_TEMPO - this.fila.filter((id) => this.vivos.get(id)!.fase! >= 0 && !this.vivos.get(id)!.parado).length;
    for (const id of this.fila) {
      const v = this.vivos.get(id)!;
      if (livres > 0 && v.fase === -1) {
        v.fase = 0;
        livres--;
      }
    }
    if (!this.fila.length) {
      this.verificadoAs = this.hora();
      this.desligar('verificacao');
    }
  }

  private registrarCompra(v: BoletoVivo) {
    const compra = v.base.compra!;
    const id = this.novoId();
    const hora = this.hora();
    v.comprovanteId = id;
    this.comprovantes.set(id, {
      id, fornecedor: v.base.fornecedor, valorBoletoCentavos: v.base.valorCentavos, porque: compra.porque, descoberta: compra.descoberta,
      custoCentavos: PRECO_DA_PESQUISA, dia: hoje(), hora, dono: this.pessoa(compra.donoId), autorizadoPor: this.limite.por,
      codigoPagamento: compra.codigo, simulado: true, observacao: compra.observacao ?? null, boletoId: v.base.id,
    });
    this.registros.unshift({
      tipo: 'compra', id, dia: hoje(), hora, pessoa: this.pessoa(compra.donoId), comprovanteId: id,
      fornecedor: v.base.fornecedor, porque: compra.porque, descoberta: compra.descoberta, custoCentavos: PRECO_DA_PESQUISA,
    });
  }

  // ---------- Decisões ----------

  decidir(ids: string[], acao: 'RELEASE' | 'HOLD', motivo: string | null, emLote = false) {
    const por = this.eu();
    if (!ids.length) throw new ErroDaApi('Escolha pelo menos um boleto.');
    const escolhidos = ids.map((id) => {
      const v = this.vivos.get(id);
      if (!v) throw new ErroDaApi('Não encontramos este boleto.');
      if (v.fase !== null) throw new ErroDaApi('Este boleto ainda está sendo verificado.');
      if (v.decisao) throw new ErroDaApi('Este boleto já foi decidido.');
      return v;
    });
    const foraDoPadrao = escolhidos.some((v) => v.base.resultado !== 'Pode pagar');
    if (emLote && foraDoPadrao) throw new ErroDaApi('Só dá para liberar em lote os boletos que podem ser pagos.');
    const texto = motivo?.trim() || null;
    if ((acao === 'HOLD' || foraDoPadrao) && (texto?.length ?? 0) < MINIMO_DO_MOTIVO)
      throw new ErroDaApi('Escreva o motivo da decisão.');

    const registroId = this.novoId();
    const hora = this.hora();
    for (const v of escolhidos) {
      v.decisao = {
        estado: acao === 'RELEASE' ? 'RELEASED' : 'HELD', por, dia: hoje(), hora, motivo: texto, erp: { estado: 'ENVIANDO', hora: null },
      };
      v.registroId = registroId;
      v.tentouErp = false;
    }
    this.registros.unshift({
      tipo: 'decisao', id: registroId, dia: hoje(), hora, pessoa: por, acao, motivo: texto, antes: null,
      resultado: piorResultado(escolhidos.map((v) => v.base.resultado)), boletos: escolhidos.map((v) => resumirBoleto(v.base)),
      problemas: escolhidos.length === 1 ? listarProblemas(escolhidos[0].base) : [],
      erp: { estado: 'ENVIANDO', hora: null, falhas: 0 },
    });
    this.ligar('erp');
  }

  desfazer(id: string) {
    const por = this.eu();
    const v = this.vivos.get(id);
    if (!v?.decisao || v.decisao.erp.estado !== 'RECEBIDO') throw new ErroDaApi('Esta decisão não pode ser mudada agora.');
    const antes = `${v.decisao.estado === 'RELEASED' ? 'liberado' : 'bloqueado'} por ${v.decisao.por.nome}`;
    v.decisao = null;
    v.registroId = null;
    const hora = this.hora();
    this.registros.unshift({
      tipo: 'decisao', id: this.novoId(), dia: hoje(), hora, pessoa: por, acao: 'UNDO', motivo: null, antes,
      resultado: v.base.resultado, boletos: [resumirBoleto(v.base)], problemas: listarProblemas(v.base),
      erp: { estado: 'RECEBIDO', hora, falhas: 0 },
    });
  }

  reenviar(ids: string[]) {
    this.usuario();
    for (const id of ids) {
      const decisao = this.vivos.get(id)?.decisao;
      if (decisao?.erp.estado === 'FALHOU') decisao.erp = { estado: 'ENVIANDO', hora: null };
    }
    this.atualizarErpDosRegistros();
    this.ligar('erp');
  }

  /** O ERP responde a tudo que está sendo enviado. */
  avancarErp() {
    for (const v of this.vivos.values()) {
      if (v.decisao?.erp.estado !== 'ENVIANDO') continue;
      const falha = this.opcoes.falhaErp && v.base.fornecedor === 'Transportadora Vale Verde' && !v.tentouErp;
      v.tentouErp = true;
      v.decisao.erp = falha ? { estado: 'FALHOU', hora: null } : { estado: 'RECEBIDO', hora: this.hora() };
    }
    this.atualizarErpDosRegistros();
    this.desligar('erp');
  }

  private atualizarErpDosRegistros() {
    for (const r of this.registros) {
      if (r.tipo !== 'decisao' || r.acao === 'UNDO') continue;
      const meus = [...this.vivos.values()].filter((v) => v.registroId === r.id && v.decisao);
      if (!meus.length) continue;
      const falhas = meus.filter((v) => v.decisao!.erp.estado === 'FALHOU').length;
      const enviando = meus.some((v) => v.decisao!.erp.estado === 'ENVIANDO');
      const horas = meus.map((v) => v.decisao!.erp.hora).filter((h): h is string => !!h).sort();
      r.erp = { estado: falhas ? 'FALHOU' : enviando ? 'ENVIANDO' : 'RECEBIDO', hora: horas.at(-1) ?? null, falhas };
    }
  }

  // ---------- Histórico e gastos ----------

  private carregarPassado(boletosDeHoje: BoletoBase[], eventos: ReturnType<typeof gerarPassado>['eventos']) {
    const rafael = this.pessoa('raf');
    const compras = eventos.filter((e): e is CompraAntiga => e.tipo === 'compra');
    const boletoDaCompra = new Map<string, string>();

    for (const e of eventos) {
      if (e.tipo === 'compra') continue;
      const boletos = e.itens.map((item, i): BoletoDoRegistro => {
        const compra = compras.find((c) => c.dia === e.dia && c.fornecedor === item.fornecedor && c.valorBoletoCentavos === item.valorCentavos);
        const { compra: _compra, ...base } = remontarBoleto(e, i, compra, boletosDeHoje);
        if (compra) boletoDaCompra.set(compra.id, base.id);
        this.antigos.set(base.id, {
          ...base, comprovanteId: compra?.id ?? null, andamento: null, encerrado: true,
          decisao: {
            estado: e.acao === 'RELEASE' ? 'RELEASED' : 'HELD', por: this.pessoa(e.porId), dia: e.dia, hora: e.hora, motivo: e.motivo,
            erp: { estado: 'RECEBIDO', hora: e.hora },
          },
        });
        return resumirBoleto(base);
      });
      this.registros.push({
        tipo: 'decisao', id: e.id, dia: e.dia, hora: e.hora, pessoa: this.pessoa(e.porId), acao: e.acao, motivo: e.motivo, antes: null,
        resultado: e.resultado, boletos, problemas: e.problemas, erp: { estado: 'RECEBIDO', hora: e.hora, falhas: 0 },
      });
    }

    for (const c of compras) {
      const dono = this.pessoa(c.donoId);
      this.comprovantes.set(c.id, {
        id: c.id, fornecedor: c.fornecedor, valorBoletoCentavos: c.valorBoletoCentavos, porque: c.porque, descoberta: c.descoberta,
        custoCentavos: PRECO_DA_PESQUISA, dia: c.dia, hora: c.hora, dono, autorizadoPor: rafael, codigoPagamento: c.codigo,
        simulado: true, observacao: null, boletoId: boletoDaCompra.get(c.id) ?? null,
      });
      this.registros.push({
        tipo: 'compra', id: c.id, dia: c.dia, hora: c.hora, pessoa: dono, comprovanteId: c.id, fornecedor: c.fornecedor,
        porque: c.porque, descoberta: c.descoberta, custoCentavos: PRECO_DA_PESQUISA,
      });
    }

    this.registros.push(
      { tipo: 'limite', id: 'l1', dia: '2026-07-01', hora: '08:00', pessoa: rafael, acao: 'autorizou o primeiro limite de gastos', detalhe: descreverLimite(500, 4000), resumo: 'Rafael Lima autorizou o limite' },
      { tipo: 'limite', id: 'l2', dia: '2026-12-01', hora: '08:10', pessoa: rafael, acao: 'autorizou um novo limite de gastos', detalhe: descreverLimite(600, 6000), resumo: 'Rafael Lima autorizou o limite, válido até 31/01/2027' },
      { tipo: 'recusa', id: 'l3', dia: '2026-10-15', hora: '14:22', pessoa: this.pessoa('mar'), pedido: 'Consulte a Elevadores Prisma por R$ 20', explicacao: 'O limite era R$ 5,00 por pesquisa.' },
    );
    this.registros.sort((a, b) => (b.dia + b.hora).localeCompare(a.dia + a.hora));
  }

  registrarRecusa(pedido: string, explicacao: string) {
    this.registros.unshift({ tipo: 'recusa', id: this.novoId(), dia: hoje(), hora: this.hora(), pessoa: this.eu(), pedido, explicacao });
  }

  private vejoOsGastosDe(pessoaId: string) {
    const eu = this.usuario();
    return eu.administrador || eu.id === pessoaId;
  }

  private comprasDoMes(): RegistroCompra[] {
    const mes = hoje().slice(0, 7);
    return this.registros.filter((r): r is RegistroCompra => r.tipo === 'compra' && r.dia.startsWith(mes));
  }

  decisoes(f: FiltroDecisoes): PaginaDeRegistros<RegistroDecisao> {
    this.usuario();
    const todas = this.registros.filter((r): r is RegistroDecisao => r.tipo === 'decisao');
    const escolhidas = todas.filter((r) => {
      if (f.resultado && r.resultado !== f.resultado) return false;
      if (f.acao === 'RELEASE_COM_AVISO') return r.acao === 'RELEASE' && r.resultado !== 'Pode pagar';
      return !f.acao || r.acao === f.acao;
    });
    return paginar(escolhidas, f, todas);
  }

  gastos(f: FiltroGastos): PaginaDeRegistros<RegistroGasto> {
    const eu = this.usuario();
    const todos = this.registros.filter(
      (r): r is RegistroGasto => r.tipo !== 'decisao' && this.vejoOsGastosDe(r.pessoa.id) && (r.tipo !== 'limite' || eu.administrador),
    );
    const escolhidos = todos.filter((r) => !f.tipo || (f.tipo === 'compra') === (r.tipo === 'compra'));
    return paginar(escolhidos, f, todos);
  }

  resumoDeGastos(): ResumoDeGastos {
    const eu = this.usuario();
    const compras = this.comprasDoMes().filter((c) => this.vejoOsGastosDe(c.pessoa.id));
    const porPessoa = this.pessoas
      .map((p) => ({ p, pesquisas: compras.filter((c) => c.pessoa.id === p.id).length }))
      .filter(({ p, pesquisas }) => pesquisas || !p.removida)
      .sort((a, b) => b.pesquisas - a.pesquisas)
      .map(({ p, pesquisas }) => ({ pessoa: { id: p.id, nome: p.nome }, pesquisas, gastoCentavos: pesquisas * PRECO_DA_PESQUISA }));
    return {
      limite: { ...this.limite }, pesquisas: compras.length, gastoCentavos: compras.length * PRECO_DA_PESQUISA,
      porPessoa: eu.administrador ? porPessoa : [],
    };
  }

  comprovante(id: string): Comprovante {
    const c = this.comprovantes.get(id);
    if (!c || !this.podeVerComprovante(c)) throw new ErroDaApi('Não encontramos este comprovante.');
    return c;
  }

  /** O comprovante também abre pela tela do boleto, que toda a equipe vê. */
  private podeVerComprovante(c: Comprovante) {
    return this.vejoOsGastosDe(c.dono.id) || c.boletoId !== null;
  }

  mudarLimite(novo: LimiteDeGasto) {
    this.exigirAdministrador();
    const por = this.eu();
    if (novo.porPesquisaCentavos <= 0 || novo.porMesCentavos < novo.porPesquisaCentavos) throw new ErroDaApi('O limite do mês precisa cobrir pelo menos uma pesquisa.');
    if (!novo.validoAte || novo.validoAte < hoje()) throw new ErroDaApi('Escolha uma data de validade a partir de hoje.');
    this.limite = { ...this.limite, ...novo, por, em: hoje() };
    this.registros.unshift({
      tipo: 'limite', id: this.novoId(), dia: hoje(), hora: this.hora(), pessoa: por, acao: 'autorizou um novo limite de gastos',
      detalhe: descreverLimite(novo.porPesquisaCentavos, novo.porMesCentavos),
      resumo: `${por.nome} autorizou o limite, válido até ${dataNumerica(novo.validoAte)}`,
    });
  }

  pausar(pausado: boolean) {
    this.exigirAdministrador();
    const por = this.eu();
    this.limite = { ...this.limite, pausado };
    this.registros.unshift({
      tipo: 'limite', id: this.novoId(), dia: hoje(), hora: this.hora(), pessoa: por,
      acao: pausado ? 'pausou as compras do Confere' : 'permitiu as compras de novo',
      detalhe: pausado ? 'Boletos com dúvida ficam em Confirmar antes' : 'O Confere pode pesquisar dentro do limite',
      resumo: pausado ? 'Nenhuma pesquisa é comprada durante a pausa' : 'O limite continua o mesmo',
    });
  }

  // ---------- Indicadores ----------

  indicadores(periodo: PeriodoIndicadores): Indicadores {
    const eu = this.usuario();
    const prontos = this.ordem.map((id) => this.vivos.get(id)!).filter((v) => v.fase === null);
    const problemaDe = (v: BoletoVivo) => ({ tipo: tipoDoProblema(v.base), valorCentavos: valorEmRisco(v.base) });
    const suspeitos = prontos.filter((v) => v.base.resultado !== 'Pode pagar');
    const bloqueados = suspeitos.filter((v) => v.decisao?.estado === 'HELD').map(problemaDe);
    const esperando = suspeitos.filter((v) => !v.decisao).map(problemaDe);
    const decididosHoje = prontos.filter((v) => v.decisao).length;
    const comprasDeHoje = this.registros.filter((r) => r.tipo === 'compra' && r.dia === hoje()).length;

    const ultimo = this.meses.at(-1)!;
    const dezembro: MesAntigo = {
      mes: ultimo.mes, boletos: ultimo.boletos + prontos.length, certos: ultimo.certos + prontos.length - suspeitos.length,
      gastoCentavos: ultimo.gastoCentavos + comprasDeHoje * PRECO_DA_PESQUISA, problemas: [...ultimo.problemas, ...bloqueados],
    };
    const meses = [...this.meses.slice(0, -1), dezembro];
    const soDoMes = periodo === 'mes';
    const doPeriodo = soDoMes ? [dezembro] : meses;
    const problemas = doPeriodo.flatMap((m) => m.problemas);
    const protegido = somar(problemas, (p) => p.valorCentavos);
    const emEspera = somar(esperando, (p) => p.valorCentavos);
    const gasto = somar(doPeriodo, (m) => m.gastoCentavos);
    const boletos = somar(doPeriodo, (m) => m.boletos);
    const decididosAntes = soDoMes ? ultimo.boletos : somar(this.meses, (m) => m.boletos);
    const atrasados = soDoMes ? 0 : 3;

    const custo = (jeito: keyof typeof MINUTOS_POR_BOLETO, perdas: number, pesquisas: number): CustoPorBoleto => ({
      perdasCentavos: perdas, pesquisasCentavos: pesquisas, trabalhoCentavos: (MINUTOS_POR_BOLETO[jeito] / 60) * CUSTO_DA_HORA,
    });
    const tipos: TipoDeProblema[] = ['golpe', 'ja-pago', 'nao-pedido', 'valor-a-mais'];
    return {
      protegidoCentavos: protegido,
      gastoCentavos: gasto,
      esperando: { boletos: esperando.length, valorCentavos: emEspera },
      porMes: meses.map((m) => ({
        mes: m.mes, protegidoCentavos: somar(m.problemas, (p) => p.valorCentavos),
        esperandoCentavos: m === dezembro ? emEspera : 0, noPeriodo: !soDoMes || m === dezembro,
      })),
      golpesBarrados: problemas.filter((p) => p.tipo === 'golpe').length,
      certosSemAnalise: { quantidade: somar(doPeriodo, (m) => m.certos), total: boletos },
      noPrazo: { quantidade: decididosAntes - atrasados + decididosHoje, total: decididosAntes + decididosHoje },
      problemas: tipos
        .map((tipo) => {
          const meus = problemas.filter((p) => p.tipo === tipo);
          return { tipo, boletos: meus.length, valorCentavos: somar(meus, (p) => p.valorCentavos) };
        })
        .filter((p) => p.boletos)
        .sort((a, b) => b.valorCentavos - a.valorCentavos),
      custos: eu.administrador
        ? {
            semVerificar: custo('semVerificar', (protegido + emEspera) / boletos, 0),
            pesquisandoTodos: custo('pesquisandoTodos', 0, PRECO_DA_PESQUISA),
            comConfere: custo('comConfere', 0, gasto / boletos),
          }
        : null,
    };
  }

  // ---------- Organização ----------

  organizacao(): Organizacao {
    this.exigirAdministrador();
    const funcionarios = this.pessoas.filter((p) => !p.removida).map(({ removida: _removida, ...p }): Funcionario => p);
    return { funcionarios, mudancas: [...this.mudancas] };
  }

  private anotarMudanca(texto: string) {
    this.mudancas.unshift({ quando: `Hoje às ${this.hora()}`, texto: `${this.eu().nome} ${texto}` });
  }

  criarFuncionario(novo: NovoFuncionario) {
    this.exigirAdministrador();
    const nome = novo.nome.trim().replace(/\s+/g, ' ');
    const email = novo.email.trim().toLowerCase();
    const nomes = nome.split(' ');
    if (nomes.length < 2) throw new ErroDaApi('Escreva o nome e o sobrenome.');
    if (!email.endsWith(DOMINIO_DE_EMAIL) || email.length <= DOMINIO_DE_EMAIL.length)
      throw new ErroDaApi(`Use um e-mail da empresa, com final ${DOMINIO_DE_EMAIL}.`);
    if (this.pessoas.some((p) => p.email === email && !p.removida)) throw new ErroDaApi('Já existe um funcionário com este e-mail.');
    this.pessoas.push({
      id: this.novoId(), nome, email, administrador: novo.administrador, convitePendente: true, removida: false, ultimoAcesso: null,
      iniciais: iniciaisDe(nome), empresa: EMPRESA,
    });
    this.anotarMudanca(`criou o acesso de ${nome}`);
  }

  private funcionario(id: string): PessoaDaSemente {
    const p = this.pessoas.find((x) => x.id === id && !x.removida);
    if (!p) throw new ErroDaApi('Não encontramos este funcionário.');
    return p;
  }

  mudarAcesso(id: string, administrador: boolean) {
    this.exigirAdministrador();
    const p = this.funcionario(id);
    if (p.administrador === administrador) return;
    if (!administrador && this.pessoas.filter((x) => x.administrador && !x.removida).length < 2)
      throw new ErroDaApi('A organização precisa de pelo menos um administrador.');
    p.administrador = administrador;
    this.anotarMudanca(administrador ? `tornou ${p.nome} administrador` : `tirou ${p.nome} da administração`);
  }

  removerFuncionario(id: string) {
    this.exigirAdministrador();
    if (id === this.usuarioId) throw new ErroDaApi('Você não pode remover o seu próprio acesso.');
    const p = this.funcionario(id);
    p.removida = true;
    p.administrador = false;
    this.anotarMudanca(`removeu o acesso de ${p.nome}`);
  }

  // ---------- Relógios ----------

  private ligar(qual: 'verificacao' | 'erp') {
    if (!this.opcoes.automatico || this.relogios[qual]) return;
    if (qual === 'verificacao' && !this.fila.length) return;
    this.relogios[qual] = setInterval(
      () => (qual === 'verificacao' ? this.avancarVerificacao() : this.avancarErp()),
      qual === 'verificacao' ? 900 : 1200,
    );
  }

  private desligar(qual: 'verificacao' | 'erp') {
    const relogio = this.relogios[qual];
    if (relogio) clearInterval(relogio);
    this.relogios[qual] = null;
  }
}

// ---------- Ajudas ----------

const resumirBoleto = ({ id, fornecedor, valorCentavos }: BoletoDoRegistro): BoletoDoRegistro => ({ id, fornecedor, valorCentavos });

const listarProblemas = (b: BoletoBase) => b.verificacoes.filter(temProblema).map((v) => `${rotulos[v.tipo]}: ${minuscula(v.resumo)}`);

const piorResultado = (lista: Resultado[]): Resultado =>
  lista.includes('Não pagar') ? 'Não pagar' : lista.includes('Confirmar antes') ? 'Confirmar antes' : 'Pode pagar';

const descreverLimite = (porPesquisa: number, porMes: number) => `Até ${formatarReais(porPesquisa)} por pesquisa e ${formatarReais(porMes)} por mês`;

function tipoDoProblema(b: BoletoBase): TipoDeProblema {
  if (b.resultado === 'Não pagar') return 'golpe';
  return b.verificacoes.some((v) => v.tipo === 'valor' && temProblema(v)) ? 'valor-a-mais' : 'nao-pedido';
}

/** Em valor cobrado a mais, só a diferença conta como protegida. */
const valorEmRisco = (b: BoletoBase) =>
  tipoDoProblema(b) === 'valor-a-mais' && b.mediaCentavos ? b.valorCentavos - b.mediaCentavos : b.valorCentavos;

function limitesDoPeriodo(periodo: Periodo, de: string, ate: string): [string, string] {
  const agora = hoje();
  const mes = agora.slice(0, 7);
  const mesPassado = somarDias(`${mes}-01`, -1).slice(0, 7);
  switch (periodo) {
    case 'tudo': return ['', ''];
    case 'hoje': return [agora, agora];
    case '7dias': return [somarDias(agora, -6), agora];
    case 'mes': return [`${mes}-01`, `${mes}-31`];
    case 'mes-passado': return [`${mesPassado}-01`, `${mesPassado}-31`];
    case 'ano': return [`${agora.slice(0, 4)}-01-01`, `${agora.slice(0, 4)}-12-31`];
    case 'datas': return [de, ate];
  }
}

function textoDeBusca(r: Registro): string {
  switch (r.tipo) {
    case 'decisao': return r.boletos.map((b) => b.fornecedor).join(' | ');
    case 'compra': return r.fornecedor;
    case 'recusa': return r.pedido;
    case 'limite': return r.acao;
  }
}

function paginar<R extends Registro>(
  registros: R[], f: { busca: string; periodo: Periodo; de: string; ate: string; pessoaId: string; pagina: number }, todos: R[],
): PaginaDeRegistros<R> {
  const [de, ate] = limitesDoPeriodo(f.periodo, f.de, f.ate);
  const busca = normalizar(f.busca.trim());
  const achados = registros.filter(
    (r) => (!de || r.dia >= de) && (!ate || r.dia <= ate) && (!f.pessoaId || r.pessoa.id === f.pessoaId) &&
      (!busca || normalizar(textoDeBusca(r)).includes(busca)),
  );
  const contar = (lista: R[]) => {
    const compras = lista.filter((r) => r.tipo === 'compra').length;
    return { registros: lista.length, compras, gastoCentavos: compras * PRECO_DA_PESQUISA };
  };
  const meses: PaginaDeRegistros<R>['meses'] = {};
  for (const mes of new Set(achados.map((r) => r.dia.slice(0, 7)))) meses[mes] = contar(achados.filter((r) => r.dia.startsWith(mes)));
  const paginas = Math.max(1, Math.ceil(achados.length / POR_PAGINA));
  const pagina = Math.min(Math.max(1, f.pagina), paginas);
  const { compras, gastoCentavos } = contar(achados);
  return {
    registros: achados.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA),
    total: achados.length, compras, gastoCentavos, meses, pagina, paginas, porPagina: POR_PAGINA,
    pessoas: [...new Map(todos.map((r) => [r.pessoa.id, r.pessoa])).values()].sort((a, b) => a.nome.localeCompare(b.nome)),
  };
}

export const criarServidorPadrao = () => new ServidorSimulado({ automatico: true, falhaErp: config.mockFalhaErp });
export { EMPRESA };
