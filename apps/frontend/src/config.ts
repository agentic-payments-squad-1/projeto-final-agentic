/** Data "de hoje" dos dados simulados. Com a API real, passa a ser a data do dia. */
const DATA_DO_MOCK = '2026-12-29';

export const config = {
  apiMode: import.meta.env.VITE_API_MODE ?? 'mock',
  mockFalhaErp: import.meta.env.VITE_MOCK_FALHA_ERP === 'true',
  minutosParaSair: 10,
};

export const hoje = (): string =>
  config.apiMode === 'mock' ? DATA_DO_MOCK : new Date().toLocaleDateString('sv-SE');
