import type { ModelClient, StepEvent, StepRequest, Usage } from "../../src/infra/model/model.client.js";

/**
 * What one scripted step does, in order: say text, wait for the test, fail as a provider does (`error`), or throw
 * as a bug or a lost database would (`crash`). It finishes by itself.
 */
export type ScriptedPart = { text: string } | { wait: Promise<void> } | { error: string } | { crash: string };

export type ScriptedModel = {
  client: ModelClient;
  /** Queues the next step the model will produce. A step with no script answers "ok". */
  script(...parts: ScriptedPart[]): void;
  /** Every request received, oldest first. */
  requests: StepRequest[];
};

export const scriptedUsage: Usage = { inputTokens: 11, outputTokens: 7, cacheReadTokens: 5, cacheWriteTokens: 3 };

/** A model that says what the test tells it to, behind the model client interface. */
export function scriptedModel(): ScriptedModel {
  const steps: ScriptedPart[][] = [];
  const requests: StepRequest[] = [];

  async function* step(request: StepRequest, signal?: AbortSignal): AsyncIterable<StepEvent> {
    requests.push(request);
    for (const part of steps.shift() ?? [{ text: "ok" }]) {
      if ("text" in part) yield { type: "text", text: part.text };
      // An aborted request throws while it waits, as a provider's does.
      else if ("wait" in part) await Promise.race([part.wait, aborted(signal)]);
      else if ("crash" in part) throw new Error(part.crash);
      else {
        yield { type: "error", message: part.error };
        return;
      }
    }
    yield { type: "finish", reason: "end", usage: scriptedUsage };
  }

  return {
    client: { provider: "scripted", modelId: "scripted-model", step, check: () => Promise.resolve() },
    script: (...parts) => {
      steps.push(parts);
    },
    requests,
  };
}

function aborted(signal: AbortSignal | undefined): Promise<never> {
  return new Promise((_resolve, reject) => {
    const fail = () => {
      reject(new Error("The request was aborted"));
    };
    if (signal?.aborted) fail();
    else signal?.addEventListener("abort", fail, { once: true });
  });
}

/** A promise the test resolves, to hold a scripted step until the test has looked. */
export function gate(): { wait: Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}
