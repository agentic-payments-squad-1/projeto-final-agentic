import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { criarApiSimulada } from '../src/api/mock';
import { ServidorSimulado, type OpcoesDoServidor } from '../src/api/mock/ServidorSimulado';
import { App } from '../src/app/App';
import { criarAuthSimulado } from '../src/auth/authSimulado';

function abrir(caminho: string, usuarioId: string | null, opcoes: OpcoesDoServidor = {}) {
  const servidor = new ServidorSimulado({ jaVerificado: true, ...opcoes });
  if (usuarioId) sessionStorage.setItem('confere.usuario', usuarioId);
  render(
    <MemoryRouter initialEntries={[caminho]}>
      <App servicos={{ api: criarApiSimulada(servidor, 0), auth: criarAuthSimulado(servidor) }} />
    </MemoryRouter>,
  );
  return { servidor, pessoa: userEvent.setup() };
}
/** Só segue a regra de senha. Não abre conta nenhuma. */
const SENHA_DE_TESTE = ['Exemplo', 'de', 'teste', '1'].join('-');
const idDe = (s: ServidorSimulado, nome: string) => s.lote().boletos.find((b) => b.fornecedor === nome)!.id;

describe('entrar', () => {
  it('manda para o login quem não está na conta, e depois abre os boletos', async () => {
    const { pessoa } = abrir('/gastos', null);
    await pessoa.type(await screen.findByLabelText('E-mail corporativo'), 'marina@aurora.exemplo');
    await pessoa.type(screen.getByLabelText('Senha'), 'qualquer');
    await pessoa.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('heading', { name: 'Você tem 12 boletos para decidir' })).toBeInTheDocument();
  });

  it('trava depois de 5 tentativas erradas', async () => {
    const { pessoa } = abrir('/entrar', null);
    await pessoa.type(await screen.findByLabelText('E-mail corporativo'), 'ninguem@aurora.exemplo');
    await pessoa.type(screen.getByLabelText('Senha'), 'x');
    for (let i = 0; i < 4; i++) {
      await pessoa.click(screen.getByRole('button', { name: 'Entrar' }));
      expect(await screen.findByText('E-mail ou senha incorretos.')).toBeInTheDocument();
    }
    await pessoa.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText(/Espere 15 minutos/)).toBeInTheDocument();
  });

  it('leva quem recebeu convite para criar a senha no primeiro acesso', async () => {
    const { servidor, pessoa } = abrir('/organizacao', 'raf');
    await screen.findByText('Funcionários');
    await pessoa.click(screen.getByRole('button', { name: 'Criar funcionário' }));
    await pessoa.type(screen.getByLabelText('Nome completo'), 'Bia Souza');
    await pessoa.type(screen.getByLabelText('E-mail corporativo'), 'bia@aurora.exemplo');
    await pessoa.click(screen.getByRole('button', { name: 'Criar e enviar convite' }));
    await pessoa.click(await screen.findByRole('button', { name: 'Ver convite' }));
    await pessoa.click(screen.getByRole('button', { name: 'Entrar no Confere' }));
    await pessoa.type(await screen.findByLabelText('E-mail corporativo'), 'bia@aurora.exemplo');
    await pessoa.type(screen.getByLabelText('Senha'), 'provisoria');
    await pessoa.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('heading', { name: 'Crie a sua senha' })).toBeInTheDocument();
    expect(servidor.usuarioId).toBeNull();

    const criar = screen.getByRole('button', { name: 'Criar senha e entrar' });
    await pessoa.type(screen.getByLabelText('Senha nova'), 'curta');
    await pessoa.click(criar);
    expect(await screen.findByRole('alert')).toHaveTextContent('pelo menos 12 caracteres');
    await pessoa.clear(screen.getByLabelText('Senha nova'));
    await pessoa.type(screen.getByLabelText('Senha nova'), SENHA_DE_TESTE);
    await pessoa.type(screen.getByLabelText('Repita a senha'), 'outra');
    await pessoa.click(criar);
    expect(await screen.findByText('As duas senhas estão diferentes.')).toBeInTheDocument();
    await pessoa.clear(screen.getByLabelText('Repita a senha'));
    await pessoa.type(screen.getByLabelText('Repita a senha'), SENHA_DE_TESTE);
    await pessoa.click(criar);
    expect(await screen.findByRole('button', { name: 'Sua conta, Bia Souza' })).toBeInTheDocument();
  });

  it('troca a senha com o código do e-mail e já entra', async () => {
    const { pessoa } = abrir('/entrar', null);
    await pessoa.type(await screen.findByLabelText('E-mail corporativo'), 'marina@aurora.exemplo');
    await pessoa.click(screen.getByRole('button', { name: 'Esqueci a senha' }));
    await pessoa.click(screen.getByRole('button', { name: 'Enviar código' }));
    expect(await screen.findByText(/Se este e-mail tiver acesso/)).toBeInTheDocument();
    await pessoa.type(screen.getByLabelText('Código do e-mail'), '123456');
    await pessoa.type(screen.getByLabelText('Senha nova'), SENHA_DE_TESTE);
    await pessoa.type(screen.getByLabelText('Repita a senha'), SENHA_DE_TESTE);
    await pessoa.click(screen.getByRole('button', { name: 'Trocar senha e entrar' }));
    expect(await screen.findByRole('button', { name: 'Sua conta, Marina Costa' })).toBeInTheDocument();
  });
});

