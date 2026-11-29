import { handleCopilotTurn } from '../../src/server/copilotEndpoint.js';
import type { CopilotTurnRequest } from '../../src/types/copilot.js';

const MAX_BODY_BYTES = 512 * 1024; // 512 KB cap matching copilotMiddleware.ts
const JSON_HEADERS = { 'Cache-Control': 'no-store' };

export async function POST(request: Request): Promise<Response> {
  let body: CopilotTurnRequest;
  try {
    const contentLength = request.headers.get('content-length');
    if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
      return Response.json(
        {
          kind: 'error',
          code: 'BAD_REQUEST',
          message: 'Request payload exceeds maximum allowed size (512 KB).',
          retryable: false,
        },
        { status: 413, headers: JSON_HEADERS }
      );
    }

    const rawText = await request.text();
    if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
      return Response.json(
        {
          kind: 'error',
          code: 'BAD_REQUEST',
          message: 'Request payload exceeds maximum allowed size (512 KB).',
          retryable: false,
        },
        { status: 413, headers: JSON_HEADERS }
      );
    }

    body = (rawText ? JSON.parse(rawText) : {}) as CopilotTurnRequest;
  } catch (err) {
    console.error('[api/copilot/turn] Invalid request body:', err);
    const message = err instanceof Error ? err.message : 'Invalid request body.';
    return Response.json(
      {
        kind: 'error',
        code: 'BAD_REQUEST',
        message,
        retryable: false,
      },
      { status: 400, headers: JSON_HEADERS }
    );
  }

  try {
    const result = await handleCopilotTurn(body);
    return Response.json(result, { status: 200, headers: JSON_HEADERS });
  } catch (err) {
    console.error('[api/copilot/turn] Unexpected server error:', err);
    return Response.json(
      {
        kind: 'error',
        code: 'INTERNAL_ERROR',
        message: 'Unexpected server error while processing Copilot turn.',
        retryable: true,
      },
      { status: 500, headers: JSON_HEADERS }
    );
  }
}
