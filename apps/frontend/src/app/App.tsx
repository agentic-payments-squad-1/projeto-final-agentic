import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import type { Servicos } from '../api';
import { ProvedorDeSessao, RotaDeAdministrador, RotaProtegida } from '../auth/Sessao';
import { BoletoAberto } from '../features/boleto/BoletoAberto';
import { Boletos } from '../features/boletos/Boletos';
import { Entrar } from '../features/entrar/Entrar';
import { Gastos } from '../features/gastos/Gastos';
import { Historico } from '../features/historico/Historico';
import { Indicadores } from '../features/indicadores/Indicadores';
import { Organizacao } from '../features/organizacao/Organizacao';
import { Estrutura } from './Estrutura';
import { ProvedorDeServicos } from './Servicos';

const criarCache = () => new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: 1 } } });

export function App({ servicos }: { servicos: Servicos }) {
  const [cache] = useState(criarCache);
  return (
    <ProvedorDeServicos servicos={servicos}>
      <QueryClientProvider client={cache}>
        <ProvedorDeSessao>
          <Routes>
            <Route path="/entrar" element={<Entrar />} />
            <Route element={<RotaProtegida />}>
              <Route element={<Estrutura />}>
                <Route path="/boletos" element={<Boletos />} />
                <Route path="/boletos/:id" element={<BoletoAberto />} />
                <Route path="/indicadores" element={<Indicadores />} />
                <Route path="/gastos" element={<Gastos />} />
                <Route path="/historico" element={<Historico />} />
                <Route element={<RotaDeAdministrador />}>
                  <Route path="/organizacao" element={<Organizacao />} />
                </Route>
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/boletos" replace />} />
          </Routes>
        </ProvedorDeSessao>
      </QueryClientProvider>
    </ProvedorDeServicos>
  );
}
