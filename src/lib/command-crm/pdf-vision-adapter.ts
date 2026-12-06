import 'server-only';

/**
 * Reserved extension seam for an owner-approved vision provider. No paid API,
 * credentials, or network request is wired here. The default is deliberately
 * off; browser PDF text extraction and client-side Tesseract OCR remain the
 * only active paths.
 */
export const pdfVisionExtractionEnabled = process.env.COMMAND_PDF_AI_EXTRACT_ENABLED === 'true';

export type PdfVisionAdapterResult = { enabled: boolean; extractedText: null };

export async function extractPdfWithVisionAdapter(): Promise<PdfVisionAdapterResult> {
  return { enabled: pdfVisionExtractionEnabled, extractedText: null };
}
