import type { ConfereApi } from '../ConfereApi';
import type { ServidorSimulado } from './ServidorSimulado';
import { responder } from './conversa';

/** Liga o servidor simulado à interface das telas, com uma pequena espera como na rede. */
export function criarApiSimulada(servidor: ServidorSimulado, esperaMs = 120): ConfereApi {
  const pedir = async <T>(acao: () => T, espera = esperaMs): Promise<T> => {
    if (espera) await new Promise((ok) => setTimeout(ok, espera));
    return structuredClone(acao());
  };
  return {
    listarBoletos: () => pedir(() => servidor.lote()),
    buscarBoleto: (id) => pedir(() => servidor.boleto(id)),
    incluirBoleto: (novo) => pedir(() => servidor.incluir(novo)),
    liberar: (id, motivo) => pedir(() => servidor.decidir([id], 'RELEASE', motivo ?? null)),
    liberarEmLote: (ids) => pedir(() => servidor.decidir(ids, 'RELEASE', null, true)),
    bloquear: (id, motivo) => pedir(() => servidor.decidir([id], 'HOLD', motivo)),
    desfazerDecisao: (id) => pedir(() => servidor.desfazer(id)),
    reenviarAoErp: (ids) => pedir(() => servidor.reenviar(ids)),
    listarDecisoes: (filtro) => pedir(() => servidor.decisoes(filtro)),
    listarGastos: (filtro) => pedir(() => servidor.gastos(filtro)),
    resumirGastos: () => pedir(() => servidor.resumoDeGastos()),
    mudarLimite: (limite) => pedir(() => servidor.mudarLimite(limite)),
    pausarCompras: (pausar) => pedir(() => servidor.pausar(pausar)),
    buscarComprovante: (id) => pedir(() => servidor.comprovante(id)),
    buscarIndicadores: (periodo) => pedir(() => servidor.indicadores(periodo)),
    perguntar: (texto, aberto) => pedir(() => responder(servidor, texto, aberto), esperaMs && 700),
    buscarOrganizacao: () => pedir(() => servidor.organizacao()),
    criarFuncionario: (novo) => pedir(() => servidor.criarFuncionario(novo)),
    mudarAcesso: (id, administrador) => pedir(() => servidor.mudarAcesso(id, administrador)),
    removerFuncionario: (id) => pedir(() => servidor.removerFuncionario(id)),
  };
}
