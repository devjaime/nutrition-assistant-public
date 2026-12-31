/**
 * Reads the text of a lab report on this device: nothing is sent anywhere. PDFs with text are read directly; photos and scanned
 * PDFs go through Tesseract. It is loaded only when someone picks a file.
 */
import * as pdf from "pdfjs-dist";
import { createWorker, OEM } from "tesseract.js";

pdf.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";
const MAX = 2600, PAGES = 6;

async function ocr(images: (HTMLCanvasElement | OffscreenCanvas)[], onProgress: (p: number) => void): Promise<string> {
  let at = 0;
  const worker = await createWorker("spa", OEM.LSTM_ONLY, { workerPath: "/vendor/tesseract.worker.min.js", corePath: "/vendor", langPath: "/vendor", workerBlobURL: false, cacheMethod: "none", logger: (m) => { if (m.status === "recognizing text") onProgress((at + m.progress) / images.length); } });
  try { let text = ""; for (const i of images) { text += (await worker.recognize(i as HTMLCanvasElement)).data.text + "\n"; at++; } return text; } finally { await worker.terminate(); }
}
async function photo(file: Blob): Promise<HTMLCanvasElement> {
  const img = await createImageBitmap(file), k = Math.min(MAX / Math.max(img.width, img.height), 2), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext("2d")!; g.filter = "grayscale(1) contrast(1.25)"; g.drawImage(img, 0, 0, c.width, c.height); img.close(); return c;
}
/** Joins the pieces of each row, from left to right. */
function rows(items: { str: string; transform: number[] }[]): string {
  const lines: { y: number; parts: { x: number; s: string }[] }[] = [];
  for (const i of items) { if (!i.str.trim()) continue; const y = i.transform[5], l = lines.find((r) => Math.abs(r.y - y) < 3.5); if (l) l.parts.push({ x: i.transform[4], s: i.str }); else lines.push({ y, parts: [{ x: i.transform[4], s: i.str }] }); }
  return lines.sort((a, b) => b.y - a.y).map((l) => l.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(" ")).join("\n");
}
export async function readFile(file: File, onProgress: (p: number) => void): Promise<string> {
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return ocr([await photo(file)], onProgress);
  const task = pdf.getDocument({ data: await file.arrayBuffer() }), doc = await task.promise;
  try {
    let text = ""; const total = Math.min(doc.numPages, PAGES);
    for (let i = 1; i <= total; i++) { text += rows((await (await doc.getPage(i)).getTextContent()).items as never[]) + "\n"; onProgress(i / total); }
    if (text.replace(/\s/g, "").length > 40) return text;
    const images: HTMLCanvasElement[] = []; // a scan: there is no text inside
    for (let i = 1; i <= total; i++) { const page = await doc.getPage(i), v = page.getViewport({ scale: 2.2 }), c = document.createElement("canvas"); c.width = v.width; c.height = v.height; await page.render({ canvas: c, viewport: v }).promise; images.push(c); }
    return await ocr(images, onProgress);
  } finally { await task.destroy(); }
}
