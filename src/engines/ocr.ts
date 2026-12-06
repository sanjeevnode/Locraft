// Text recognition with Tesseract.js (Apache-2.0). The engine and the English model are served
// from Locraft itself (public/vendor/tesseract) and cached by the browser after the first use.
import type { Worker } from 'tesseract.js';

let worker: Promise<Worker> | null = null;
let onProgress: ((f: number) => void) | null = null;

function vendor(path: string) {
  return new URL(`/vendor/tesseract${path}`, location.origin).href;
}

function getWorker(): Promise<Worker> {
  worker ??= import('tesseract.js').then(({ createWorker }) => createWorker('eng', 1, {
    workerPath: vendor('/worker.min.js'),
    corePath: vendor(''),
    langPath: vendor(''),
    workerBlobURL: false,
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress?.(m.progress); },
  })).catch((e) => { worker = null; throw e; });
  return worker;
}

export interface OcrWord { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }
export interface OcrLine { text: string; words: OcrWord[]; bbox: { x0: number; y0: number; x1: number; y1: number } }
export interface OcrResult { text: string; confidence: number; lines: OcrLine[] }

/** Reads the text in an image. Progress runs 0–1 while recognising. */
export async function recognize(image: HTMLCanvasElement, progress?: (f: number) => void): Promise<OcrResult> {
  const w = await getWorker();
  onProgress = progress ?? null;
  try {
    const { data } = await w.recognize(image, {}, { text: true, blocks: true });
    const lines: OcrLine[] = [];
    for (const block of data.blocks ?? []) {
      for (const para of block.paragraphs) {
        for (const line of para.lines) {
          lines.push({ text: line.text, bbox: line.bbox, words: line.words.map((wd) => ({ text: wd.text, confidence: wd.confidence, bbox: wd.bbox })) });
        }
      }
    }
    return { text: data.text ?? '', confidence: data.confidence ?? 0, lines };
  } finally {
    onProgress = null;
  }
}
