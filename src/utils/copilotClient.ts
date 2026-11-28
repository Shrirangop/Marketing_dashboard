import type {
  CopilotChatMessage,
  CopilotProviderId,
  CopilotServerStatus,
  CopilotTaskDraft,
  CopilotToolCallTrace,
  CopilotToolName,
  CopilotTurnRequest,
  CopilotTurnResponse,
  CopilotTurnStep,
} from '../types/copilot';
import {
  buildCopilotClientContext,
  buildToolTrace,
  executeCopilotTool,
  type CopilotWorkspaceSnapshot,
} from './copilotTools';

const MAX_TOOL_ROUNDS = 8;

export async function fetchCopilotStatus(
  fetcher: typeof fetch = fetch
): Promise<CopilotServerStatus> {
  try {
    const resp = await fetcher('/api/copilot/status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      return {
        available: false,
        defaultProvider: null,
        defaultModel: null,
        configuredProviders: { gemini: false, groq: false },
        models: [],
        message: `Copilot status endpoint unavailable (HTTP ${resp.status}). Dashboard features remain unaffected.`,
      };
    }
    return (await resp.json()) as CopilotServerStatus;
  } catch (err) {
    return {
      available: false,
      defaultProvider: null,
      defaultModel: null,
      configuredProviders: { gemini: false, groq: false },
      models: [],
      message: `Unable to reach Copilot API (${
        err instanceof Error ? err.message : String(err)
      }). Dashboard features remain unaffected.`,
    };
  }
}

export interface RunCopilotQuestionResult {
  ok: boolean;
  answer?: string;
  provider?: CopilotProviderId;
  model?: string;
  keySlot?: number;
  fallbackUsed?: boolean;
  toolTraces: CopilotToolCallTrace[];
  sources: string[];
  taskDrafts: CopilotTaskDraft[];
  error?: {
    code: string;
    message: string;
    retryable: boolean;
  };
}

export async function runCopilotQuestion(params: {
  userMessage: string;
  history: Pick<CopilotChatMessage, 'role' | 'content'>[];
  getSnapshot: () => CopilotWorkspaceSnapshot;
  provider?: CopilotProviderId | 'auto';
  model?: string;
  fetcher?: typeof fetch;
  onStepProgress?: (statusLabel: string) => void;
}): Promise<RunCopilotQuestionResult> {
  const fetcher = params.fetcher ?? fetch;
  // Capture consistent snapshot at query start so state changes after prior answers are fetched fresh
  // without mixing revisions mid-query.
  const snapshot = params.getSnapshot();
  const clientContext = buildCopilotClientContext(snapshot);
  const cleanHistory = params.history
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));

  const turnSteps: CopilotTurnStep[] = [];
  const toolTraces: CopilotToolCallTrace[] = [];
  const sourceSet = new Set<string>();
  const taskDrafts: CopilotTaskDraft[] = [];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    params.onStepProgress?.(
      round === 0
        ? 'Resolving context and planning analytical queries...'
        : `Synthesising evidence (step ${round + 1})...`
    );

    const payload: CopilotTurnRequest = {
      provider: params.provider,
      model: params.model,
      clientContext,
      history: cleanHistory,
      userMessage: params.userMessage,
      turnSteps,
    };

    let responseData: CopilotTurnResponse;
    try {
      const resp = await fetcher('/api/copilot/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const text = await resp.text().catch(() => resp.statusText);
        return {
          ok: false,
          toolTraces,
          sources: Array.from(sourceSet),
          taskDrafts,
          error: {
            code: `HTTP_${resp.status}`,
            message: `Copilot service returned HTTP ${resp.status}: ${text || 'Request failed'}.`,
            retryable: true,
          },
        };
      }
      responseData = (await resp.json()) as CopilotTurnResponse;
    } catch (err) {
      return {
        ok: false,
        toolTraces,
        sources: Array.from(sourceSet),
        taskDrafts,
        error: {
          code: 'NETWORK_ERROR',
          message: `Network error calling Copilot service (${
            err instanceof Error ? err.message : String(err)
          }).`,
          retryable: true,
        },
      };
    }

    if (responseData.kind === 'error') {
      return {
        ok: false,
        toolTraces,
        sources: Array.from(sourceSet),
        taskDrafts,
        error: {
          code: responseData.code,
          message: responseData.message,
          retryable: responseData.retryable,
        },
      };
    }

    if (responseData.kind === 'final') {
      return {
        ok: true,
        answer: responseData.answer,
        provider: responseData.provider,
        model: responseData.model,
        keySlot: responseData.keySlot,
        fallbackUsed: responseData.fallbackUsed,
        toolTraces,
        sources: Array.from(sourceSet),
        taskDrafts,
      };
    }

    if (responseData.kind === 'tool_calls') {
      params.onStepProgress?.(
        `Running ${responseData.calls.map((c) => c.name).join(', ')} (${responseData.provider} #${
          responseData.keySlot ?? 1
        })...`
      );
      const results: { id: string; name: string; response: Record<string, unknown> }[] = [];

      for (const call of responseData.calls) {
        const exec = executeCopilotTool(call.name, call.args, snapshot);
        const trace = buildToolTrace(
          call.id,
          call.name as CopilotToolName,
          call.args,
          exec
        );
        toolTraces.push(trace);
        for (const s of exec.sources) sourceSet.add(s);
        if (exec.taskDraft) {
          taskDrafts.push(exec.taskDraft);
        }
        results.push({
          id: call.id,
          name: call.name,
          response: exec.data,
        });
      }

      turnSteps.push({
        provider: responseData.provider,
        modelTurnPayload: responseData.modelTurnPayload,
        calls: responseData.calls,
        results,
      });
      continue;
    }

    return {
      ok: false,
      toolTraces,
      sources: Array.from(sourceSet),
      taskDrafts,
      error: {
        code: 'INVALID_RESPONSE',
        message: 'Copilot server returned an unrecognised response payload.',
        retryable: true,
      },
    };
  }

  return {
    ok: false,
    toolTraces,
    sources: Array.from(sourceSet),
    taskDrafts,
    error: {
      code: 'MAX_ROUNDS_EXCEEDED',
      message: 'Copilot exceeded maximum analytical tool rounds without a final response. Please retry with a more specific question.',
      retryable: true,
    },
  };
}
