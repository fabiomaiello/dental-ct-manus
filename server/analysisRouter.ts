/**
 * Analysis router — MedGemma CBCT image analysis
 * Extracted from routers.ts for maintainability.
 */
import { protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import * as db from "./db";
import { invokeMedGemma, getMedGemmaStatus } from "./medgemma";

export const analysisRouter = router({
  analyze: protectedProcedure
    .input(z.object({
      studyId: z.number(),
      sliceUrls: z.array(z.string()),
      patientInfo: z.string().optional(),
      studyDescription: z.string().optional(),
      templateId: z.number().optional(),
      examPurpose: z.string().optional(),
      examOptions: z.any().optional(),
    }))
    .mutation(async ({ input }) => {
      console.log(`[Analysis] Starting analysis for study ${input.studyId} with ${input.sliceUrls.length} slices`);
      await db.updateStudy(input.studyId, { status: "analyzing" });

      try {
        let templateInstructions = "";
        let templateChecklist = "";
        let templateTerminology = "";
        if (input.templateId) {
          const template = await db.getTemplateById(input.templateId);
          if (template) {
            if (template.aiInstructions) {
              templateInstructions = `\n\nINSTRUÇÕES DO MODELO (${template.name}):\n${template.aiInstructions}`;
            }
            if (template.checklist && Array.isArray(template.checklist)) {
              templateChecklist = `\n\nCHECKLIST OBRIGATÓRIO:\n${(template.checklist as string[]).map((item, i) => `${i + 1}. ${item}`).join("\n")}`;
            }
            if (template.terminology && typeof template.terminology === "object") {
              const terms = template.terminology as Record<string, string>;
              templateTerminology = `\n\nTERMINOLOGIA:\n${Object.entries(terms).map(([k, v]) => `- ${k}: ${v}`).join("\n")}`;
            }
          }
        }

        const purposeMap: Record<string, string> = {
          implant: "FOCO: Planejamento de implantes. Avalie qualidade e quantidade óssea, altura e espessura do rebordo alveolar, proximidade do canal mandibular/seio maxilar, classificação óssea (Lekholm & Zarb). Realize medições ósseas nas áreas edêntulas.",
          endodontics: "FOCO: Endodontia. Avalie anatomia dos canais radiculares, lesões periapicais, reabsorções, fraturas radiculares, calcificações pulpares, perfurações.",
          periodontics: "FOCO: Periodontia. Avalie perdas ósseas horizontais e verticais, defeitos infraósseos, lesões de furca, cálculos subgengivais, proporção coroa-raiz.",
          orthodontics: "FOCO: Ortodontia. Avalie posição de dentes inclusos, supranumerários, agenesias, reabsorções radiculares, vias de erupção, espaço disponível.",
          third_molar: "FOCO: Terceiros molares. Avalie posição (classificação de Winter e Pell & Gregory), relação com canal mandibular, grau de inclusão, angulação, riscos cirúrgicos.",
          pathology: "FOCO: Patologia. Busque ativamente por lesões, cistos, tumores, calcificações ectópicas, alterações em seio maxilar e ATM, linfonodos calcificados.",
          general: "Realize uma análise geral completa de todas as estruturas visíveis.",
        };

        const purposeInstruction = input.examPurpose
          ? purposeMap[input.examPurpose] || purposeMap.general
          : purposeMap.general;

        let edentulousInstruction = "";
        if (input.examOptions && typeof input.examOptions === "object") {
          const opts = input.examOptions as Record<string, boolean>;
          if (opts.measureEdentulous) {
            edentulousInstruction = "\n\nMEDIÇÕES EM ÁREAS EDÊNTULAS: Realize medições de altura e espessura óssea em TODAS as áreas edêntulas identificadas. Classifique a qualidade óssea segundo Lekholm & Zarb (Tipo I a IV) e Misch (D1 a D4).";
          }
          if (opts.measureAll) {
            edentulousInstruction += "\n\nMEDIÇÕES COMPLETAS: Meça altura óssea disponível, espessura vestíbulo-lingual, distância até estruturas nobres (canal mandibular, seio maxilar, forame mentoniano).";
          }
        }

        const totalSlices = input.sliceUrls.length;
        const maxSlices = Math.min(8, totalSlices);
        const step = Math.max(1, Math.floor(totalSlices / maxSlices));
        const selectedUrls: string[] = [];
        for (let i = 0; i < totalSlices && selectedUrls.length < maxSlices; i += step) {
          selectedUrls.push(input.sliceUrls[i]);
        }

        // Convert S3 URLs to base64 — Google AI cannot access private S3 URLs
        const imageContent: { type: "image_url"; image_url: { url: string; detail: "high" } }[] = [];
        for (const url of selectedUrls) {
          try {
            const imgResponse = await fetch(url);
            if (imgResponse.ok) {
              const imgBuffer = Buffer.from(await imgResponse.arrayBuffer());
              const base64 = imgBuffer.toString("base64");
              const mimeType = imgResponse.headers.get("content-type") || "image/png";
              imageContent.push({
                type: "image_url" as const,
                image_url: { url: `data:${mimeType};base64,${base64}`, detail: "high" as const },
              });
            } else {
              console.warn(`[MedGemma] Failed to fetch image: ${url} (${imgResponse.status})`);
            }
          } catch (imgErr: any) {
            console.warn(`[MedGemma] Error fetching image ${url}:`, imgErr.message);
          }
        }

        if (imageContent.length === 0) {
          throw new Error("Nenhuma imagem pôde ser carregada para análise. Verifique se o upload DICOM foi concluído com sucesso.");
        }

        console.log(`[MedGemma] Analyzing ${imageContent.length} images (base64 inline) out of ${totalSlices} total slices`);

        const systemPrompt = `Você é o MedGemma 1.5, um modelo de IA médica especializado em radiologia odontológica e análise de tomografias computadorizadas (CBCT/CT) dentárias.

${purposeInstruction}${edentulousInstruction}

Analise as imagens e identifique:
1. Patologias e Lesões
2. Fraturas e Trincas
3. Perdas Ósseas
4. Reabsorções
5. Impactações
6. Calcificações
7. Dentes Ausentes (OBRIGATÓRIO: identifique TODOS os dentes ausentes pela numeração FDI, ex: 18, 28, 38, 48)
8. Outras Alterações

IMPORTANTE: Sempre cite os dentes ausentes. Use a categoria 'missing_tooth' para cada dente ausente identificado.

Para cada achado forneça: categoria, severidade, localização, descrição e confiança.

${input.patientInfo ? `Paciente: ${input.patientInfo}` : ""}
${input.studyDescription ? `Descrição: ${input.studyDescription}` : ""}${templateInstructions}${templateChecklist}${templateTerminology}

Responda em JSON estruturado.`;

        const response = await invokeMedGemma({
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: [
                { type: "text", text: `Analise estas ${imageContent.length} fatias de TC odontológica (total: ${totalSlices}). Identifique achados relevantes.` },
                ...imageContent,
              ],
            },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "dental_ct_analysis",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  findings: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        category: { type: "string", enum: ["lesion","fracture","crack","bone_loss","cyst","periapical","impaction","resorption","calcification","missing_tooth","other"] },
                        severity: { type: "string", enum: ["low","medium","high","critical"] },
                        location: { type: "string" },
                        description: { type: "string" },
                        confidence: { type: "number" },
                      },
                      required: ["category","severity","location","description","confidence"],
                    },
                  },
                  summary: { type: "string" },
                  recommendations: { type: "string" },
                  boneMeasurements: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        region: { type: "string" },
                        measurement: { type: "string" },
                        value: { type: "string" },
                        interpretation: { type: "string" },
                      },
                      required: ["region","measurement","value","interpretation"],
                    },
                  },
                },
                required: ["findings","summary","recommendations","boneMeasurements"],
              },
            },
          },
        });

        const analysisText = typeof response.choices[0]?.message?.content === "string"
          ? response.choices[0].message.content
          : JSON.stringify(response.choices[0]?.message?.content);

        // Robust JSON parsing — strip code fences, regex fallback
        let analysisData: any;
        try {
          const cleaned = analysisText
            .replace(/^```(?:json)?\s*/m, "")
            .replace(/\s*```\s*$/m, "")
            .trim();
          analysisData = JSON.parse(cleaned);
        } catch {
          const jsonMatch = analysisText.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            try { analysisData = JSON.parse(jsonMatch[0]); }
            catch {
              console.warn("[MedGemma] Could not parse JSON — using plain text as summary");
              analysisData = { findings: [], summary: analysisText, recommendations: "Verifique o laudo manualmente.", boneMeasurements: [] };
            }
          } else {
            analysisData = { findings: [], summary: analysisText, recommendations: "Verifique o laudo manualmente.", boneMeasurements: [] };
          }
        }

        // Validate enums before saving — invalid values break MySQL enum constraint
        const validCategories = ["lesion","fracture","crack","bone_loss","cyst","periapical","impaction","resorption","calcification","missing_tooth","other"] as const;
        const validSeverities = ["low","medium","high","critical"] as const;

        if (analysisData.findings && Array.isArray(analysisData.findings)) {
          for (const finding of analysisData.findings) {
            const category = validCategories.includes(finding.category) ? finding.category : "other";
            const severity = validSeverities.includes(finding.severity) ? finding.severity : "medium";
            await db.createFinding({
              studyId: input.studyId,
              category,
              severity,
              description: finding.description || "",
              location: finding.location || "",
              confidence: typeof finding.confidence === "number" ? finding.confidence : 0.8,
            });
          }
        }

        await db.updateStudy(input.studyId, { status: "analyzed" });

        return {
          success: true,
          analysis: analysisData,
          provider: getMedGemmaStatus().provider,
        };
      } catch (error: any) {
        const errMsg = error.message || String(error);
        console.error(`[Analysis] Analysis failed for study ${input.studyId}:`, errMsg, error.stack?.substring(0, 500));
        try {
          const existing = await db.getStudyById(input.studyId);
          const existingMeta = (existing?.volumeMetadata as Record<string, any>) || {};
          await db.updateStudy(input.studyId, {
            status: "error",
            volumeMetadata: { ...existingMeta, lastError: errMsg, lastErrorAt: new Date().toISOString() },
          });
        } catch { /* best-effort */ }
        throw new Error(`Análise falhou: ${errMsg}`);
      }
    }),
});
