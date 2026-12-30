/**
 * Ocupa o lugar das APIs até o código do Buyer e do Seller entrar na `main`.
 * Só `/health` funciona. As outras rotas avisam que ainda não foram publicadas.
 */
interface Pedido {
  rawPath: string;
}

export const handler = async ({ rawPath }: Pedido) => {
  const saudavel = rawPath === '/health';
  return {
    statusCode: saudavel ? 200 : 501,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(
      saudavel ? { status: 'ok', servico: process.env.SERVICO, provisorio: true } : { error: 'ROTA_AINDA_NAO_PUBLICADA' },
    ),
  };
};
