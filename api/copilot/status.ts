import { getCopilotServerStatus } from '../../src/server/copilotEndpoint.js';

const JSON_HEADERS = { 'Cache-Control': 'no-store' };

export async function GET(): Promise<Response> {
  try {
    return Response.json(getCopilotServerStatus(), {
      status: 200,
      headers: JSON_HEADERS,
    });
  } catch (err) {
    console.error('[api/copilot/status] Unexpected error:', err);
    return Response.json(
      {
        available: false,
        defaultProvider: null,
        defaultModel: null,
        configuredProviders: { gemini: false, groq: false },
        models: [],
        message: 'Failed to inspect Copilot server status.',
      },
      { status: 500, headers: JSON_HEADERS }
    );
  }
}
