const DESENHOS = {
  filtro: 'M4 7h16M7 12h10M10 17h4',
  ok: 'M5 12.5l4.5 4.5L19 7',
  fechar: 'M6 6l12 12M18 6L6 18',
  exclamacao: 'M12 5v9M12 18.5v.1',
  traco: 'M7 12h10',
  certo: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M8 12.3l2.8 2.8L16 9.5',
  perigo: 'M12 3l8 3v6c0 4.6-3.2 7.9-8 9-4.8-1.1-8-4.4-8-9V6zM12 8v5M12 16.2v.1',
  alerta: 'M12 4L2.8 20h18.4zM12 10v4.5M12 17.2v.1',
  escudo: 'M12 3l8 3v6c0 4.6-3.2 7.9-8 9-4.8-1.1-8-4.4-8-9V6zM8.5 12l2.5 2.5 4.5-5',
  boleto: 'M3 5h18v14H3zM7 9v6M10.5 9v6M13 9v6M17 9v6',
  balao: 'M4 5h16v11h-8.5L7 20v-4H4z',
  carteira: 'M4 7h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 7l11-3v3M16 13v.1',
  relogio: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M12 7v5l3.5 2',
  ajuda: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.1.9-1.1 1.8M12 16.5v.1',
  predio: 'M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3',
  banco: 'M3 9l9-5 9 5zM5 9v9M10 9v9M14 9v9M19 9v9M3 20h18',
  lupa: 'M4 10.5a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0M15.5 15.5L21 21',
  barras: 'M4 20h16M7 20v-7M12 20V9M17 20V4',
  caixa: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  copia: 'M9 8h11v13H9zM15 8V3H4v13h5',
  recibo: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  pessoa: 'M8 8a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M4.5 20c1-4 4-5.5 7.5-5.5s6.5 1.5 7.5 5.5',
  agenda: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  envio: 'M4 12h13M12 6l6 6-6 6M21 5v14',
  veto: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M6 6l12 12',
  volta: 'M9 5L4 10l5 5M4 10h10a5.5 5.5 0 0 1 0 11h-3',
  mais: 'M12 5v14M5 12h14',
  abaixo: 'M6 9l6 6 6-6',
  direita: 'M9 6l6 6-6 6',
  esquerda: 'M19 12H5M11 6l-6 6 6 6',
  sair: 'M10 4H5v16h5M9 12h11M16 8l4 4-4 4',
  acima: 'M12 19V5M6 11l6-6 6 6',
  lapis: 'M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5',
  pausar: 'M8.5 5v14M15.5 5v14',
  continuar: 'M8 5l11 7-11 7z',
} as const;

export type NomeDoIcone = keyof typeof DESENHOS;

/** Sempre decorativo: o texto ao lado, ou o aria-label do botão, diz o que é. */
export function Icone({ nome, tamanho = 20 }: { nome: NomeDoIcone; tamanho?: number }) {
  return (
    <svg
      aria-hidden="true" width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flex: 'none', display: 'block' }}
    >
      <path d={DESENHOS[nome]} />
    </svg>
  );
}
