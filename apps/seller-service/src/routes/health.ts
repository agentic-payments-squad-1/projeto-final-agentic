import { type Request, type Response } from 'express';

export const health = (_req: Request, res: Response): void => {
  res.status(200).json({ status: 'ok', service: 'confere-seller' });
};
