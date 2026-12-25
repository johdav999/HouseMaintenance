import { parentPort, workerData } from "node:worker_threads";
import { getDocumentProxy } from "unpdf";

globalThis.fetch = () => Promise.reject(new Error("PDF text extraction uses local bytes only."));

function readPageText(items, limit) {
  let text = "";
  let lastY;
  let lastEnd;
  for (const item of items) {
    if (typeof item.str !== "string" || !item.transform) continue;
    const [, , , , x, y] = item.transform;
    if (lastY !== undefined && Math.abs(y - lastY) > 2) {
      text += "\n";
    } else if (lastEnd !== undefined && item.str && !/\s$/.test(text)) {
      const gap = x - lastEnd;
      if (gap > 5) text += "  ";
      else if (gap > 1) text += " ";
    }
    text += item.str;
    if (text.length >= limit) return { text: text.slice(0, limit), truncated: true };
    if (item.hasEOL) text += "\n";
    lastY = item.hasEOL ? undefined : y;
    lastEnd = item.hasEOL ? undefined : x + item.width;
  }
  return { text, truncated: false };
}

let pdf;
try {
  pdf = await getDocumentProxy(workerData.bytes, {
    isEvalSupported: false,
    enableXfa: false,
    useWasm: false,
    useWorkerFetch: false,
    disableRange: true,
    disableStream: true,
    disableAutoFetch: true,
    useSystemFonts: false,
    disableFontFace: true,
    maxImageSize: 1_000_000,
  });
  const pages = [];
  let remaining = workerData.maxCharacters;
  const count = Math.min(pdf.numPages, workerData.maxPages);
  let truncated = count < pdf.numPages;
  for (let pageNumber = 1; pageNumber <= count && remaining > 0; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    try {
      const content = await page.getTextContent();
      const result = readPageText(content.items, remaining);
      if (result.text.trim()) pages.push({ page: pageNumber, text: result.text.trim() });
      remaining -= result.text.length;
      truncated ||= result.truncated || (remaining <= 0 && pageNumber < count);
    } finally {
      page.cleanup();
    }
  }
  parentPort.postMessage({ pages, truncated });
} catch (error) {
  parentPort.postMessage({ failure: error?.name === "PasswordException" ? "password" : "unreadable" });
} finally {
  await pdf?.loadingTask.destroy();
}
