import { z } from 'zod';

export const DocumentTypeSchema = z.enum(['faktura', 'umowa', 'oferta', 'raport', 'inne']);

export const CustomProviderSchema = z.enum([
  'auto',
  'groq',
  'openai',
  'gemini',
  'anthropic',
  'openrouter',
  'mistral',
  'deepseek',
  'xai',
  'ollama',
  'lmstudio',
  'ollama-local',
]);

export type CustomProvider = z.infer<typeof CustomProviderSchema>;

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Wymagany format daty YYYY-MM-DD');

export const PdfInsightSchema = z
  .object({
    document: z
      .object({
        fileName: z.string().min(1),
        pages: z.number().int().positive(),
        language: z.string().regex(/^[a-z]{2}$/, 'Wymagany kod języka ISO 639-1'),
        type: DocumentTypeSchema,
        title: z.string().min(1).nullable(),
        date: IsoDateSchema.nullable(),
      })
      .strict(),
    summary: z.string().min(20),
    keyPoints: z.array(z.string().min(1)).min(1).max(7),
    entities: z
      .object({
        organizations: z.array(z.string().min(1)),
        people: z.array(z.string().min(1)),
      })
      .strict(),
    amounts: z.array(
      z
        .object({
          value: z.number().finite(),
          currency: z.string().regex(/^[A-Z]{3}$/, 'Wymagany kod waluty ISO 4217'),
          context: z.string().min(1),
        })
        .strict(),
    ),
    dates: z.array(
      z
        .object({
          date: IsoDateSchema,
          context: z.string().min(1),
        })
        .strict(),
    ),
    keywords: z.array(z.string().min(1)),
  })
  .strict();

export type PdfInsight = z.infer<typeof PdfInsightSchema>;

export const ProcessingMetaSchema = z
  .object({
    ocrPages: z.array(z.number().int().positive()),
    chunks: z.number().int().positive(),
    injectionDetected: z.boolean(),
  })
  .strict();

export type ProcessingMeta = z.infer<typeof ProcessingMetaSchema>;

export const AnalyzeResponseSchema = z
  .object({
    result: PdfInsightSchema,
    meta: ProcessingMetaSchema,
  })
  .strict();

export type AnalyzeResponse = z.infer<typeof AnalyzeResponseSchema>;

export const PageInputSchema = z
  .object({
    page: z.number().int().positive().max(200),
    text: z.string().max(60_000),
  })
  .strict();

export const OcrImageInputSchema = z
  .object({
    page: z.number().int().positive().max(200),
    dataUrl: z
      .string()
      .max(700_000)
      .regex(/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/, 'Nieprawidłowy format obrazu OCR'),
  })
  .strict();

export const AnalyzeRequestSchema = z
  .object({
    fileName: z.string().min(1).max(255),
    totalPages: z.number().int().positive().max(200),
    pages: z.array(PageInputSchema).min(1).max(200),
    ocrImages: z.array(OcrImageInputSchema).max(5).default([]),
  })
  .strict()
  .refine(
    (req) => req.pages.reduce((sum, p) => sum + p.text.length, 0) <= 250_000,
    'Łączna długość tekstu przekracza limit 250 000 znaków.',
  );

export type AnalyzeRequest = z.infer<typeof AnalyzeRequestSchema>;
