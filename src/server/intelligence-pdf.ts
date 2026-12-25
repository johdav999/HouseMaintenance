import { resolve } from "node:path";
import { Worker } from "node:worker_threads";

export interface PdfTextPage {
  page: number;
  text: string;
}

interface PdfText {
  pages: PdfTextPage[];
  truncated: boolean;
  note?: string;
}

export interface PdfSearchBudget {
  expiresAt: number;
  remaining: number;
  limited: boolean;
}

export const pdfMaxPages = 15;
const maxBytes = 8 * 1024 * 1024;
const maxCharacters = 128_000;
const workerTimeout = 2_500;
const workerCapacity = 3;
const cacheLimit = 32;
const recent = new Map<string, PdfText>();
const active = new Map<string, Promise<PdfText>>();

export function pdfSearchBudget(): PdfSearchBudget {
  return { expiresAt: Date.now() + 4_000, remaining: 8, limited: false };
}

function noText(note?: string): PdfText {
  return { pages: [], truncated: false, note };
}

function parsePdf(bytes: Uint8Array): Promise<PdfText | undefined> {
  return new Promise((resolveResult) => {
    const input = Uint8Array.from(bytes);
    const worker = new Worker(resolve("src/server/intelligence-pdf-worker.mjs"), {
      workerData: { bytes: input, maxCharacters, maxPages: pdfMaxPages },
      transferList: [input.buffer],
      resourceLimits: { maxOldGenerationSizeMb: 72, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
      // Do not run parent preloads (including hosted secret validation) in a document worker.
      execArgv: [],
      env: {},
      stdout: true,
      stderr: true,
    });
    worker.stdout.resume();
    worker.stderr.resume();
    let settled = false;
    const stop = (value: PdfText | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate().catch(() => undefined);
      resolveResult(value);
    };
    const timer = setTimeout(() => stop(undefined), workerTimeout);
    worker.once("error", () => stop(undefined));
    worker.once("exit", () => stop(undefined));
    worker.once("message", (result: { pages?: PdfTextPage[]; truncated?: boolean; failure?: string }) => {
      if (result.failure === "password") return stop(noText("This PDF is password-protected."));
      if (!result.pages) return stop(noText("This PDF’s text could not be read."));
      if (!result.pages.length) {
        return stop(result.truncated
          ? { pages: [], truncated: true, note: `No selectable text was found in the first ${pdfMaxPages} pages.` }
          : noText("This PDF has no selectable text."));
      }
      stop({ pages: result.pages, truncated: result.truncated === true });
    });
  });
}

export async function readPdfText(id: string, file: () => Promise<Uint8Array>, budget?: PdfSearchBudget): Promise<PdfText> {
  const cached = recent.get(id);
  if (cached) {
    recent.delete(id);
    recent.set(id, cached);
    return cached;
  }
  const current = active.get(id);
  if (current) return current;
  if (budget && (budget.remaining <= 0 || Date.now() >= budget.expiresAt || active.size >= workerCapacity)) {
    budget.limited = true;
    return noText();
  }
  if (active.size >= workerCapacity) return noText("PDF extraction is busy. Reopen this document to try again.");
  if (budget) budget.remaining -= 1;
  const promise = file().then(async (bytes) => {
    if (!bytes.length || bytes.length > maxBytes) return noText("This PDF exceeds the local extraction limit.");
    const result = await parsePdf(bytes).catch(() => undefined);
    if (!result) {
      if (budget) budget.limited = true;
      return noText("PDF extraction did not finish within the local limits.");
    }
    if (recent.size >= cacheLimit) recent.delete(recent.keys().next().value!);
    recent.set(id, result);
    return result;
  }).finally(() => active.delete(id));
  active.set(id, promise);
  return promise;
}
