// Runs a live example (lib/examples/<slug>.ts) in the page and shows what it writes, line by
// line. A page's `run` cell calls it when the reader presses Run, and `sw-site check` presses the
// same button: an example whose `expect` fails throws, so its cell fails, and so does the check.
import "./example.css";
import type { Output } from "./examples/output.ts";

export interface ExampleRun {
  /** The transcript (and the example's markup, a QR code for instance), to display. */
  element: HTMLElement;
  /** What the example threw, if anything: the cell rethrows it after displaying the transcript. */
  error?: unknown;
}

// A refusal the example expects is no failure: ⊘, not ✗ (the legend under the status says so).
const MARKS = { info: "·", ok: "✓", refused: "⊘" } as const;

export async function runExample(run: (out: Output) => Promise<void>): Promise<ExampleRun> {
  const element = document.createElement("div");
  element.className = "hp-run";
  const status = document.createElement("p");
  status.className = "hp-run-status";
  status.setAttribute("aria-live", "polite");
  const legend = document.createElement("p");
  legend.className = "hp-run-legend";
  legend.textContent = "✓ allowed · ⊘ refused, as it should be";
  const list = document.createElement("ol");
  list.className = "hp-run-output";
  // Lines do not wrap, so the list may scroll sideways: reachable by keyboard.
  list.tabIndex = 0;
  list.setAttribute("aria-label", "Transcript");
  const extra = document.createElement("div");
  extra.className = "hp-run-html";
  extra.hidden = true;
  element.append(status, legend, list, extra);

  let lines = 0;
  const out: Output = {
    log(text, kind = "info") {
      const li = document.createElement("li");
      li.className = `hp-run-line hp-run-line--${kind}`;
      li.textContent = `${MARKS[kind]} ${text}`;
      list.append(li);
      lines++;
    },
    html(markup) {
      extra.innerHTML = markup;
      extra.hidden = false;
    },
  };
  const started = performance.now();
  try {
    await run(out);
    status.textContent = `Finished: ${lines} steps in ${Math.round(performance.now() - started)} ms, all as expected.`;
    return { element };
  } catch (error) {
    status.textContent = `Failed: ${error instanceof Error ? error.message : String(error)}`;
    status.classList.add("hp-run-status--failed");
    return { element, error };
  }
}
