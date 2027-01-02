import { useState } from 'react';
import { useOrganizacao } from '../../api/consultas';
import type { Funcionario } from '../../api/types';
import { useUsuario } from '../../auth/Sessao';
import { Carregando, Cartao, Falhou, Pagina } from '../../components/Basicos';
import { Botao } from '../../components/Botao';
import { useTitulo } from '../../hooks/useTitulo';
import { ConviteModal } from './ConviteModal';
import { FichaModal } from './FichaModal';
import css from './Organizacao.module.css';

export function Organizacao() {
  const eu = useUsuario();
  const { data, error, refetch } = useOrganizacao();
  /** Um funcionário para editar, ou "nova" para criar. */
  const [ficha, setFicha] = useState<Funcionario | 'nova' | null>(null);
  const [convite, setConvite] = useState<Funcionario | null>(null);
  useTitulo('Organização');

  const acesso = (p: Funcionario) => {
    if (p.id === eu.id) return 'Usando agora';
    if (p.convitePendente) return 'Ainda não criou a senha';
    return p.ultimoAcesso ? `Último acesso: ${p.ultimoAcesso}` : 'Ainda não entrou';
  };

  return (
    <Pagina titulo="Móveis Aurora" descricao="Só administradores veem esta página." acao={<Botao tipo="primario" icone="mais" onClick={() => setFicha('nova')}>Criar funcionário</Botao>}>
      {!data && (error ? <Falhou erro={error} tentar={() => void refetch()} /> : <Carregando texto="Buscando a equipe" />)}
      {data && (
        <>
          <section className={css.grupo}>
            <h2>Funcionários</h2>
            <Cartao semEspaco>
              {data.funcionarios.map((p) => (
                <div key={p.id} className={css.pessoa}>
                  <span aria-hidden="true" className={css.iniciais}>{p.iniciais}</span>
                  <span className={css.dados}>
                    <span className={css.nome}><b>{p.nome}</b>{p.administrador && <span className={css.selo}>Administrador</span>}</span>
                    <span className={css.email}>{p.email}</span>
                    <span className={css.acesso}>{acesso(p)}</span>
                  </span>
                  {p.convitePendente && <Botao tipo="link" onClick={() => setConvite(p)}>Ver convite</Botao>}
                  {p.id !== eu.id && <Botao aria-label={`Editar ${p.nome}`} onClick={() => setFicha(p)}>Editar</Botao>}
                </div>
              ))}
            </Cartao>
          </section>
          <section className={css.grupo}>
            <h2>Mudanças nos acessos</h2>
            <Cartao semEspaco>
              {data.mudancas.map((m, i) => <div key={data.mudancas.length - i} className={css.mudanca}><span>{m.texto}</span><span>{m.quando}</span></div>)}
            </Cartao>
          </section>
        </>
      )}
      {ficha && <FichaModal funcionario={ficha === 'nova' ? null : ficha} fechar={() => setFicha(null)} />}
      {convite && <ConviteModal funcionario={convite} fechar={() => setConvite(null)} />}
    </Pagina>
  );
}