describe('perfis', () => {
  it('não abre a organização para quem não é administrador', async () => {
    const { pessoa } = abrir('/organizacao', 'mar');
    expect(await screen.findByRole('heading', { name: /para decidir/ })).toBeInTheDocument();
    await pessoa.click(screen.getByRole('button', { name: /Sua conta/ }));
    expect(screen.queryByRole('button', { name: 'Organização' })).not.toBeInTheDocument();
  });

  it('mostra limite e gastos de todos só para o administrador', async () => {
    abrir('/gastos', 'mar');
    expect(await screen.findByRole('heading', { name: 'Seu histórico de gastos' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mudar limite' })).not.toBeInTheDocument();
  });
});

describe('decidir', () => {
  it('só confirma o bloqueio com um motivo', async () => {
    const { servidor, pessoa } = abrir('/boletos', 'mar');
    await pessoa.click(await screen.findByRole('button', { name: /Embalagens Sul/ }));
    await pessoa.click(await screen.findByRole('button', { name: 'Bloquear pagamento' }));
    const confirmar = screen.getByRole('button', { name: 'Bloquear pagamento' });
    expect(confirmar).toBeDisabled();
    await pessoa.type(screen.getByLabelText('Motivo'), 'oi');
    expect(confirmar).toBeDisabled();
    await pessoa.click(screen.getByRole('button', { name: 'Parece golpe' }));
    await pessoa.click(confirmar);
    expect(await screen.findByRole('heading', { name: 'Pagamento bloqueado' })).toBeInTheDocument();
    expect(servidor.boleto(idDe(servidor, 'Embalagens Sul')).decisao?.motivo).toBe('Parece golpe');
  });

  it('libera em lote só os marcados e deixa os com problema de fora', async () => {
    const { servidor, pessoa } = abrir('/boletos', 'mar');
    await pessoa.click(await screen.findByRole('button', { name: 'Ver quais são' }));
    await pessoa.click(screen.getByRole('checkbox', { name: 'Tintas Cor Viva' }));
    await pessoa.click(screen.getByRole('button', { name: 'Liberar os 8' }));
    expect(await screen.findByRole('button', { name: 'Já decididos (8)' })).toBeInTheDocument();
    const { boletos } = servidor.lote();
    expect(boletos.filter((b) => b.decisao).every((b) => b.resultado === 'Pode pagar')).toBe(true);
    expect(boletos.find((b) => b.fornecedor === 'Tintas Cor Viva')?.decisao).toBeNull();
  });

  it('avisa a falha do ERP e envia de novo', async () => {
    const { servidor, pessoa } = abrir('/boletos', 'mar', { falhaErp: true });
    await pessoa.click(await screen.findByRole('button', { name: 'Liberar os 9' }));
    await screen.findByRole('button', { name: 'Já decididos (9)' });
    servidor.avancarErp();
    const aviso = await screen.findByText('O ERP não respondeu sobre Transportadora Vale Verde', undefined, { timeout: 2000 });
    await pessoa.click(within(aviso.parentElement!.parentElement!).getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(servidor.boleto(idDe(servidor, 'Transportadora Vale Verde')).decisao?.erp.estado).toBe('ENVIANDO'));
  });
});

describe('histórico e conversa', () => {
  it('lê o filtro do endereço e ignora valores desconhecidos', async () => {
    abrir('/historico?acao=RELEASE_COM_AVISO&resultado=invalido', 'mar');
    expect(await screen.findByText('3 registros de decisões')).toBeInTheDocument();
    expect(screen.getByTitle('Tirar este filtro')).toHaveTextContent('Liberado com aviso');
  });

  it('recusa pela conversa uma compra acima do limite e registra em Gastos', async () => {
    const { pessoa } = abrir('/gastos', 'mar');
    await screen.findByRole('heading', { name: 'Seu histórico de gastos' });
    await pessoa.click(screen.getByRole('button', { name: 'Perguntar ao Confere' }));
    await pessoa.type(screen.getByLabelText('Mensagem para o Confere'), 'Pesquise a empresa por R$ 20{Enter}');
    expect(await screen.findByText(/Não comprei. Você pediu R\$\s20,00 e o limite é R\$\s6,00/, { selector: 'p' })).toBeInTheDocument();
    expect(await screen.findByText(/pediu: "Pesquise a empresa por R\$ 20"/)).toBeInTheDocument();
  });
});
