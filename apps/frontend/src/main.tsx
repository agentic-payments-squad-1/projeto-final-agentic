import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { criarServicos } from './api';
import { App } from './app/App';
import { Falhou } from './components/Basicos';
import { carregarConfigDoSite } from './configDoSite';
import './styles/tokens.css';
import './styles/global.css';

const raiz = createRoot(document.getElementById('root')!);

async function iniciar() {
  try {
    const servicos = await criarServicos(await carregarConfigDoSite());
    raiz.render(
      <StrictMode>
        <BrowserRouter>
          <App servicos={servicos} />
        </BrowserRouter>
      </StrictMode>,
    );
  } catch (erro) {
    console.error(erro);
    raiz.render(<Falhou erro={new Error('Não conseguimos abrir o Confere agora. Tente de novo em alguns minutos.')} tentar={() => location.reload()} />);
  }
}

void iniciar();
