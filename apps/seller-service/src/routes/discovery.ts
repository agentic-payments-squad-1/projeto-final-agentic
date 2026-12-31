import { type RequestHandler } from 'express';
import { buildDiscoveryManifest } from '../offer';

export const createDiscoveryHandler = (
  manifest: ReturnType<typeof buildDiscoveryManifest>,
): RequestHandler => (_req, res): void => {
  res.status(200).json(manifest);
};
