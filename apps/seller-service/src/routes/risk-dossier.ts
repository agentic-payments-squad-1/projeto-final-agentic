import { z } from 'zod';
import { type RequestHandler } from 'express';
import { type SellerConfig } from '../config';
import { buildPaymentChallenge, findOfferById } from '../offer';

export const RiskDossierRequestSchema = z.object({
  ofertaId: z.enum(['consulta-basica', 'dossie-completo'], {
    errorMap: () => ({ message: 'ofertaId inválido' }),
  }),
  cnpj: z
    .string()
    .trim()
    .transform((value) => value.replace(/\D/g, ''))
    .refine((value) => value.length === 14, 'cnpj deve conter 14 dígitos'),
  idempotencyKey: z.string().uuid('idempotencyKey deve ser um UUID válido'),
}).strict();

export const createRiskDossierHandler = (config: SellerConfig): RequestHandler =>
  (req, res): void => {
    const parsed = RiskDossierRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'INVALID_REQUEST',
        details: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }

    const offer = findOfferById(parsed.data.ofertaId, config);
    if (!offer) {
      res.status(400).json({
        error: 'INVALID_REQUEST',
        message: 'ofertaId inválido',
      });
      return;
    }

    res.setHeader('cache-control', 'no-store');
    res.status(402).json(buildPaymentChallenge(offer));
  };
