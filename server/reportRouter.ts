/**
 * Report router — generation, PDF/DOCX export, AI correction
 * Extracted from routers.ts for maintainability.
 */
import { protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import * as db from "./db";
import { invokeMedGemma } from "./medgemma";
import { storagePut } from "./storage";
import { nanoid } from "nanoid";
import { reports as reportsTable } from "../drizzle/schema";
import { eq } from "drizzle-orm";

export const reportRouter = router({
    getByStudy: protectedProcedure
      .input(z.object({ studyId: z.number() }))
      .query(async ({ input }) => {
        return db.getReportByStudy(input.studyId);
      }),

    generate: protectedProcedure
      .input(z.object({
        studyId: z.number(),
        templateId: z.number().optional(),
        examPurpose: z.string().optional(),
        sessionId: z.number().optional(),
        sampleReportText: z.string().optional(), // Texto de laudo descritivo modelo para IA copiar estilo
      }))
      .mutation(async ({ ctx, input }) => {
        const study = await db.getStudyById(input.studyId);
        if (!study) throw new Error("Estudo não encontrado");

        const studyFindings = await db.getFindingsByStudy(input.studyId);
        const studyMeasurements = await db.getMeasurementsByStudy(input.studyId);

        let templateContext = "";
        const tplId = input.templateId || study.templateId;
        if (tplId) {
          const template = await db.getTemplateById(tplId);
          if (template) {
            templateContext = `\n\nMODELO DE EXAME: ${template.name}`;
            if (template.sampleReport) {
              templateContext += `\n\nEXEMPLO DE LAUDO DE REFERÊNCIA:\n${template.sampleReport}`;
            }
            if (template.reportStructure) {
              templateContext += `\n\nESTRUTURA DO LAUDO:\n${JSON.stringify(template.reportStructure)}`;
            }
            if (template.aiInstructions) {
              templateContext += `\n\nINSTRUÇÕES ESPECÍFICAS:\n${template.aiInstructions}`;
            }
            if (template.checklist && Array.isArray(template.checklist)) {
              templateContext += `\n\nCHECKLIST:\n${(template.checklist as string[]).map((item, i) => `${i + 1}. ${item}`).join("\n")}`;
            }
            if (template.terminology && typeof template.terminology === "object") {
              const terms = template.terminology as Record<string, string>;
              templateContext += `\n\nTERMINOLOGIA:\n${Object.entries(terms).map(([k, v]) => `- ${k}: ${v}`).join("\n")}`;
            }
          }
        }

        // Add sample report text if provided (user uploaded a reference report)
        let sampleReportContext = "";
        if (input.sampleReportText) {
          sampleReportContext = `\n\nLAUDO DESCRITIVO DE REFER\u00caNCIA (COPIE O ESTILO, FORMATO E TERMINOLOGIA DESTE MODELO):\n${input.sampleReportText.substring(0, 10000)}`;
        }

        const purposeLabel: Record<string, string> = {
          implant: "Planejamento de Implantes",
          endodontics: "Avaliação Endodôntica",
          periodontics: "Avaliação Periodontal",
          orthodontics: "Planejamento Ortodôntico",
          third_molar: "Avaliação de Terceiros Molares",
          pathology: "Investigação de Patologia",
          general: "Avaliação Geral",
        };

        const prompt = `Você é um radiologista especializado em radiologia odontológica. Gere um laudo radiológico completo e profissional.

MOTIVO DO EXAME: ${purposeLabel[input.examPurpose || "general"] || "Avaliação Geral"}

DADOS DO PACIENTE:
- Nome: ${study.patientName || "Não informado"}
- ID: ${study.patientId || "Não informado"}
- Data de Nascimento: ${study.patientBirthDate || "Não informado"}
- Sexo: ${study.patientSex || "Não informado"}
- Data do Exame: ${study.studyDate || "Não informado"}
- Descrição: ${study.studyDescription || "TC Odontológica"}
- Instituição: ${study.institutionName || "Não informado"}
- Médico Solicitante: ${study.referringPhysician || "Não informado"}

ACHADOS DA IA (${studyFindings.length}):
${studyFindings.map((f, i) => `${i + 1}. [${f.category}] ${f.description} - Local: ${f.location} - Severidade: ${f.severity} - Confiança: ${(f.confidence ?? 0) * 100}%`).join("\n")}

MEDIÇÕES (${studyMeasurements.length}):
${studyMeasurements.map((m, i) => `${i + 1}. ${m.label || m.type}: ${m.value} ${m.unit || ""} - Plano: ${m.plane || "N/A"}`).join("\n")}${templateContext}${sampleReportContext}

Gere um laudo completo em JSON com: cabeçalho, técnica, achados por região, medições, impressão diagnóstica, conclusão, recomendações e texto completo.${input.sampleReportText ? " IMPORTANTE: Siga rigorosamente o estilo, formato, terminologia e estrutura do laudo descritivo de refer\u00eancia fornecido." : ""}`;

        const response = await invokeMedGemma({
          messages: [
            { role: "system", content: "Você é um radiologista odontológico experiente gerando laudos profissionais." },
            { role: "user", content: prompt },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "dental_report",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  header: {
                    type: "object",
                    properties: {
                      patientName: { type: "string" },
                      patientId: { type: "string" },
                      examDate: { type: "string" },
                      examType: { type: "string" },
                      institution: { type: "string" },
                      requestingPhysician: { type: "string" },
                    },
                    required: ["patientName", "patientId", "examDate", "examType", "institution", "requestingPhysician"],
                  },
                  technique: { type: "string" },
                  findingsByRegion: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        region: { type: "string" },
                        findings: { type: "string" },
                      },
                      required: ["region", "findings"],
                    },
                  },
                  measurements: { type: "string" },
                  diagnosticImpression: { type: "string" },
                  conclusion: { type: "string" },
                  recommendations: { type: "string" },
                  fullText: { type: "string" },
                },
                required: ["header", "technique", "findingsByRegion", "measurements", "diagnosticImpression", "conclusion", "recommendations", "fullText"],
              },
            },
          },
        });

        const reportText = typeof response.choices[0]?.message?.content === "string"
          ? response.choices[0].message.content
          : JSON.stringify(response.choices[0]?.message?.content);

        let reportData: any;
        try {
          const cleanedReport = reportText.replace(/^```(?:json)?\s*/m, "").replace(/\s*```\s*$/m, "").trim();
          reportData = JSON.parse(cleanedReport);
        } catch {
          const jsonMatchReport = reportText.match(/\{[\s\S]*\}/);
          try { reportData = jsonMatchReport ? JSON.parse(jsonMatchReport[0]) : { fullText: reportText }; }
          catch { reportData = { fullText: reportText }; }
        }

        const reportId = await db.createReport({
          studyId: input.studyId,
          userId: ctx.user.id,
          sessionId: input.sessionId,
          content: reportData,
          fullText: reportData.fullText || reportText,
          aiAnalysis: reportText,
          status: "draft",
        });

        return { id: reportId, report: reportData };
      }),

    // Regenerate report with a sample report style
    regenerateWithStyle: protectedProcedure
      .input(z.object({
        studyId: z.number(),
        sampleReportText: z.string(),
        templateId: z.number().optional(),
        examPurpose: z.string().optional(),
        sessionId: z.number().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        console.log(`[Report] Regenerating report for study ${input.studyId} with sample report style (${input.sampleReportText.length} chars)`);
        const study = await db.getStudyById(input.studyId);
        if (!study) throw new Error("Estudo n\u00e3o encontrado");

        const studyFindings = await db.getFindingsByStudy(input.studyId);
        const studyMeasurements = await db.getMeasurementsByStudy(input.studyId);

        let templateContext = "";
        const tplId = input.templateId || study.templateId;
        if (tplId) {
          const template = await db.getTemplateById(tplId);
          if (template) {
            templateContext = `\n\nMODELO DE EXAME: ${template.name}`;
            if (template.aiInstructions) {
              templateContext += `\n\nINSTRU\u00c7\u00d5ES ESPEC\u00cdFICAS:\n${template.aiInstructions}`;
            }
          }
        }

        const purposeLabel: Record<string, string> = {
          implant: "Planejamento de Implantes",
          endodontics: "Avalia\u00e7\u00e3o Endod\u00f4ntica",
          periodontics: "Avalia\u00e7\u00e3o Periodontal",
          orthodontics: "Planejamento Ortod\u00f4ntico",
          third_molar: "Avalia\u00e7\u00e3o de Terceiros Molares",
          pathology: "Investiga\u00e7\u00e3o de Patologia",
          general: "Avalia\u00e7\u00e3o Geral",
        };

        const prompt = `Voc\u00ea \u00e9 um radiologista especializado em radiologia odontol\u00f3gica. Regenere o laudo radiol\u00f3gico SEGUINDO RIGOROSAMENTE o estilo, formato, terminologia e estrutura do LAUDO DESCRITIVO DE REFER\u00caNCIA fornecido abaixo.

LAUDO DESCRITIVO DE REFER\u00caNCIA (COPIE ESTE ESTILO):
${input.sampleReportText.substring(0, 10000)}

MOTIVO DO EXAME: ${purposeLabel[input.examPurpose || "general"] || "Avalia\u00e7\u00e3o Geral"}

DADOS DO PACIENTE:
- Nome: ${study.patientName || "N\u00e3o informado"}
- ID: ${study.patientId || "N\u00e3o informado"}
- Data do Exame: ${study.studyDate || "N\u00e3o informado"}
- Institui\u00e7\u00e3o: ${study.institutionName || "N\u00e3o informado"}
- M\u00e9dico Solicitante: ${study.referringPhysician || "N\u00e3o informado"}

ACHADOS DA IA (${studyFindings.length}):
${studyFindings.map((f, i) => `${i + 1}. [${f.category}] ${f.description} - Local: ${f.location} - Severidade: ${f.severity}`).join("\n")}

MEDI\u00c7\u00d5ES (${studyMeasurements.length}):
${studyMeasurements.map((m, i) => `${i + 1}. ${m.label || m.type}: ${m.value} ${m.unit || ""}`).join("\n")}${templateContext}

Gere o laudo completo em JSON seguindo o MESMO ESTILO do laudo de refer\u00eancia. Mantenha a mesma estrutura de se\u00e7\u00f5es, terminologia e n\u00edvel de detalhe.`;

        const response = await invokeMedGemma({
          messages: [
            { role: "system", content: "Voc\u00ea \u00e9 um radiologista odontol\u00f3gico experiente. Gere laudos profissionais seguindo rigorosamente o estilo do modelo de refer\u00eancia fornecido." },
            { role: "user", content: prompt },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "dental_report",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  header: {
                    type: "object",
                    properties: {
                      patientName: { type: "string" },
                      patientId: { type: "string" },
                      examDate: { type: "string" },
                      examType: { type: "string" },
                      institution: { type: "string" },
                      requestingPhysician: { type: "string" },
                    },
                    required: ["patientName", "patientId", "examDate", "examType", "institution", "requestingPhysician"],
                  },
                  technique: { type: "string" },
                  findingsByRegion: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        region: { type: "string" },
                        findings: { type: "string" },
                      },
                      required: ["region", "findings"],
                    },
                  },
                  measurements: { type: "string" },
                  diagnosticImpression: { type: "string" },
                  conclusion: { type: "string" },
                  recommendations: { type: "string" },
                  fullText: { type: "string" },
                },
                required: ["header", "technique", "findingsByRegion", "measurements", "diagnosticImpression", "conclusion", "recommendations", "fullText"],
              },
            },
          },
        });

        const reportText = typeof response.choices[0]?.message?.content === "string"
          ? response.choices[0].message.content
          : JSON.stringify(response.choices[0]?.message?.content);

        let reportData: any;
        try {
          const cleanedReport = reportText.replace(/^```(?:json)?\s*/m, "").replace(/\s*```\s*$/m, "").trim();
          reportData = JSON.parse(cleanedReport);
        } catch {
          const jsonMatchReport = reportText.match(/\{[\s\S]*\}/);
          try { reportData = jsonMatchReport ? JSON.parse(jsonMatchReport[0]) : { fullText: reportText }; }
          catch { reportData = { fullText: reportText }; }
        }

        const reportId = await db.createReport({
          studyId: input.studyId,
          userId: ctx.user.id,
          sessionId: input.sessionId,
          content: reportData,
          fullText: reportData.fullText || reportText,
          aiAnalysis: reportText,
          status: "draft",
        });

        return { id: reportId, report: reportData };
      }),

    update: protectedProcedure
      .input(z.object({
        id: z.number(),
        fullText: z.string().optional(),
        conclusion: z.string().optional(),
        status: z.enum(["draft", "pending_review", "approved", "rejected"]).optional(),
        content: z.any().optional(),
      }))
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        await db.updateReport(id, data);
        return { success: true };
      }),

    generatePdf: protectedProcedure
      .input(z.object({ reportId: z.number() }))
      .mutation(async ({ input }) => {
        const dbInst = await db.getDb();
        if (!dbInst) throw new Error("Database not available");
        const reportResult = await dbInst
          .select().from(reportsTable)
          .where(eq(reportsTable.id, input.reportId))
          .limit(1);
        
        const report = reportResult[0];
        if (!report) throw new Error("Laudo não encontrado");

        const study = await db.getStudyById(report.studyId);
        const content = report.content as any;

        // Load template visual data if available
        let template: any = null;
        if (study?.templateId) {
          template = await db.getTemplateById(study.templateId);
        }

        const PDFDocument = (await import("pdfkit")).default;
        const doc = new PDFDocument({ size: "A4", margin: 50 });
        const chunks: Buffer[] = [];
        doc.on("data", (chunk: Buffer) => chunks.push(chunk));

        const clinicName = template?.clinicName || "";
        const radiologistName = template?.radiologistName || "";
        const radiologistCro = template?.radiologistCro || "";

        // Calculate patient age
        let ageStr = "";
        if (study?.patientBirthDate) {
          try {
            const birthStr = study.patientBirthDate;
            let birthDate: Date;
            if (/^\d{8}$/.test(birthStr)) {
              birthDate = new Date(`${birthStr.slice(0,4)}-${birthStr.slice(4,6)}-${birthStr.slice(6,8)}`);
            } else {
              birthDate = new Date(birthStr.replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3"));
            }
            if (!isNaN(birthDate.getTime())) {
              const now = new Date();
              let ageYears = now.getFullYear() - birthDate.getFullYear();
              let ageMonths = now.getMonth() - birthDate.getMonth();
              if (ageMonths < 0) { ageYears--; ageMonths += 12; }
              ageStr = `${ageYears}a ${ageMonths}m`;
            }
          } catch { /* skip */ }
        }

        // Format study date
        let dateStr = "";
        if (study?.studyDate) {
          const sd = study.studyDate;
          if (/^\d{8}$/.test(sd)) {
            dateStr = `${sd.slice(6,8)}/${sd.slice(4,6)}/${sd.slice(0,4)}`;
          } else {
            dateStr = sd;
          }
        }
        if (!dateStr) dateStr = new Date().toLocaleDateString("pt-BR");

        // === HEADER - CORC Laudo Descritivo Style ===
        // Logo top-right
        let logoBuffer: Buffer | null = null;
        if (template?.logoUrl) {
          try {
            const logoResp = await fetch(template.logoUrl);
            if (logoResp.ok) {
              logoBuffer = Buffer.from(await logoResp.arrayBuffer());
            }
          } catch { /* skip */ }
        }

        if (logoBuffer) {
          try {
            doc.image(logoBuffer, 430, 30, { width: 110, height: 60, fit: [110, 60] });
          } catch { /* skip */ }
        }

        // Title
        doc.fontSize(14).font("Helvetica-Bold")
          .text("TOMOGRAFIA COMPUTADORIZADA VOLUMÉTRICA TRIDIMENSIONAL", 50, 40, { width: 370 });

        // Horizontal line
        doc.y = 95;
        doc.moveTo(50, doc.y).lineTo(545, doc.y).stroke();
        doc.moveDown(0.5);

        // Patient info block - 2 columns
        const infoY = doc.y;
        doc.fontSize(10).font("Helvetica");
        doc.text("Paciente:", 55, infoY, { continued: true }).font("Helvetica-Bold")
          .text(`  ${study?.patientName || content?.header?.patientName || "N/I"}`);

        doc.font("Helvetica").text("Indicação:", 55, doc.y + 2, { continued: true }).font("Helvetica-Bold")
          .text(`  ${study?.referringPhysician || content?.header?.requestingPhysician || "N/I"}`);

        // Right column
        doc.font("Helvetica").text(`Data: ${dateStr}`, 380, infoY);
        if (ageStr) {
          doc.text(`Idade: ${ageStr}`, 380, doc.y + 2);
        }

        doc.y = Math.max(doc.y, infoY + 40);
        doc.moveDown(1.5);

        // === MAIN TITLE ===
        doc.fontSize(12).font("Helvetica-Bold")
          .text("TOMOGRAFIA COMPUTADORIZADA POR FEIXE CÔNICO", { align: "center" });
        doc.moveDown(1);

        // === METODOLOGIA EMPREGADA PARA O EXAME ===
        doc.fontSize(11).font("Helvetica-Bold").text("METODOLOGIA EMPREGADA PARA O EXAME:", 50);
        doc.moveDown(0.5);
        doc.fontSize(10).font("Helvetica");

        const methodology = content?.technique || [
          "-Exame realizado em tomógrafo computadorizado volumétrico de feixe cônico (CONE BEAM).",
          "- Imagens parassagitais obtidas em tamanho real (1:1) e espaçamento entre os cortes de 1,0 mm ecom escala lateral em milímetros.",
          "-Reconstrução das imagens axiais em cortes parassagitais e panorâmico.",
          "-Reconstrução tridimensional utilizando a técnica de renderização volumétrica. As imagens são ilustrativas, não devendo ser utilizadas para fazer medições.",
        ].join("\n\n");
        doc.text(methodology, 50, doc.y, { width: 495 });
        doc.moveDown(1);

        // === DESCRIÇÃO DO EXAME ===
        doc.fontSize(11).font("Helvetica-Bold").text("DESCRIÇÃO DO EXAME:", 50);
        doc.moveDown(0.3);
        doc.fontSize(10).font("Helvetica")
          .text("Prezado (a) Dr.(a), o exame tomográfico revela imagens compatíveis com a seguinte legenda:", 50, doc.y, { width: 495 });
        doc.moveDown(1);

        // === ALTERAÇÕES E OUTROS ACHADOS ===
        doc.fontSize(11).font("Helvetica-Bold").text("ALTERAÇÕES E OUTROS ACHADOS", 50);
        doc.moveDown(0.5);
        doc.fontSize(10).font("Helvetica");

        // Missing teeth
        const missingTeeth = content?.missingTeeth || content?.findingsByRegion?.find((r: any) =>
          r.region?.toLowerCase().includes("ausente") || r.findings?.toLowerCase().includes("ausência")
        )?.findings || "";
        if (missingTeeth) {
          // Red square icon
          doc.save();
          doc.rect(55, doc.y + 2, 8, 8).fill("#ff0000");
          doc.restore();
          doc.fillColor("#000000").text(`  Ausência(s) do(s) dente(s): ${missingTeeth}`, 68, doc.y, { width: 475 });
          doc.moveDown(0.3);
        }

        // Measurements note
        doc.save();
        doc.rect(55, doc.y + 2, 8, 8).fillAndStroke("#ffffff", "#000000");
        doc.restore();
        doc.fillColor("#000000").text("  Medidas: em milímetros.", 68, doc.y, { width: 475 });
        doc.moveDown(1);

        // === FINDINGS BY REGION ===
        if (content?.findingsByRegion && Array.isArray(content.findingsByRegion)) {
          for (const region of content.findingsByRegion) {
            if (region.region?.toLowerCase().includes("ausente")) continue;
            doc.fontSize(10).font("Helvetica").text(region.findings, 50, doc.y, { width: 495 });
            doc.moveDown(0.5);
          }
        }

        // === CONCLUSÃO ===
        doc.moveDown(0.5);
        doc.fontSize(11).font("Helvetica-Bold").text("CONCLUSÃO:", 50);
        doc.moveDown(0.3);
        doc.fontSize(10).font("Helvetica");
        if (content?.conclusion) {
          doc.text(content.conclusion, 50, doc.y, { width: 495 });
        }
        if (content?.diagnosticImpression) {
          doc.moveDown(0.3);
          doc.text(content.diagnosticImpression, 50, doc.y, { width: 495 });
        }
        doc.moveDown(1);

        // === FOOTNOTES ===
        doc.moveTo(50, doc.y).lineTo(200, doc.y).stroke();
        doc.moveDown(0.3);
        doc.fontSize(8).font("Helvetica")
          .text("Avalie as mensurações ósseas obtidas. As linhas utilizadas nas medidas não sugerem, em hipótese alguma, trajetória de inserção cirúrgica ou protética, representando apenas as dimensões ósseas alveolares.", 55, doc.y, { width: 490 });
        doc.moveDown(0.3);
        doc.text("Indicamos avaliação periodontal dos dentes presentes.", 70, doc.y, { width: 475 });
        doc.moveDown(0.3);
        doc.text("É importante salientar que o exame tomográfico é complementar, sendo essencial aliá-lo a um bom exame clínico para estabelecer o correto plano de tratamento.", 70, doc.y, { width: 475 });
        doc.moveDown(0.5);

        // Observation
        doc.fontSize(9).font("Helvetica-Oblique")
          .text("Observação: Exame documentado em três folhas.", 55, doc.y, { width: 490 });
        doc.moveDown(1.5);

        // Disclaimer
        doc.fontSize(9).font("Helvetica")
          .text('"O exame tomográfico é um diagnóstico de probabilidade devendo ser confrontado com os dados clínicos. Somente o profissional da saúde tem condições de interpretar este exame."', 50, doc.y, { width: 495 });
        doc.moveDown(2);

        // === SIGNATURE ===
        if (radiologistName) {
          doc.fontSize(10).font("Helvetica")
            .text(radiologistName, { align: "center" });
          doc.text(`Radiologista – ${radiologistCro ? `CROSP ${radiologistCro}` : "CRO ________________"}`, { align: "center" });
        } else {
          doc.fontSize(10).font("Helvetica")
            .text("________________________________", { align: "center" });
          doc.text("Radiologista – CRO ________________", { align: "center" });
        }

        // === PAGE 2 HEADER (if needed) ===
        // Check if content overflows - PDFKit handles page breaks automatically

        doc.end();

        const pdfBuffer = await new Promise<Buffer>((resolve) => {
          doc.on("end", () => resolve(Buffer.concat(chunks)));
        });

        const pdfKey = `reports/${input.reportId}/laudo_${nanoid(8)}.pdf`;
        const { url: pdfUrl } = await storagePut(pdfKey, pdfBuffer, "application/pdf");
        await db.updateReport(input.reportId, { pdfUrl });
        return { pdfUrl };
      }),

    generateTemplatePdf: protectedProcedure
      .input(z.object({
        studyId: z.number(),
        templateId: z.number().optional(),
        captures: z.object({
          axial: z.string().optional(),
          coronal: z.string().optional(),
          sagittal: z.string().optional(),
          threeD: z.string().optional(),
          threeDOclusal: z.string().optional(),
          sliceImages: z.array(z.string()).optional(),
          panoramic: z.string().optional(),
          axialWithCurve: z.string().optional(),
          boneMeasurements: z.array(z.object({
            sliceIndex: z.number(),
            height: z.number(),
            width: z.number(),
          })).optional(),
          hasCurve: z.boolean().optional(),
          windowWidth: z.number().optional(),
          windowLevel: z.number().optional(),
          totalSlices: z.number().optional(),
          axialSlices: z.array(z.string()).optional(),
          sliceSpacing: z.number().optional(),
        }).optional(),
      }))
      .mutation(async ({ input }) => {
        const study = await db.getStudyById(input.studyId);
        if (!study) throw new Error("Estudo não encontrado");

        let template: any = null;
        const tplId = input.templateId || study.templateId;
        if (tplId) {
          template = await db.getTemplateById(tplId);
        }

        const PDFDocument = (await import("pdfkit")).default;
        const doc = new PDFDocument({ size: "A4", margin: 0 });
        const chunks: Buffer[] = [];
        doc.on("data", (chunk: Buffer) => chunks.push(chunk));

        const pageW = 595.28;
        const pageH = 841.89;

        const base64ToBuffer = (dataUri: string): Buffer | null => {
          try {
            if (!dataUri) return null;
            if (dataUri.startsWith("data:")) {
              const base64Data = dataUri.split(",")[1];
              if (!base64Data) return null;
              return Buffer.from(base64Data, "base64");
            }
            return null;
          } catch { return null; }
        };

        const urlToBuffer = async (url: string): Promise<Buffer | null> => {
          try {
            if (!url) return null;
            const resp = await fetch(url);
            if (!resp.ok) return null;
            return Buffer.from(await resp.arrayBuffer());
          } catch { return null; }
        };

        const captures = input.captures || {};
        const sliceUrls = (study.sliceUrls as string[]) || [];
        const totalSlicesCount = captures.totalSlices || sliceUrls.length;
        const sliceSpacing = captures.sliceSpacing || 1.0;

        // Download slice images
        let sliceImageBuffers: (Buffer | null)[] = [];
        if (captures.sliceImages && captures.sliceImages.length > 0) {
          sliceImageBuffers = captures.sliceImages.map(s => base64ToBuffer(s));
        } else if (captures.axialSlices && captures.axialSlices.length > 0) {
          sliceImageBuffers = await Promise.all(captures.axialSlices.map(url => urlToBuffer(url)));
        } else if (sliceUrls.length > 0) {
          const maxSlices = Math.min(30, sliceUrls.length);
          const step = Math.max(1, Math.floor(sliceUrls.length / maxSlices));
          const selectedUrls = [];
          for (let i = 0; i < sliceUrls.length && selectedUrls.length < maxSlices; i += step) {
            selectedUrls.push(sliceUrls[i]);
          }
          sliceImageBuffers = await Promise.all(selectedUrls.map(url => urlToBuffer(url)));
        }

        // Get axial reference image
        let axialRefBuffer: Buffer | null = null;
        if (captures.axial) {
          axialRefBuffer = base64ToBuffer(captures.axial);
        } else if (sliceUrls.length > 0) {
          const midIdx = Math.floor(sliceUrls.length / 2);
          axialRefBuffer = await urlToBuffer(sliceUrls[midIdx]);
        }

        // Preload logo
        let logoBuffer: Buffer | null = null;
        if (template?.logoUrl) {
          try {
            const logoResp = await fetch(template.logoUrl);
            if (logoResp.ok) {
              logoBuffer = Buffer.from(await logoResp.arrayBuffer());
            }
          } catch { /* continue without logo */ }

        // Preload template PDF pages as PNG backgrounds.
        // When the clinic uploads a visual template PDF (templatePdfUrl), we render each
        // page as a high-res PNG and use it as the background of every generated page,
        // preserving the clinic's logo, header, colours and layout.
        const templatePageBackgrounds: Buffer[] = [];
        if (template?.templatePdfUrl) {
          try {
            const tplResp = await fetch(template.templatePdfUrl);
            if (tplResp.ok) {
              const tplPdfBuf = Buffer.from(await tplResp.arrayBuffer());
              const sharp = (await import("sharp")).default;
              for (let page = 0; page < 3; page++) {
                try {
                  const pagePng = await sharp(tplPdfBuf, { pages: 1, page, density: 150 })
                    .resize(Math.round(pageW), Math.round(pageH), { fit: "fill" })
                    .png()
                    .toBuffer();
                  templatePageBackgrounds.push(pagePng);
                } catch { break; } // page doesn't exist — stop
              }
            }
          } catch { /* continue without template backgrounds */ }
        }

        // Helper: draw template page as full-bleed background, then add a dark
        // semi-transparent strip at the top so our white header text stays legible.
        const drawTemplateBg = (pageIndex: number) => {
          const bg = templatePageBackgrounds[pageIndex]
            ?? templatePageBackgrounds[templatePageBackgrounds.length - 1];
          if (!bg) return;
          try {
            doc.image(bg, 0, 0, { width: pageW, height: pageH });
            doc.rect(0, 0, pageW, 105).fillOpacity(0.6).fill("#000000").fillOpacity(1);
          } catch { /* skip */ }
        };
        const hasTemplateBg = templatePageBackgrounds.length > 0;
        }

        // Calculate patient age
        let ageStr = "";
        if (study.patientBirthDate) {
          try {
            const birthStr = study.patientBirthDate;
            let birthDate: Date;
            if (/^\d{8}$/.test(birthStr)) {
              birthDate = new Date(`${birthStr.slice(0,4)}-${birthStr.slice(4,6)}-${birthStr.slice(6,8)}`);
            } else {
              birthDate = new Date(birthStr.replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3"));
            }
            if (!isNaN(birthDate.getTime())) {
              const now = new Date();
              let ageYears = now.getFullYear() - birthDate.getFullYear();
              let ageMonths = now.getMonth() - birthDate.getMonth();
              if (ageMonths < 0) { ageYears--; ageMonths += 12; }
              ageStr = `${ageYears}a ${ageMonths}m`;
            } else {
              ageStr = birthStr;
            }
          } catch { ageStr = study.patientBirthDate; }
        }

        // Format study date
        let dateStr = "";
        if (study.studyDate) {
          const sd = study.studyDate;
          if (/^\d{8}$/.test(sd)) {
            dateStr = `${sd.slice(6,8)}/${sd.slice(4,6)}/${sd.slice(0,4)}`;
          } else {
            dateStr = sd;
          }
        }
        if (!dateStr) dateStr = new Date().toLocaleDateString("pt-BR");

        const indicacao = study.referringPhysician || "";
        const clinicName = template?.clinicName || "";

        // === DRAW HEADER - CORC style ===
        const drawHeader = (compact = false) => {
          const hY = compact ? 8 : 12;
          const logoSize = compact ? 55 : 70;
          let textStartX = 15;

          // Title centered at top
          doc.fillColor("#ffffff").fontSize(compact ? 9 : 11).font("Helvetica-Bold")
            .text("TOMOGRAFIA COMPUTADORIZADA DE FEIXE CONICO", 0, hY, { align: "center", width: pageW });

          const dataY = hY + (compact ? 14 : 18);

          // Logo on left
          if (logoBuffer) {
            try {
              doc.image(logoBuffer, 12, dataY, { width: logoSize, height: logoSize });
              textStartX = 12 + logoSize + 10;
            } catch { /* skip */ }
          }

          // Patient info
          doc.fillColor("#999999").fontSize(7).font("Helvetica").text("Paciente", textStartX, dataY);
          doc.fillColor("#ffffff").fontSize(compact ? 10 : 13).font("Helvetica-Bold")
            .text(study.patientName || "N/I", textStartX, dataY + 10, { width: 280 });

          const nameH = compact ? 22 : 28;
          doc.fillColor("#999999").fontSize(7).font("Helvetica").text("Indicação", textStartX, dataY + nameH);
          doc.fillColor("#ffffff").fontSize(compact ? 9 : 11).font("Helvetica-Bold")
            .text(indicacao || "N/I", textStartX, dataY + nameH + 10, { width: 280 });

          // Right column: Idade + Data
          const rX = pageW - 150;
          doc.fillColor("#999999").fontSize(7).font("Helvetica").text("Idade", rX, dataY);
          doc.fillColor("#ffffff").fontSize(compact ? 11 : 14).font("Helvetica-Bold")
            .text(ageStr || "N/I", rX, dataY + 10);

          doc.fillColor("#999999").fontSize(7).font("Helvetica").text("Data atendimento", rX, dataY + nameH);
          doc.fillColor("#ffffff").fontSize(compact ? 11 : 14).font("Helvetica-Bold")
            .text(dateStr, rX, dataY + nameH + 10);

          return dataY + logoSize + 5;
        };

        // ===== PAGE 1: CORC style - Title + 2 large 3D images (Frontal + Oclusal) =====
        doc.rect(0, 0, pageW, pageH).fill("#000000");
        if (hasTemplateBg) drawTemplateBg(0);
        const headerEndY = drawHeader(false);

        // 3D FRONTAL - large centered image
        const img1Y = headerEndY + 20;
        const imgCenterX = pageW * 0.15;
        const imgLargeW = pageW * 0.7;
        const imgLargeH = (pageH - headerEndY - 60) / 2 - 20;

        doc.fillColor("#ffffff").fontSize(10).font("Helvetica-Bold")
          .text("3D FRONTAL", 0, img1Y - 2, { align: "center", width: pageW });

        const frontalBuf = captures?.threeD ? base64ToBuffer(captures.threeD) : null;
        if (frontalBuf) {
          try {
            doc.image(frontalBuf, imgCenterX, img1Y + 12, {
              width: imgLargeW, height: imgLargeH, fit: [imgLargeW, imgLargeH],
            });
          } catch { /* skip */ }
        } else if (axialRefBuffer) {
          try {
            doc.image(axialRefBuffer, imgCenterX, img1Y + 12, {
              width: imgLargeW, height: imgLargeH, fit: [imgLargeW, imgLargeH],
            });
          } catch { /* skip */ }
        }

        // 3D OCLUSAL - large centered image
        const img2Y = img1Y + imgLargeH + 40;
        doc.fillColor("#ffffff").fontSize(10).font("Helvetica-Bold")
          .text("3D OCLUSAL", 0, img2Y - 2, { align: "center", width: pageW });

        const oclusalbuf = captures?.threeDOclusal ? base64ToBuffer(captures.threeDOclusal) : null;
        if (oclusalbuf) {
          try {
            doc.image(oclusalbuf, imgCenterX, img2Y + 12, {
              width: imgLargeW, height: imgLargeH, fit: [imgLargeW, imgLargeH],
            });
          } catch { /* skip */ }
        } else if (captures?.axial) {
          const axBuf = base64ToBuffer(captures.axial);
          if (axBuf) {
            try {
              doc.image(axBuf, imgCenterX, img2Y + 12, {
                width: imgLargeW, height: imgLargeH, fit: [imgLargeW, imgLargeH],
              });
            } catch { /* skip */ }
          }
        }

        // ===== PAGE 2+: Cortes grid with header =====
        const sliceImagesArr = sliceImageBuffers.filter((b): b is Buffer => b !== null);
        if (sliceImagesArr.length > 0) {
          const cols = 5;
          const rows = 4;
          const slicesPerPage = cols * rows;
          const margin = 8;
          const sliceW = (pageW - margin * 2) / cols;

          // Determine if we need a separate page for axial+panoramic reference
          const hasAxialCurve = !!captures?.axialWithCurve;
          const hasPanoramic = !!captures?.panoramic;
          const needsRefPage = hasAxialCurve || hasPanoramic;

          // Pages with slice grids
          const totalPages = Math.ceil(sliceImagesArr.length / slicesPerPage);

          for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
            doc.addPage({ size: "A4", margin: 0 });
            doc.rect(0, 0, pageW, pageH).fill("#000000");
            if (hasTemplateBg) drawTemplateBg(Math.min(1, templatePageBackgrounds.length - 1));

            const hEnd = drawHeader(true);

            // Section label
            const sectionLabel = captures?.hasCurve
              ? `CORTES AXIAIS - ESPAÇAMENTO ${sliceSpacing.toFixed(1).replace(".", ",")}MM`
              : "CORTES AXIAIS - ESPAÇAMENTO 1,0MM";
            doc.fillColor("#ffffff").fontSize(9).font("Helvetica-Bold")
              .text(sectionLabel, 0, hEnd + 5, { align: "center", width: pageW });

            const sliceSectionStart = hEnd + 22;
            const availableH = pageH - sliceSectionStart - 8;
            const sliceRowH = availableH / rows;
            const sliceImgH = sliceRowH - 20;

            const startSlice = pageIdx * slicesPerPage;
            for (let i = 0; i < slicesPerPage; i++) {
              const sliceIdx = startSlice + i;
              if (sliceIdx >= sliceImagesArr.length) break;

              const col = i % cols;
              const row = Math.floor(i / cols);
              const x = margin + col * sliceW;
              const y = sliceSectionStart + row * sliceRowH;

              // Slice number (mm position)
              const sliceNum = ((sliceIdx + 1) * sliceSpacing + 13).toFixed(1);
              doc.fillColor("#cccccc").fontSize(8).font("Helvetica-Bold").text(sliceNum, x + 3, y);

              const sliceBuf = sliceImagesArr[sliceIdx];
              const imgX = x + 2;
              const imgY = y + 12;
              const imgWidth = sliceW - 6;
              if (sliceBuf) {
                try { doc.image(sliceBuf, imgX, imgY, { width: imgWidth, height: sliceImgH, fit: [imgWidth, sliceImgH] }); } catch { /* skip */ }
              }

              // V/D labels
              doc.fillColor("#aaaaaa").fontSize(6).font("Helvetica");
              doc.text("V", x + 2, imgY + sliceImgH + 2);
              doc.text("D", x + sliceW - 14, imgY + sliceImgH + 2);

              // Dotted scale bar
              doc.save();
              doc.strokeColor("#666666").lineWidth(0.3);
              const barY = imgY + sliceImgH + 2;
              for (let dx = 15; dx < sliceW - 15; dx += 3) {
                doc.moveTo(x + dx, barY).lineTo(x + dx + 1.5, barY).stroke();
              }
              doc.restore();
            }
          }

          // ===== REFERENCE PAGE: Axial with curve + Panoramic + Parassagital grid =====
          if (needsRefPage || captures?.boneMeasurements?.length) {
            doc.addPage({ size: "A4", margin: 0 });
            doc.rect(0, 0, pageW, pageH).fill("#000000");
            if (hasTemplateBg) drawTemplateBg(Math.min(2, templatePageBackgrounds.length - 1));

            const hEnd2 = drawHeader(true);

            // Top section: Axial with curve (left) + Panoramic reference (right)
            const refY = hEnd2 + 5;
            const halfW = pageW / 2 - 10;
            const refImgH = 180;

            // Left: CORTE AXIAL with curve
            doc.fillColor("#ffffff").fontSize(9).font("Helvetica-Bold")
              .text("CORTE AXIAL", 10, refY);

            const axialCurveBuf = captures?.axialWithCurve ? base64ToBuffer(captures.axialWithCurve) : axialRefBuffer;
            if (axialCurveBuf) {
              try {
                doc.image(axialCurveBuf, 10, refY + 14, {
                  width: halfW, height: refImgH, fit: [halfW, refImgH],
                });
              } catch { /* skip */ }
            }

            // Right: REFERÊNCIA DE CORTES PANORÂMICA
            doc.fillColor("#ffffff").fontSize(9).font("Helvetica-Bold")
              .text("REFERÊNCIA DE CORTES PANORÂMICA", halfW + 20, refY);

            const panoBuf2 = captures?.panoramic ? base64ToBuffer(captures.panoramic) : null;
            if (panoBuf2) {
              try {
                doc.image(panoBuf2, halfW + 20, refY + 14, {
                  width: halfW, height: refImgH, fit: [halfW, refImgH],
                });
              } catch { /* skip */ }
            }

            // Section label for parassagital cuts
            const parasStart = refY + refImgH + 25;
            doc.fillColor("#ffffff").fontSize(9).font("Helvetica-Bold")
              .text("CORTES PARASSAGITAIS - TAMANHO REAL 1:1", 0, parasStart - 12, { align: "center", width: pageW });

            // Parassagital slice grid (6 cols x 4 rows)
            const pCols = 6;
            const pRows = 4;
            const pSliceW = (pageW - 16) / pCols;
            const pAvailH = pageH - parasStart - 8;
            const pRowH = pAvailH / pRows;
            const pImgH = pRowH - 20;

            // Use same slice images for parassagital view
            const parasSlices = sliceImagesArr.slice(0, pCols * pRows);
            for (let i = 0; i < parasSlices.length; i++) {
              const col = i % pCols;
              const row = Math.floor(i / pCols);
              const x = 8 + col * pSliceW;
              const y = parasStart + row * pRowH;

              const sliceNum = ((i + 1) * sliceSpacing + 13).toFixed(1);
              doc.fillColor("#cccccc").fontSize(8).font("Helvetica-Bold").text(sliceNum, x + 3, y);

              const imgX = x + 2;
              const imgY = y + 12;
              const imgWidth = pSliceW - 6;
              try { doc.image(parasSlices[i], imgX, imgY, { width: imgWidth, height: pImgH, fit: [imgWidth, pImgH] }); } catch { /* skip */ }

              // V/D labels
              doc.fillColor("#aaaaaa").fontSize(6).font("Helvetica");
              doc.text("V", x + 2, imgY + pImgH + 2);
              doc.text("D", x + pSliceW - 14, imgY + pImgH + 2);

              // Bone measurements with yellow (height) and green (width) lines
              const boneMeasurement = captures?.boneMeasurements?.find(m => m.sliceIndex === i);
              if (boneMeasurement && boneMeasurement.height > 0 && boneMeasurement.width > 0) {
                const centerX = imgX + imgWidth / 2;
                const topMY = imgY + pImgH * 0.2;
                const bottomMY = imgY + pImgH * 0.8;
                const lineLen = Math.min(imgWidth * 0.5, boneMeasurement.width * 3);

                doc.save();
                // Yellow vertical line (height)
                doc.strokeColor("#fbbf24").lineWidth(1.5);
                doc.moveTo(centerX, topMY).lineTo(centerX, bottomMY).stroke();
                doc.moveTo(centerX - 3, topMY + 5).lineTo(centerX, topMY).lineTo(centerX + 3, topMY + 5).stroke();
                doc.moveTo(centerX - 3, bottomMY - 5).lineTo(centerX, bottomMY).lineTo(centerX + 3, bottomMY - 5).stroke();
                doc.fillColor("#fbbf24").fontSize(7).font("Helvetica-Bold")
                  .text(boneMeasurement.height.toFixed(1).replace(".", ","), centerX + 4, topMY - 3, { width: 30 });

                // Green horizontal line (width)
                const midMY = (topMY + bottomMY) / 2;
                doc.strokeColor("#4ade80").lineWidth(1.5);
                doc.moveTo(centerX - lineLen / 2, midMY).lineTo(centerX + lineLen / 2, midMY).stroke();
                doc.moveTo(centerX - lineLen / 2 + 5, midMY - 3).lineTo(centerX - lineLen / 2, midMY).lineTo(centerX - lineLen / 2 + 5, midMY + 3).stroke();
                doc.moveTo(centerX + lineLen / 2 - 5, midMY - 3).lineTo(centerX + lineLen / 2, midMY).lineTo(centerX + lineLen / 2 - 5, midMY + 3).stroke();
                doc.fillColor("#4ade80").fontSize(7).font("Helvetica-Bold")
                  .text(boneMeasurement.width.toFixed(1).replace(".", ","), centerX + lineLen / 2 + 3, midMY - 4, { width: 30 });
                doc.restore();
              }
            }
          }
        }

        doc.end();

        const pdfBuffer = await new Promise<Buffer>((resolve) => {
          doc.on("end", () => resolve(Buffer.concat(chunks)));
        });

        const pdfKey = `templates/${input.studyId}/template_${nanoid(8)}.pdf`;
        const { url: pdfUrl } = await storagePut(pdfKey, pdfBuffer, "application/pdf");
        return { pdfUrl };
      }),

    generateDocx: protectedProcedure
      .input(z.object({ reportId: z.number() }))
      .mutation(async ({ input }) => {
        const dbInst2 = await db.getDb();
        if (!dbInst2) throw new Error("Database not available");
        const reportResult2 = await dbInst2
          .select().from(reportsTable)
          .where(eq(reportsTable.id, input.reportId))
          .limit(1);
        
        const report = reportResult2[0];
        if (!report) throw new Error("Laudo não encontrado");

        const study = await db.getStudyById(report.studyId);
        const content = report.content as any;

        // Load template for radiologist info
        let template: any = null;
        if (study?.templateId) {
          template = await db.getTemplateById(study.templateId);
        }
        const radiologistName = template?.radiologistName || "";
        const radiologistCro = template?.radiologistCro || "";

        // Calculate age
        let ageStr = "";
        if (study?.patientBirthDate) {
          try {
            const birthStr = study.patientBirthDate;
            let birthDate: Date;
            if (/^\d{8}$/.test(birthStr)) {
              birthDate = new Date(`${birthStr.slice(0,4)}-${birthStr.slice(4,6)}-${birthStr.slice(6,8)}`);
            } else {
              birthDate = new Date(birthStr.replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3"));
            }
            if (!isNaN(birthDate.getTime())) {
              const now = new Date();
              let ageYears = now.getFullYear() - birthDate.getFullYear();
              let ageMonths = now.getMonth() - birthDate.getMonth();
              if (ageMonths < 0) { ageYears--; ageMonths += 12; }
              ageStr = `${ageYears}a ${ageMonths}m`;
            }
          } catch { /* skip */ }
        }

        // Format date
        let dateStr = "";
        if (study?.studyDate) {
          const sd = study.studyDate;
          if (/^\d{8}$/.test(sd)) {
            dateStr = `${sd.slice(6,8)}/${sd.slice(4,6)}/${sd.slice(0,4)}`;
          } else {
            dateStr = sd;
          }
        }
        if (!dateStr) dateStr = new Date().toLocaleDateString("pt-BR");

        const { Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle, TabStopPosition, TabStopType } = await import("docx");
        const children: any[] = [];

        // Title
        children.push(new Paragraph({
          children: [new TextRun({ text: "TOMOGRAFIA COMPUTADORIZADA VOLUMÉTRICA TRIDIMENSIONAL", bold: true, size: 28, font: "Arial" })],
          alignment: AlignmentType.CENTER,
          spacing: { after: 100 },
        }));

        // Separator line
        children.push(new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, size: 1, color: "000000" } },
          spacing: { after: 150 },
        }));

        // Patient info
        children.push(new Paragraph({
          children: [
            new TextRun({ text: "Paciente: ", size: 20, font: "Arial" }),
            new TextRun({ text: study?.patientName || content?.header?.patientName || "N/I", bold: true, size: 24, font: "Arial" }),
            new TextRun({ text: `\tData: ${dateStr}`, size: 20, font: "Arial" }),
          ],
          tabStops: [{ type: TabStopType.LEFT, position: TabStopPosition.MAX - 3000 }],
        }));

        children.push(new Paragraph({
          children: [
            new TextRun({ text: "Indicação: ", size: 20, font: "Arial" }),
            new TextRun({ text: study?.referringPhysician || content?.header?.requestingPhysician || "N/I", bold: true, size: 22, font: "Arial" }),
            new TextRun({ text: ageStr ? `\tIdade: ${ageStr}` : "", size: 20, font: "Arial" }),
          ],
          tabStops: [{ type: TabStopType.LEFT, position: TabStopPosition.MAX - 3000 }],
          spacing: { after: 200 },
        }));

        // Main title
        children.push(new Paragraph({
          children: [new TextRun({ text: "TOMOGRAFIA COMPUTADORIZADA POR FEIXE CÔNICO", bold: true, size: 24, font: "Arial" })],
          alignment: AlignmentType.CENTER,
          spacing: { before: 200, after: 200 },
        }));

        // METODOLOGIA
        children.push(new Paragraph({
          children: [new TextRun({ text: "METODOLOGIA EMPREGADA PARA O EXAME:", bold: true, size: 22, font: "Arial" })],
          spacing: { before: 200, after: 100 },
        }));

        const methodology = content?.technique || "-Exame realizado em tomógrafo computadorizado volumétrico de feixe cônico (CONE BEAM).\n- Imagens parassagitais obtidas em tamanho real (1:1) e espaçamento entre os cortes de 1,0 mm e com escala lateral em milímetros.\n-Reconstrução das imagens axiais em cortes parassagitais e panorâmico.\n-Reconstrução tridimensional utilizando a técnica de renderização volumétrica. As imagens são ilustrativas, não devendo ser utilizadas para fazer medições.";
        for (const line of methodology.split("\n")) {
          if (line.trim()) {
            children.push(new Paragraph({
              children: [new TextRun({ text: line.trim(), size: 20, font: "Arial" })],
              spacing: { after: 80 },
            }));
          }
        }

        // DESCRIÇÃO DO EXAME
        children.push(new Paragraph({
          children: [new TextRun({ text: "DESCRIÇÃO DO EXAME:", bold: true, size: 22, font: "Arial" })],
          spacing: { before: 200, after: 100 },
        }));
        children.push(new Paragraph({
          children: [new TextRun({ text: "Prezado (a) Dr.(a), o exame tomográfico revela imagens compatíveis com a seguinte legenda:", size: 20, font: "Arial" })],
          spacing: { after: 100 },
        }));

        // ALTERAÇÕES E OUTROS ACHADOS
        children.push(new Paragraph({
          children: [new TextRun({ text: "ALTERAÇÕES E OUTROS ACHADOS", bold: true, size: 22, font: "Arial", underline: {} })],
          spacing: { before: 200, after: 100 },
        }));

        // Missing teeth
        const missingTeeth = content?.missingTeeth || content?.findingsByRegion?.find((r: any) =>
          r.region?.toLowerCase().includes("ausente") || r.findings?.toLowerCase().includes("ausência")
        )?.findings || "";
        if (missingTeeth) {
          children.push(new Paragraph({
            children: [new TextRun({ text: `Ausência(s) do(s) dente(s): ${missingTeeth}`, size: 20, font: "Arial" })],
            spacing: { after: 50 },
          }));
        }
        children.push(new Paragraph({
          children: [new TextRun({ text: "Medidas: em milímetros.", size: 20, font: "Arial" })],
          spacing: { after: 100 },
        }));

        // Findings
        if (content?.findingsByRegion && Array.isArray(content.findingsByRegion)) {
          for (const region of content.findingsByRegion) {
            if (region.region?.toLowerCase().includes("ausente")) continue;
            children.push(new Paragraph({
              children: [new TextRun({ text: region.findings, size: 20, font: "Arial" })],
              spacing: { after: 80 },
            }));
          }
        }

        // CONCLUSÃO
        children.push(new Paragraph({
          children: [new TextRun({ text: "CONCLUSÃO:", bold: true, size: 22, font: "Arial" })],
          spacing: { before: 200, after: 100 },
        }));
        if (content?.conclusion) {
          for (const line of content.conclusion.split("\n")) {
            if (line.trim()) {
              children.push(new Paragraph({
                children: [new TextRun({ text: line.trim(), size: 20, font: "Arial" })],
                spacing: { after: 80 },
              }));
            }
          }
        }
        if (content?.diagnosticImpression) {
          children.push(new Paragraph({
            children: [new TextRun({ text: content.diagnosticImpression, size: 20, font: "Arial" })],
            spacing: { after: 80 },
          }));
        }

        // Footnotes
        children.push(new Paragraph({ spacing: { before: 200 } }));
        children.push(new Paragraph({
          border: { bottom: { style: BorderStyle.SINGLE, size: 1, color: "000000" } },
          spacing: { after: 50 },
        }));
        children.push(new Paragraph({
          children: [new TextRun({ text: "Avalie as mensurações ósseas obtidas. As linhas utilizadas nas medidas não sugerem, em hipótese alguma, trajetória de inserção cirúrgica ou protética, representando apenas as dimensões ósseas alveolares.", size: 16, font: "Arial" })],
          spacing: { after: 50 },
        }));
        children.push(new Paragraph({
          children: [new TextRun({ text: "Indicamos avaliação periodontal dos dentes presentes.", size: 16, font: "Arial" })],
          spacing: { after: 50 },
        }));
        children.push(new Paragraph({
          children: [new TextRun({ text: "É importante salientar que o exame tomográfico é complementar, sendo essencial aliá-lo a um bom exame clínico para estabelecer o correto plano de tratamento.", size: 16, font: "Arial" })],
          spacing: { after: 100 },
        }));
        children.push(new Paragraph({
          children: [new TextRun({ text: "Observação: Exame documentado em três folhas.", italics: true, size: 18, font: "Arial" })],
          spacing: { after: 200 },
        }));

        // Disclaimer
        children.push(new Paragraph({
          children: [new TextRun({ text: '"O exame tomográfico é um diagnóstico de probabilidade devendo ser confrontado com os dados clínicos. Somente o profissional da saúde tem condições de interpretar este exame."', size: 18, font: "Arial" })],
          spacing: { after: 300 },
        }));

        // Signature
        children.push(new Paragraph({
          children: [new TextRun({ text: radiologistName || "________________________________", size: 20, font: "Arial" })],
          alignment: AlignmentType.CENTER,
        }));
        children.push(new Paragraph({
          children: [new TextRun({ text: `Radiologista – ${radiologistCro ? `CROSP ${radiologistCro}` : "CRO ________________"}`, size: 20, font: "Arial" })],
          alignment: AlignmentType.CENTER,
        }));

        const docxDoc = new Document({ sections: [{ children }] });
        const docxBuffer = await Packer.toBuffer(docxDoc);
        const docxKey = `reports/${input.reportId}/laudo_${nanoid(8)}.docx`;
        const { url: docxUrl } = await storagePut(docxKey, Buffer.from(docxBuffer), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
        await db.updateReport(input.reportId, { docxUrl });
        return { docxUrl };
      }),

    // ========== CORRECT REPORT WITH AI BOT ==========
    correctReport: protectedProcedure
      .input(z.object({
        reportId: z.number(),
        instruction: z.string().min(1),
        currentText: z.string(),
      }))
      .mutation(async ({ input }) => {
        const { invokeLLM } = await import("./_core/llm");

        // Verify the report exists by checking if we can get it
        // (getReportByStudy won't work here since we have reportId, not studyId)
        // We just proceed with the correction since updateReport will fail if id doesn't exist

        const llmResponse = await invokeLLM({
          messages: [
            {
              role: "system",
              content: `Você é um assistente especializado em radiologia odontológica. Sua tarefa é corrigir e melhorar laudos radiológicos de tomografia computadorizada odontológica (CBCT).

Regras:
- Mantenha o formato e estrutura do laudo original
- Aplique APENAS as correções solicitadas pelo radiologista
- Use terminologia radiológica precisa em português brasileiro
- Não invente achados que não estejam no laudo original
- Se a instrução pedir para adicionar algo, adicione de forma coerente com o restante do laudo
- Retorne o laudo completo corrigido, não apenas a parte alterada
- Mantenha seções como: Técnica, Achados por Região, Medições, Impressão Diagnóstica, Conclusão, Recomendações`,
            },
            {
              role: "user",
              content: `Laudo atual:\n\n${input.currentText}\n\nInstrução de correção:\n${input.instruction}\n\nRetorne o laudo completo corrigido.`,
            },
          ],
        });

        const correctedText = (llmResponse.choices?.[0]?.message?.content as string) || input.currentText;

        // Update the report in the database
        await db.updateReport(input.reportId, {
          fullText: correctedText,
          status: "pending_review",
        });

        return {
          correctedText,
          message: "Laudo corrigido com sucesso",
        };
      }),
});
