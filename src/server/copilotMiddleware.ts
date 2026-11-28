import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import type { CopilotTurnRequest } from '../types/copilot';
import { getCopilotServerStatus, handleCopilotTurn } from './copilotEndpoint';

export function loadServerEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '..', '.env'),
    path.resolve(process.cwd(), '..', '.env.local'),
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: false });
    }
  }
}

loadServerEnv();

const MAX_BODY_BYTES = 512 * 1024; // 512 KB cap to prevent oversized payloads

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request payload exceeds maximum allowed size (512 KB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

export function createCopilotConnectMiddleware() {
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    next: (err?: unknown) => void
  ): Promise<void> => {
    const urlPath = (req.url ?? '').split('?')[0];

    if (urlPath === '/api/copilot/status' && req.method === 'GET') {
      loadServerEnv();
      sendJson(res, 200, getCopilotServerStatus());
      return;
    }

    if (urlPath === '/api/copilot/turn' && req.method === 'POST') {
      loadServerEnv();
      try {
        const body = (await readJsonBody(req)) as CopilotTurnRequest;
        const result = await handleCopilotTurn(body);
        sendJson(res, 200, result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid request body.';
        sendJson(res, 400, {
          kind: 'error',
          code: 'BAD_REQUEST',
          message,
          retryable: false,
        });
      }
      return;
    }

    next();
  };
}
