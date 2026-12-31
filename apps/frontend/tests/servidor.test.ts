import { ServidorSimulado } from '../src/api/mock/ServidorSimulado';
import type { FiltroDecisoes, FiltroGastos } from '../src/api/types';

const criar = (usuarioId = 'raf', opcoes = {}) => {
  const s = new ServidorSimulado({ jaVerificado: true, ...opcoes });
  s.usuarioId = usuarioId;
  return s;
};
const base = { busca: '', periodo: 'tudo', de: '', ate: '', pessoaId: '', pagina: 1 } as const;
const semFiltro: FiltroDecisoes = { ...base, resultado: '', acao: '' };
const semFiltroGastos: FiltroGastos = { ...base, tipo: '' };
const achar = (s: ServidorSimulado, nome: string) => s.lote().boletos.find((b) => b.fornecedor === nome)!;

describe('verificação', () => {
  it('termina com 3 boletos com problema e 9 certos, como no design', () => {
    const { boletos } = criar().lote();
    expect(boletos).toHaveLength(12);
    expect(boletos.every((b) => !b.andamento)).toBe(true);
    expect(boletos.filter((b) => b.resultado === 'Pode pagar')).toHaveLength(9);
  });

  it('não compra pesquisa enquanto as compras estão pausadas, e continua depois', () => {
    const s = new ServidorSimulado();
    s.usuarioId = 'raf';
    s.pausar(true);
    for (let i = 0; i < 40; i++) s.avancarVerificacao();
    const parados = s.lote().boletos.filter((b) => b.andamento);
    expect(parados.map((b) => b.fornecedor).sort()).toEqual(['Anuário Moveleiro', 'Aço Forte Perfis', 'Embalagens Sul'].sort());
    expect(parados.every((b) => b.andamento?.parado === 'PAUSA')).toBe(true);
    s.pausar(false);
    for (let i = 0; i < 10; i++) s.avancarVerificacao();
    expect(s.lote().boletos.every((b) => !b.andamento)).toBe(true);
  });
});

describe('decisão', () => {
  it('exige motivo para liberar um boleto que não é "Pode pagar"', () => {
    const s = criar();
    const { id } = achar(s, 'Embalagens Sul');
    expect(() => s.decidir([id], 'RELEASE', null)).toThrow('motivo');
    expect(() => s.decidir([id], 'RELEASE', '  ok ')).toThrow('motivo');
    s.decidir([id], 'RELEASE', 'Confirmei com o fornecedor');
    expect(s.boleto(id).decisao).toMatchObject({ estado: 'RELEASED', motivo: 'Confirmei com o fornecedor' });
  });

  it('recusa o lote inteiro se tiver um boleto que não pode ser pago', () => {
    const s = criar();
    const ids = [achar(s, 'Ferragens União').id, achar(s, 'Madeireira Paraná').id];
    expect(() => s.decidir(ids, 'RELEASE', 'motivo qualquer', true)).toThrow('lote');
    expect(s.boleto(ids[0]).decisao).toBeNull();
  });

  it('guarda a decisão quando o ERP falha e completa no reenvio', () => {
    const s = criar('mar', { falhaErp: true });
    const { id } = achar(s, 'Transportadora Vale Verde');
    s.decidir([id], 'RELEASE', null);
    s.avancarErp();
    expect(s.boleto(id).decisao?.erp.estado).toBe('FALHOU');
    s.reenviar([id]);
    s.avancarErp();
    expect(s.boleto(id).decisao?.erp.estado).toBe('RECEBIDO');
  });

  it('volta para decidir e deixa os dois passos no histórico', () => {
    const s = criar();
    const { id } = achar(s, 'Ferragens União');
    s.decidir([id], 'RELEASE', null);
    s.avancarErp();
    s.desfazer(id);
    expect(s.boleto(id).decisao).toBeNull();
    expect(s.decisoes(semFiltro).registros.slice(0, 2).map((r) => r.acao)).toEqual(['UNDO', 'RELEASE']);
  });
});

describe('números do design', () => {
  it('bate com o quadro de Indicadores', () => {
    const s = criar();
    s.decidir(s.lote().boletos.filter((b) => b.resultado === 'Pode pagar').map((b) => b.id), 'RELEASE', null, true);
    s.decidir([achar(s, 'Embalagens Sul').id], 'HOLD', 'Parece golpe');
    const k = s.indicadores('seis-meses');
    expect(k.protegidoCentavos).toBe(2_104_740);
    expect(k.esperando).toEqual({ boletos: 2, valorCentavos: 268_440 });
    expect(k.certosSemAnalise).toEqual({ quantidade: 244, total: 256 });
    expect(k.noPrazo).toEqual({ quantidade: 251, total: 254 });
    expect(k.golpesBarrados).toBe(2);
  });

  it('bate com o quadro de Gastos', () => {
    const s = criar();
    expect(s.resumoDeGastos()).toMatchObject({ gastoCentavos: 2800, pesquisas: 7 });
    expect(s.resumoDeGastos().porPessoa.map((p) => p.pesquisas)).toEqual([5, 2, 0]);
    expect(s.gastos(semFiltroGastos)).toMatchObject({ compras: 34, gastoCentavos: 13_600 });
  });
});

describe('quem vê o quê', () => {
  it('mostra só os próprios gastos para quem não é administrador', () => {
    const s = criar('mar');
    const { registros, pessoas } = s.gastos(semFiltroGastos);
    expect(registros.every((r) => r.pessoa.id === 'mar')).toBe(true);
    expect(pessoas).toHaveLength(1);
    expect(s.resumoDeGastos().porPessoa).toEqual([]);
    expect(s.indicadores('mes').custos).toBeNull();
  });

  it('bloqueia limite, pausa e organização para quem não é administrador', () => {
    const s = criar('mar');
    expect(() => s.mudarLimite({ porPesquisaCentavos: 2000, porMesCentavos: 20_000, validoAte: '2027-01-31' })).toThrow('administrador');
    expect(() => s.pausar(true)).toThrow('administrador');
    expect(() => s.organizacao()).toThrow('administrador');
  });

  it('nunca deixa a organização sem administrador', () => {
    const s = criar();
    expect(() => s.mudarAcesso('raf', false)).toThrow('pelo menos um administrador');
  });
});

describe('filtros do histórico', () => {
  it('filtra por busca sem acento, resultado e ação', () => {
    const s = criar();
    const busca = s.decisoes({ ...semFiltro, busca: 'vidracaria' });
    expect(busca.total).toBeGreaterThan(0);
    expect(busca.registros.every((r) => r.boletos.some((b) => b.fornecedor === 'Vidraçaria Luz'))).toBe(true);
    const comAviso = s.decisoes({ ...semFiltro, acao: 'RELEASE_COM_AVISO' });
    expect(comAviso.total).toBe(3);
    expect(comAviso.registros.every((r) => r.resultado !== 'Pode pagar')).toBe(true);
  });

  it('abre qualquer boleto antigo a partir do registro', () => {
    const s = criar();
    for (const r of s.decisoes(semFiltro).registros) for (const b of r.boletos) expect(s.boleto(b.id).fornecedor).toBe(b.fornecedor);
  });
});
