import { requireOptionalNativeModule } from 'expo';
import * as FileSystem from 'expo-file-system/legacy';
import { sanitizeFileName } from '../utils/format';
import { uriToPath } from './ffmpeg';

type PdfNative = {
  pdfInfo(path: string): Promise<{ pages: number }>;
  compressPdf(input: string, output: string, quality: number, maxSide: number, id: string): Promise<void>;
  rasterizePdf(input: string, output: string, dpi: number, quality: number, id: string): Promise<void>;
  cancelPdf(id: string): void;
  addListener(event: 'onPdfProgress', cb: (e: { id: string; progress: number }) => void): { remove(): void };
};

const Native = requireOptionalNativeModule<PdfNative>('YtDlp');

export type Level = 'light' | 'balanced' | 'strong' | 'extreme';
export type Method = 'smart' | 'scan';
export const LEVELS: Level[] = ['light', 'balanced', 'strong', 'extreme'];

const SMART: Record<Level, { quality: number; maxSide: number }> = {
  light: { quality: 0.8, maxSide: 2000 },
  balanced: { quality: 0.65, maxSide: 1600 },
  strong: { quality: 0.5, maxSide: 1200 },
  extreme: { quality: 0.35, maxSide: 900 },
};

const SCAN: Record<Level, { dpi: number; quality: number }> = {
  light: { dpi: 150, quality: 0.75 },
  balanced: { dpi: 120, quality: 0.6 },
  strong: { dpi: 100, quality: 0.5 },
  extreme: { dpi: 72, quality: 0.4 },
};

export type PdfCompressOptions =
  | { method: Method; level: Level }
  | { method: Method; targetBytes: number };

export type PdfCompressResult = {
  uri: string;
  name: string;
  sizeBytes: number;
  reachedTarget: boolean;
  noGain: boolean; // true = original was already smaller, so we kept it
};

function native() {
  if (!Native) throw new Error('This feature needs the full app build.');
  return Native;
}

export async function getPageCount(uri: string): Promise<number> {
  return (await native().pdfInfo(uriToPath(uri))).pages;
}

let counter = 0;

async function runOnce(
  input: string,
  outUri: string,
  method: Method,
  level: Level,
  onProgress: (p: number) => void,
  signal?: AbortSignal
): Promise<number> {
  const N = native();
  const id = `pdf_${Date.now()}_${counter++}`;
  const sub = N.addListener('onPdfProgress', (e) => {
    if (e.id === id) onProgress(e.progress);
  });
  const onAbort = () => N.cancelPdf(id);
  signal?.addEventListener('abort', onAbort);

  try {
    const inPath = uriToPath(input);
    const outPath = uriToPath(outUri);
    if (method === 'smart') {
      await N.compressPdf(inPath, outPath, SMART[level].quality, SMART[level].maxSide, id);
    } else {
      await N.rasterizePdf(inPath, outPath, SCAN[level].dpi, SCAN[level].quality, id);
    }
    const info = await FileSystem.getInfoAsync(outUri);
    return info.exists ? info.size ?? 0 : 0;
  } catch (e) {
    if (signal?.aborted) throw new Error('cancelled');
    throw new Error(e instanceof Error ? e.message : "Couldn't compress this PDF.");
  } finally {
    sub.remove();
    signal?.removeEventListener('abort', onAbort);
  }
}

async function fileSize(uri: string) {
  const info = await FileSystem.getInfoAsync(uri);
  return info.exists ? info.size ?? 0 : 0;
}

/** If our output isn't smaller, use a copy of the original instead */
async function keepSmaller(input: string, outUri: string, outSize: number, originalSize: number) {
  if (originalSize > 0 && outSize >= originalSize) {
    await FileSystem.deleteAsync(outUri, { idempotent: true });
    await FileSystem.copyAsync({ from: input, to: outUri });
    return { size: originalSize, noGain: true };
  }
  return { size: outSize, noGain: false };
}

export async function compressPdf(
  input: string,
  options: PdfCompressOptions,
  fileName: string,
  onProgress: (p: number) => void,
  signal?: AbortSignal
): Promise<PdfCompressResult> {
  const name = `${sanitizeFileName(fileName, 'compressed')}.pdf`;
  const uri = FileSystem.cacheDirectory + encodeURIComponent(name);
  await FileSystem.deleteAsync(uri, { idempotent: true });
  const originalSize = await fileSize(input);

  // One level
  if ('level' in options) {
    const size = await runOnce(input, uri, options.method, options.level, onProgress, signal);
    const k = await keepSmaller(input, uri, size, originalSize);
    return { uri, name, sizeBytes: k.size, reachedTarget: true, noGain: k.noGain };
  }

  // Already under the target: nothing to do
  if (originalSize > 0 && originalSize <= options.targetBytes) {
    await FileSystem.copyAsync({ from: input, to: uri });
    onProgress(1);
    return { uri, name, sizeBytes: originalSize, reachedTarget: true, noGain: true };
  }

  // Target size: best quality first, stop at the first one that fits
  let size = 0;
  for (let i = 0; i < LEVELS.length; i++) {
    size = await runOnce(input, uri, options.method, LEVELS[i], (p) => onProgress((i + p) / LEVELS.length), signal);
    if (size <= options.targetBytes) break;
  }
  onProgress(1);
  const k = await keepSmaller(input, uri, size, originalSize);
  return {
    uri,
    name,
    sizeBytes: k.size,
    reachedTarget: k.size <= options.targetBytes,
    noGain: k.noGain,
  };
}