import { type Request, type Response } from 'express';
import { buildOffers } from '../offer';

export const discovery = (_req: Request, res: Response): void => {
  const offers = buildOffers();

  res.status(200).json({
    name: 'Confere Seller',
    network: 'eip155:84532',
    services: offers,
    note: 'Convenção de descoberta x402 proposta (PR #32) — sujeita a ajuste após alinhamento com a Frente 3.',
  });
};
