import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { AnalyzeRequest } from './schema';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_PDF_PAGES = 200;
const MAX_OCR_PAGES = 5;
const MIN_TEXT_CHARS_PER_PAGE = 20;

export async function validatePdfFile(file: File): Promise<ArrayBuffer> {
  if (file.size === 0) {
    throw new Error('Wybrany plik jest pusty.');
  }
  if (file.size > MAX_PDF_BYTES) {
    throw new Error('Plik przekracza maksymalny rozmiar 10 MB.');
  }
  const hasPdfExt = file.name.toLowerCase().endsWith('.pdf');
  const isPdfMime = file.type === '' || file.type === 'application/pdf';
  if (!hasPdfExt && !isPdfMime) {
    throw new Error('Dozwolone są wyłącznie pliki w formacie PDF.');
  }

  const buffer = await file.arrayBuffer();
  const headBytes = new Uint8Array(buffer.slice(0, 64));
  const headText = new TextDecoder('ascii').decode(headBytes);
  if (!headText.includes('%PDF-')) {
    throw new Error('Wybrany plik nie jest prawidłowym dokumentem PDF.');
  }
  return buffer;
}

async function renderPageToJpeg(page: pdfjsLib.PDFPageProxy): Promise<string | null> {
  const baseViewport = page.getViewport({ scale: 1 });
  const maxDim = Math.max(baseViewport.width, baseViewport.height);
  const minDim = Math.min(baseViewport.width, baseViewport.height);
  if (maxDim <= 0 || minDim <= 0) return null;

  let scale = 1.5;
  if (maxDim * scale > 1000) scale = 1000 / maxDim;
  if (minDim * scale < 64) scale = Math.max(scale, 64 / minDim);

  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(32, Math.round(viewport.width));
  canvas.height = Math.max(32, Math.round(viewport.height));

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvas, canvasContext: ctx, viewport }).promise;
  return canvas.toDataURL('image/jpeg', 0.78);
}

export async function extractPdfPayload(
  file: File,
  onProgress?: (message: string) => void,
): Promise<AnalyzeRequest> {
  onProgress?.('Sprawdzanie pliku PDF…');
  const buffer = await validatePdfFile(file);

  let doc: pdfjsLib.PDFDocumentProxy;
  try {
    doc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  } catch {
    throw new Error(
      'Nie udało się otworzyć pliku PDF. Sprawdź, czy dokument nie jest uszkodzony lub zaszyfrowany.',
    );
  }

  try {
    if (doc.numPages > MAX_PDF_PAGES) {
      throw new Error(`Dokument przekracza dopuszczalny limit ${String(MAX_PDF_PAGES)} stron.`);
    }

    const pages: AnalyzeRequest['pages'] = [];
    const ocrImages: AnalyzeRequest['ocrImages'] = [];
    let totalNonWhitespace = 0;

    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      onProgress?.(`Odczytywanie strony ${String(pageNum)} z ${String(doc.numPages)}…`);
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();

      let pageText = '';
      for (const item of content.items) {
        if ('str' in item) {
          pageText += item.str;
          pageText += item.hasEOL ? '\n' : ' ';
        }
      }

      const trimmed = pageText.trim();
      const nonWsLen = trimmed.replace(/\s+/g, '').length;
      totalNonWhitespace += nonWsLen;
      pages.push({ page: pageNum, text: trimmed });

      if (nonWsLen < MIN_TEXT_CHARS_PER_PAGE && ocrImages.length < MAX_OCR_PAGES) {
        onProgress?.(`Przygotowanie skanu strony ${String(pageNum)} do OCR…`);
        const dataUrl = await renderPageToJpeg(page);
        if (dataUrl) {
          ocrImages.push({ page: pageNum, dataUrl });
        }
      }
    }

    if (totalNonWhitespace < MIN_TEXT_CHARS_PER_PAGE && ocrImages.length === 0) {
      throw new Error('Nie udało się odczytać treści z dokumentu PDF.');
    }

    return {
      fileName: file.name,
      totalPages: doc.numPages,
      pages,
      ocrImages,
    };
  } finally {
    await doc.destroy();
  }
}
