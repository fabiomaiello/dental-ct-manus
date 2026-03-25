/**
 * Template (Exam Models) router
 * Extracted from routers.ts for maintainability.
 */
import { protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import * as db from "./db";
import { storagePut } from "./storage";
import { nanoid } from "nanoid";
import { extractTextFromDocument, detectMimeType } from "./documentExtractor";
import { invokeMedGemma } from "./medgemma";

export const templateRouter = router({
    list: protectedProcedure.query(async ({ ctx }) => {
      return db.getTemplatesByUser(ctx.user.id);
    }),

    getById: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        return db.getTemplateById(input.id);
      }),

    create: protectedProcedure
      .input(z.object({
        name: z.string().min(1),
        description: z.string().optional(),
        examType: z.enum([
          "panoramic", "periapical", "cbct_full", "cbct_segmented",
          "atm", "sinus", "implant_planning", "orthodontic", "endodontic", "other"
        ]).optional(),
        specialties: z.array(z.string()).optional(),
        anatomicalRegion: z.string().optional(),
        aiInstructions: z.string().optional(),
        checklist: z.array(z.string()).optional(),
        sampleReport: z.string().optional(),
        terminology: z.record(z.string(), z.string()).optional(),
        reportStructure: z.any().optional(),
        isPublic: z.boolean().optional(),
        // Visual template fields
        clinicName: z.string().optional(),
        clinicAddress: z.string().optional(),
        clinicPhone: z.string().optional(),
        clinicEmail: z.string().optional(),
        radiologistCro: z.string().optional(),
        radiologistName: z.string().optional(),
        footerText: z.string().optional(),
        themeColors: z.object({
          primary: z.string().optional(),
          secondary: z.string().optional(),
          accent: z.string().optional(),
        }).optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const id = await db.createTemplate({
          userId: ctx.user.id,
          name: input.name,
          description: input.description,
          examType: input.examType || "cbct_full",
          specialties: input.specialties,
          anatomicalRegion: input.anatomicalRegion,
          aiInstructions: input.aiInstructions,
          checklist: input.checklist,
          sampleReport: input.sampleReport,
          terminology: input.terminology,
          reportStructure: input.reportStructure,
          isPublic: input.isPublic ?? false,
          clinicName: input.clinicName,
          clinicAddress: input.clinicAddress,
          clinicPhone: input.clinicPhone,
          clinicEmail: input.clinicEmail,
          radiologistCro: input.radiologistCro,
          radiologistName: input.radiologistName,
          footerText: input.footerText,
          themeColors: input.themeColors,
        });
        return { id };
      }),

    update: protectedProcedure
      .input(z.object({
        id: z.number(),
        name: z.string().optional(),
        description: z.string().optional(),
        examType: z.enum([
          "panoramic", "periapical", "cbct_full", "cbct_segmented",
          "atm", "sinus", "implant_planning", "orthodontic", "endodontic", "other"
        ]).optional(),
        specialties: z.array(z.string()).optional(),
        anatomicalRegion: z.string().optional(),
        aiInstructions: z.string().optional(),
        checklist: z.array(z.string()).optional(),
        sampleReport: z.string().optional(),
        terminology: z.record(z.string(), z.string()).optional(),
        reportStructure: z.any().optional(),
        referenceImages: z.array(z.string()).optional(),
        isPublic: z.boolean().optional(),
        // Visual template fields
        clinicName: z.string().optional(),
        clinicAddress: z.string().optional(),
        clinicPhone: z.string().optional(),
        clinicEmail: z.string().optional(),
        radiologistCro: z.string().optional(),
        radiologistName: z.string().optional(),
        footerText: z.string().optional(),
        themeColors: z.object({
          primary: z.string().optional(),
          secondary: z.string().optional(),
          accent: z.string().optional(),
        }).optional(),
      }))
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        await db.updateTemplate(id, data);
        return { success: true };
      }),

    delete: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ input }) => {
        await db.deleteTemplate(input.id);
        return { success: true };
      }),

    // Upload logo da clínica
    uploadLogo: protectedProcedure
      .input(z.object({
        templateId: z.number(),
        imageData: z.string(), // base64
        filename: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        const buffer = Buffer.from(input.imageData, "base64");
        const ext = input.filename?.split(".").pop() || "png";
        const fileKey = `templates/${input.templateId}/logo_${nanoid(8)}.${ext}`;
        const contentType = ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/png";
        const { url } = await storagePut(fileKey, buffer, contentType);
        await db.updateTemplate(input.templateId, { logoUrl: url });
        return { url };
      }),

    // Upload PDF modelo visual (layout do template)
    uploadTemplatePdf: protectedProcedure
      .input(z.object({
        templateId: z.number(),
        fileData: z.string(), // base64
        filename: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        const buffer = Buffer.from(input.fileData, "base64");
        const fileKey = `templates/${input.templateId}/template_${nanoid(8)}.pdf`;
        const { url } = await storagePut(fileKey, buffer, "application/pdf");
        await db.updateTemplate(input.templateId, { templatePdfUrl: url });
        return { url };
      }),

    uploadReferenceImage: protectedProcedure
      .input(z.object({
        templateId: z.number(),
        imageData: z.string(),
        filename: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        const buffer = Buffer.from(input.imageData, "base64");
        const fileKey = `templates/${input.templateId}/ref_${nanoid(8)}.png`;
        const { url } = await storagePut(fileKey, buffer, "image/png");
        const template = await db.getTemplateById(input.templateId);
        const currentImages = (template?.referenceImages as string[]) || [];
        currentImages.push(url);
        await db.updateTemplate(input.templateId, { referenceImages: currentImages });
        return { url };
      }),

    // Upload a document (PDF/DOCX/TXT) to extract content as a report model
    uploadDocument: protectedProcedure
      .input(z.object({
        fileData: z.string(), // base64 encoded
        filename: z.string(),
        mimeType: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        const buffer = Buffer.from(input.fileData, "base64");
        const mime = input.mimeType || detectMimeType(input.filename);

        // Store original file in S3
        const fileKey = `template-docs/${nanoid(12)}/${input.filename}`;
        const { url: fileUrl } = await storagePut(fileKey, buffer, mime);

        // Extract text content
        const extracted = await extractTextFromDocument(buffer, input.filename, mime);

        return {
          fileUrl,
          text: extracted.text,
          sections: extracted.sections,
          metadata: extracted.metadata,
        };
      }),

    // Upload document and auto-populate template fields
    importFromDocument: protectedProcedure
      .input(z.object({
        fileData: z.string(), // base64 encoded
        filename: z.string(),
        mimeType: z.string().optional(),
      }))
      .mutation(async ({ input }) => {
        const buffer = Buffer.from(input.fileData, "base64");
        const mime = input.mimeType || detectMimeType(input.filename);

        // Store original file in S3
        const fileKey = `template-docs/${nanoid(12)}/${input.filename}`;
        const { url: fileUrl } = await storagePut(fileKey, buffer, mime);

        // Extract text content
        const extracted = await extractTextFromDocument(buffer, input.filename, mime);

        // Use AI to analyze the document and suggest template fields
        const analysisPrompt = `Analise este documento de laudo radiológico odontológico e extraia informações estruturadas para criar um modelo/template reutilizável.

TEXTO DO DOCUMENTO:
${extracted.text.substring(0, 8000)}

SEÇÕES IDENTIFICADAS:
${extracted.sections.map(s => `[${s.title}]: ${s.content.substring(0, 200)}...`).join("\n")}

Retorne um JSON com:
- suggestedName: nome sugerido para o modelo
- suggestedDescription: descrição do modelo
- suggestedExamType: tipo de exame (CBCT, panoramic, periapical, cephalometric, other)
- suggestedSpecialties: array de especialidades detectadas (implant, endodontics, periodontics, orthodontics, third_molar, pathology, general)
- suggestedChecklist: array de itens de checklist extraídos do documento
- suggestedReportStructure: estrutura do laudo com seções identificadas
- sampleReport: o texto completo do documento como modelo de referência
- suggestedAiInstructions: instruções para a IA baseadas no estilo do documento`;

        const aiResponse = await invokeMedGemma({
          messages: [
            { role: "system", content: "Você é um especialista em radiologia odontológica analisando modelos de laudo." },
            { role: "user", content: analysisPrompt },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "template_analysis",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  suggestedName: { type: "string" },
                  suggestedDescription: { type: "string" },
                  suggestedExamType: { type: "string" },
                  suggestedSpecialties: { type: "array", items: { type: "string" } },
                  suggestedChecklist: { type: "array", items: { type: "string" } },
                  suggestedReportStructure: { type: "array", items: { type: "object", properties: { section: { type: "string" }, description: { type: "string" } }, required: ["section", "description"] } },
                  sampleReport: { type: "string" },
                  suggestedAiInstructions: { type: "string" },
                },
                required: ["suggestedName", "suggestedDescription", "suggestedExamType", "suggestedSpecialties", "suggestedChecklist", "suggestedReportStructure", "sampleReport", "suggestedAiInstructions"],
              },
            },
          },
        });

        let suggestions: any;
        try {
          const content = aiResponse.choices[0]?.message?.content;
          const raw = typeof content === "string" ? content : JSON.stringify(content);
          const cleaned = raw.replace(/^```(?:json)?\s*/m, "").replace(/\s*```\s*$/m, "").trim();
          suggestions = JSON.parse(cleaned);
        } catch {
          suggestions = {
            suggestedName: input.filename.replace(/\.[^.]+$/, ""),
            suggestedDescription: "Modelo importado de documento",
            suggestedExamType: "other",
            suggestedSpecialties: ["general"],
            suggestedChecklist: [],
            suggestedReportStructure: extracted.sections.map(s => ({ section: s.title, description: s.content.substring(0, 100) })),
            sampleReport: extracted.text,
            suggestedAiInstructions: "Siga o formato e estilo do modelo de referência.",
          };
        }

        return {
          fileUrl,
          extracted: {
            text: extracted.text,
            sections: extracted.sections,
            metadata: extracted.metadata,
          },
          suggestions,
        };
      }),
  }),

});
