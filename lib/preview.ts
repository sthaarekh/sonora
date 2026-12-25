import type { Sandbox } from "@vercel/sandbox";
import { setTimeout as delay } from "node:timers/promises";

// The sandbox file API buffers open files. Read only atomically published
// blocks, and never expose a sandbox URL or filesystem path to the browser.
export function audioPreview() {
  let stopped = false;
  let output: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      output = controller;
    },
    cancel() {
      stopped = true;
    },
  });
  return {
    body,
    async relay(vm: Sandbox, done: Promise<void>, signal: AbortSignal) {
      let finished = false;
      void done.then(
        () => {
          finished = true;
        },
        () => {
          finished = true;
        },
      );
      let index = 0;
      while (!stopped && !signal.aborted) {
        const last = finished;
        const part = await vm.readFileToBuffer(
          { path: "preview-" + index },
          { signal },
        );
        if (stopped) return;
        if (part?.length) {
          output.enqueue(part);
          index++;
        } else if (last) {
          if (
            index &&
            !(await vm.readFileToBuffer({ path: "preview-done" }, { signal }))
          )
            throw Error("Interrupted preview");
          return;
        } else {
          await delay(index === 0 ? 120 : 250, undefined, { signal });
        }
      }
    },
    end(error?: unknown) {
      if (stopped) return;
      stopped = true;
      if (error) output.error(error);
      else output.close();
    },
  };
}
