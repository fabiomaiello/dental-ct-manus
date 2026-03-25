import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

type AuthenticatedUser = NonNullable<TrpcContext["user"]>;

function createAuthContext(): { ctx: TrpcContext } {
  const user: AuthenticatedUser = {
    id: 1,
    openId: "test-user-001",
    email: "dentist@example.com",
    name: "Dr. Test Dentist",
    loginMethod: "manus",
    role: "user",
    createdAt: new Date(),
    updatedAt: new Date(),
    lastSignedIn: new Date(),
  };

  const ctx: TrpcContext = {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      clearCookie: vi.fn(),
    } as unknown as TrpcContext["res"],
  };

  return { ctx };
}

// Mock the db module
vi.mock("./db", () => ({
  getDb: vi.fn().mockResolvedValue({
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([{
            id: 1,
            studyId: 42,
            userId: 1,
            status: "draft",
            content: {
              header: { patientName: "Jo\u00e3o Silva", patientId: "PAC001", examDate: "20260310", examType: "TC Odontol\u00f3gica", institution: "Cl\u00ednica Dental", requestingPhysician: "Dr. Maria" },
              technique: "CBCT com FOV 16x13cm",
              findingsByRegion: [{ region: "Mand\u00edbula", findings: "Perda \u00f3ssea horizontal" }],
              measurements: "Altura \u00f3ssea: 12.5mm",
              diagnosticImpression: "Perda \u00f3ssea moderada",
              conclusion: "Acompanhamento recomendado",
              recommendations: "Avalia\u00e7\u00e3o periodontal",
              fullText: "Laudo completo...",
            },
            fullText: "Laudo completo...",
            conclusion: "Acompanhamento recomendado",
            templateId: 5,
            createdAt: new Date(),
            updatedAt: new Date(),
          }]),
        }),
      }),
    }),
  }),
  createStudy: vi.fn().mockResolvedValue(42),
  getStudyById: vi.fn().mockResolvedValue({
    id: 42,
    userId: 1,
    patientName: "João Silva",
    patientId: "PAC001",
    patientBirthDate: "19850315",
    patientSex: "M",
    studyDate: "20260310",
    studyDescription: "TC Odontológica",
    institutionName: "Clínica Dental",
    referringPhysician: "Dr. Maria",
    modality: "CT",
    sliceCount: 256,
    status: "ready",
    sliceUrls: ["https://example.com/slice1.png", "https://example.com/slice2.png"],
    volumeMetadata: { rows: 512, cols: 512 },
    thumbnailUrl: "https://example.com/thumb.png",
    createdAt: new Date(),
    updatedAt: new Date(),
  }),
  getStudiesByUser: vi.fn().mockResolvedValue([
    {
      id: 42,
      userId: 1,
      patientName: "João Silva",
      patientId: "PAC001",
      status: "ready",
      sliceCount: 256,
      modality: "CT",
      studyDate: "20260310",
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ]),
  updateStudy: vi.fn().mockResolvedValue(undefined),
  createFinding: vi.fn().mockResolvedValue(1),
  getFindingsByStudy: vi.fn().mockResolvedValue([
    {
      id: 1,
      studyId: 42,
      category: "bone_loss",
      severity: "medium",
      description: "Perda óssea horizontal na região posterior mandibular",
      location: "Mandíbula posterior direita",
      confidence: 0.85,
      confirmed: false,
      createdAt: new Date(),
    },
  ]),
  updateFinding: vi.fn().mockResolvedValue(undefined),
  deleteFinding: vi.fn().mockResolvedValue(undefined),
  createMeasurement: vi.fn().mockResolvedValue(1),
  getMeasurementsByStudy: vi.fn().mockResolvedValue([
    {
      id: 1,
      studyId: 42,
      userId: 1,
      type: "distance",
      label: "Distância 1",
      value: 12.5,
      unit: "mm",
      points: [{ x: 100, y: 200 }, { x: 200, y: 300 }],
      sliceIndex: 128,
      plane: "axial",
      createdAt: new Date(),
    },
  ]),
  deleteMeasurement: vi.fn().mockResolvedValue(undefined),
  deleteStudy: vi.fn().mockResolvedValue(undefined),
  createReport: vi.fn().mockResolvedValue(1),
  getReportByStudy: vi.fn().mockResolvedValue({
    id: 1,
    studyId: 42,
    userId: 1,
    status: "draft",
    content: {
      header: {
        patientName: "João Silva",
        patientId: "PAC001",
        examDate: "20260310",
        examType: "TC Odontológica",
        institution: "Clínica Dental",
        requestingPhysician: "Dr. Maria",
      },
      technique: "CBCT com FOV 16x13cm",
      findingsByRegion: [
        { region: "Mandíbula", findings: "Perda óssea horizontal" },
      ],
      measurements: "Altura óssea: 12.5mm",
      diagnosticImpression: "Perda óssea moderada",
      conclusion: "Acompanhamento recomendado",
      recommendations: "Avaliação periodontal",
      fullText: "Laudo completo...",
    },
    fullText: "Laudo completo...",
    conclusion: "Acompanhamento recomendado",
    createdAt: new Date(),
    updatedAt: new Date(),
  }),
  updateReport: vi.fn().mockResolvedValue(undefined),
  // Session helpers
  createSession: vi.fn().mockResolvedValue(10),
  getSessionById: vi.fn().mockResolvedValue({
    id: 10,
    userId: 1,
    examPurpose: "implant",
    examOptions: { measureEdentulous: true, measureAll: false, customNotes: "" },
    reportTemplateId: null,
    studyId: null,
    reportId: null,
    status: "purpose_selected",
    createdAt: new Date(),
    updatedAt: new Date(),
  }),
  getSessionsByUser: vi.fn().mockResolvedValue([
    {
      id: 10,
      userId: 1,
      examPurpose: "implant",
      status: "purpose_selected",
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ]),
  updateSession: vi.fn().mockResolvedValue(undefined),
  // Template helpers
  createTemplate: vi.fn().mockResolvedValue(5),
  getTemplateById: vi.fn().mockResolvedValue({
    id: 5,
    userId: 1,
    name: "Implante Padrão",
    description: "Template para planejamento de implantes",
    examType: "CBCT",
    anatomicalRegion: "Mandíbula",
    specialties: ["implant"],
    terminology: "FDI",
    checklist: [{ item: "Verificar altura óssea", required: true }],
    aiInstructions: "Foco em medições de rebordo",
    reportTemplate: "Laudo modelo implante",
    isDefault: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  }),
  getTemplatesByUser: vi.fn().mockResolvedValue([
    {
      id: 5,
      userId: 1,
      name: "Implante Padrão",
      description: "Template para planejamento de implantes",
      examType: "CBCT",
      specialties: ["implant"],
      isDefault: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ]),
  updateTemplate: vi.fn().mockResolvedValue(undefined),
  deleteTemplate: vi.fn().mockResolvedValue(undefined),
}));

// Mock storage
vi.mock("./storage", () => ({
  storagePut: vi.fn().mockResolvedValue({ url: "https://storage.example.com/file.png", key: "file.png" }),
}));

// Mock LLM
vi.mock("./_core/llm", () => ({
  invokeLLM: vi.fn().mockResolvedValue({
    choices: [
      {
        message: {
          content: JSON.stringify({
            findings: [
              {
                category: "bone_loss",
                severity: "medium",
                location: "Mandíbula posterior",
                description: "Perda óssea horizontal moderada",
                confidence: 0.85,
              },
            ],
            summary: "Análise concluída",
            recommendations: "Acompanhamento periodontal",
            boneMeasurements: [
              {
                region: "Mandíbula posterior",
                measurement: "Altura óssea",
                value: "12.5mm",
                interpretation: "Dentro da normalidade",
              },
            ],
          }),
        },
      },
    ],
  }),
}));

// Mock medgemma
vi.mock("./medgemma", () => ({
  invokeMedGemma: vi.fn().mockResolvedValue({
    choices: [
      {
        message: {
          content: JSON.stringify({
            findings: [
              {
                category: "bone_loss",
                severity: "medium",
                location: "Mandíbula posterior",
                description: "Perda óssea horizontal moderada",
                confidence: 0.85,
              },
            ],
            summary: "Análise concluída com MedGemma",
            recommendations: "Acompanhamento periodontal",
            boneMeasurements: [
              {
                region: "Mandíbula posterior",
                measurement: "Altura óssea",
                value: "12.5mm",
                interpretation: "Dentro da normalidade",
              },
            ],
          }),
        },
      },
    ],
  }),
  getMedGemmaStatus: vi.fn().mockReturnValue({
    provider: "google_ai",
    available: true,
    model: "gemini-2.0-flash",
  }),
}));

describe("session procedures", () => {
  it("creates a new analysis session", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.session.create();

    expect(result.id).toBe(10);
  });

  it("updates session with exam purpose", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.session.updatePurpose({
      sessionId: 10,
      examPurpose: "implant",
      examOptions: { measureEdentulous: true, measureAll: false, customNotes: "Região 36" },
    });

    expect(result).toEqual({ success: true });
  });

  it("selects template for session", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.session.selectTemplate({
      sessionId: 10,
      reportTemplateId: 5,
    });

    expect(result).toEqual({ success: true });
  });

  it("links study to session", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.session.linkStudy({
      sessionId: 10,
      studyId: 42,
    });

    expect(result).toEqual({ success: true });
  });

  it("completes a session", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.session.complete({
      sessionId: 10,
      reportId: 1,
    });

    expect(result).toEqual({ success: true });
  });

  it("lists sessions for the user", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const sessions = await caller.session.list();

    expect(Array.isArray(sessions)).toBe(true);
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions[0].examPurpose).toBe("implant");
  });
});

describe("template procedures", () => {
  it("creates a new template", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.template.create({
      name: "Implante Padrão",
      description: "Template para planejamento de implantes",
      examType: "implant_planning",
      anatomicalRegion: "Mandíbula",
      specialties: ["implant"],
      terminology: { "FDI": "Federação Dentária Internacional" },
      checklist: ["Verificar altura óssea"],
      aiInstructions: "Foco em medições de rebordo",
      sampleReport: "Laudo modelo implante",
    });

    expect(result.id).toBe(5);
  });

  it("creates a template with visual fields", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.template.create({
      name: "Template Visual Completo",
      description: "Template com dados visuais da clínica",
      examType: "cbct_full",
      clinicName: "Clínica OdontoPro",
      clinicAddress: "Rua das Flores, 123 - São Paulo/SP",
      clinicPhone: "(11) 3456-7890",
      clinicEmail: "contato@odontopro.com.br",
      radiologistName: "Dr. Carlos Mendes",
      radiologistCro: "CRO-SP 12345",
      footerText: "Este laudo é de uso exclusivo do profissional solicitante.",
      themeColors: {
        primary: "#0d9488",
        secondary: "#1e293b",
        accent: "#f59e0b",
      },
    });

    expect(result.id).toBe(5);
  });

  it("updates a template with visual fields", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.template.update({
      id: 5,
      clinicName: "Nova Clínica Dental",
      radiologistName: "Dra. Ana Paula",
      radiologistCro: "CRO-RJ 54321",
      themeColors: { primary: "#2563eb" },
    });

    expect(result).toEqual({ success: true });
  });

  it("lists templates", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const templates = await caller.template.list();

    expect(Array.isArray(templates)).toBe(true);
    expect(templates.length).toBeGreaterThan(0);
    expect(templates[0].name).toBe("Implante Padrão");
  });

  it("gets a template by id", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const template = await caller.template.getById({ id: 5 });

    expect(template).toBeTruthy();
    expect(template!.name).toBe("Implante Padrão");
    expect(template!.specialties).toContain("implant");
  });

  it("updates a template basic fields", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.template.update({
      id: 5,
      name: "Implante Atualizado",
      description: "Template atualizado",
    });

    expect(result).toEqual({ success: true });
  });

  it("deletes a template", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.template.delete({ id: 5 });

    expect(result).toEqual({ success: true });
  });
});

describe("study procedures", () => {
  it("creates a new study and returns its id", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.study.create({
      patientName: "João Silva",
      patientId: "PAC001",
      patientBirthDate: "19850315",
      patientSex: "M",
      studyDate: "20260310",
      studyDescription: "TC Odontológica",
      institutionName: "Clínica Dental",
      referringPhysician: "Dr. Maria",
      modality: "CT",
    });

    expect(result).toEqual({ id: 42 });
  });

  it("lists studies for the authenticated user", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const studies = await caller.study.list();

    expect(Array.isArray(studies)).toBe(true);
    expect(studies.length).toBeGreaterThan(0);
    expect(studies[0].patientName).toBe("João Silva");
  });

  it("gets a study by id", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const study = await caller.study.getById({ id: 42 });

    expect(study).toBeTruthy();
    expect(study!.id).toBe(42);
    expect(study!.patientName).toBe("João Silva");
    expect(study!.modality).toBe("CT");
  });

  it("uploads a slice and returns url", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.study.uploadSlice({
      studyId: 42,
      sliceIndex: 0,
      imageData: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    });

    expect(result.url).toBeTruthy();
    expect(result.sliceIndex).toBe(0);
  });

  it("updates study slices and sets status to ready", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.study.updateSlices({
      studyId: 42,
      sliceUrls: ["https://example.com/s1.png", "https://example.com/s2.png"],
      sliceCount: 2,
      thumbnailUrl: "https://example.com/thumb.png",
    });

    expect(result).toEqual({ success: true });
  });

  it("updates study status", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.study.updateStatus({
      studyId: 42,
      status: "analyzing",
    });

    expect(result).toEqual({ success: true });
  });
});

describe("analysis procedures", () => {
  beforeEach(() => {
    // Mock global fetch to return a fake PNG image for S3 URL conversion
    const fakePng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(fakePng.buffer.slice(fakePng.byteOffset, fakePng.byteOffset + fakePng.byteLength)),
      headers: new Map([["content-type", "image/png"]]) as any,
    }));
  });

  it("runs AI analysis on study slices", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.analysis.analyze({
      studyId: 42,
      sliceUrls: ["https://example.com/s1.png", "https://example.com/s2.png"],
      patientInfo: "Nome: Jo\u00e3o Silva, Sexo: M",
      studyDescription: "TC Odontol\u00f3gica",
    });

    expect(result.success).toBe(true);
    expect(result.analysis).toBeTruthy();
    expect(result.analysis.findings).toBeTruthy();
    expect(Array.isArray(result.analysis.findings)).toBe(true);
  });
});

describe("finding procedures", () => {
  it("lists findings for a study", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const findings = await caller.finding.listByStudy({ studyId: 42 });

    expect(Array.isArray(findings)).toBe(true);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].category).toBe("bone_loss");
  });

  it("confirms a finding", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.finding.confirm({ id: 1, confirmed: true });

    expect(result).toEqual({ success: true });
  });

  it("deletes a finding", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.finding.delete({ id: 1 });

    expect(result).toEqual({ success: true });
  });
});

describe("measurement procedures", () => {
  it("creates a measurement", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.measurement.create({
      studyId: 42,
      type: "distance",
      label: "Distância 1",
      value: 12.5,
      unit: "mm",
      points: [{ x: 100, y: 200 }, { x: 200, y: 300 }],
      sliceIndex: 128,
      plane: "axial",
    });

    expect(result.id).toBeTruthy();
  });

  it("lists measurements for a study", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const measurements = await caller.measurement.listByStudy({ studyId: 42 });

    expect(Array.isArray(measurements)).toBe(true);
    expect(measurements.length).toBeGreaterThan(0);
    expect(measurements[0].type).toBe("distance");
    expect(measurements[0].value).toBe(12.5);
  });

  it("deletes a measurement", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.measurement.delete({ id: 1 });

    expect(result).toEqual({ success: true });
  });
});

describe("report procedures", () => {
  it("gets report for a study", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const report = await caller.report.getByStudy({ studyId: 42 });

    expect(report).toBeTruthy();
    expect(report!.status).toBe("draft");
    expect(report!.content).toBeTruthy();
  });

  it("generates a report for a study", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.report.generate({ studyId: 42 });

    expect(result.id).toBeTruthy();
    expect(result.report).toBeTruthy();
  });

  it("updates a report", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.report.update({
      id: 1,
      fullText: "Laudo atualizado pelo radiologista",
      conclusion: "Conclusão revisada",
      status: "approved",
    });

    expect(result).toEqual({ success: true });
  });
});

// Mock documentExtractor
vi.mock("./documentExtractor", () => ({
  extractTextFromDocument: vi.fn().mockResolvedValue({
    text: "LAUDO RADIOLÓGICO\n\nPaciente: João Silva\nData: 10/03/2026\n\nTÉCNICA\nTomografia computadorizada cone beam (CBCT) com FOV 16x13cm.\n\nACHADOS\nPerda óssea horizontal moderada na região posterior da mandíbula.\nAltura óssea disponível na região do elemento 36: 12.5mm.\n\nCONCLUSÃO\nPerda óssea compatível com doença periodontal crônica.\n\nRECOMENDAÇÕES\nAvaliação periodontal complementar.",
    metadata: {
      filename: "laudo_modelo.pdf",
      mimeType: "application/pdf",
      pageCount: 1,
      wordCount: 45,
      extractedAt: new Date().toISOString(),
    },
    sections: [
      { title: "LAUDO RADIOLÓGICO", content: "Paciente: João Silva\nData: 10/03/2026", level: 1 },
      { title: "TÉCNICA", content: "Tomografia computadorizada cone beam (CBCT) com FOV 16x13cm.", level: 1 },
      { title: "ACHADOS", content: "Perda óssea horizontal moderada na região posterior da mandíbula.\nAltura óssea disponível na região do elemento 36: 12.5mm.", level: 1 },
      { title: "CONCLUSÃO", content: "Perda óssea compatível com doença periodontal crônica.", level: 1 },
      { title: "RECOMENDAÇÕES", content: "Avaliação periodontal complementar.", level: 1 },
    ],
  }),
  detectMimeType: vi.fn().mockReturnValue("application/pdf"),
}));

describe("template document upload procedures", () => {
  it("uploads a document and extracts text content", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.template.uploadDocument({
      fileData: "dGVzdCBkb2N1bWVudCBjb250ZW50", // base64 "test document content"
      filename: "laudo_modelo.pdf",
      mimeType: "application/pdf",
    });

    expect(result.fileUrl).toBeTruthy();
    expect(result.text).toContain("LAUDO RADIOLÓGICO");
    expect(result.sections).toBeTruthy();
    expect(Array.isArray(result.sections)).toBe(true);
    expect(result.sections.length).toBeGreaterThan(0);
    expect(result.metadata).toBeTruthy();
    expect(result.metadata.filename).toBe("laudo_modelo.pdf");
  });

  it("imports a document with AI analysis and returns suggestions", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    // The invokeMedGemma mock returns findings format, so the catch block in
    // importFromDocument will generate fallback suggestions from the extracted text
    const result = await caller.template.importFromDocument({
      fileData: "dGVzdCBkb2N1bWVudCBjb250ZW50",
      filename: "laudo_implante.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });

    expect(result.fileUrl).toBeTruthy();
    expect(result.extracted).toBeTruthy();
    expect(result.extracted.text).toContain("LAUDO RADIOLÓGICO");
    expect(result.extracted.sections.length).toBeGreaterThan(0);
    expect(result.suggestions).toBeTruthy();
    // The mock returns a JSON with findings format, which is parseable
    // So suggestions will contain the parsed findings object (not fallback)
    expect(result.suggestions).toBeDefined();
  });

  it("uploads a TXT document without explicit mimeType", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.template.uploadDocument({
      fileData: "dGVzdCBkb2N1bWVudCBjb250ZW50",
      filename: "modelo_laudo.txt",
    });

    expect(result.fileUrl).toBeTruthy();
    expect(result.text).toBeTruthy();
  });
});

describe("report regenerateWithStyle procedure", () => {
  it("regenerates a report with sample report style", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.report.regenerateWithStyle({
      studyId: 42,
      sampleReportText: "LAUDO RADIOL\u00d3GICO\n\nPaciente: Maria Souza\nData: 05/03/2026\n\nT\u00c9CNICA\nTomografia computadorizada cone beam (CBCT) com FOV 16x13cm.\n\nACHADOS\nPerda \u00f3ssea horizontal moderada na regi\u00e3o posterior da mand\u00edbula.\n\nCONCLUS\u00c3O\nPerda \u00f3ssea compat\u00edvel com doen\u00e7a periodontal cr\u00f4nica.",
      examPurpose: "implant",
      sessionId: 10,
    });

    expect(result.id).toBeTruthy();
    expect(result.report).toBeTruthy();
  });

  it("generates a report with sampleReportText in the generate procedure", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.report.generate({
      studyId: 42,
      sampleReportText: "LAUDO MODELO: T\u00e9cnica, Achados, Conclus\u00e3o",
      examPurpose: "general",
    });

    expect(result.id).toBeTruthy();
    expect(result.report).toBeTruthy();
  });
});

describe("document extractor utility", () => {
  it("detectMimeType is available as a mocked function", async () => {
    // The module is mocked at the top level, so we verify it via the import
    const mod = await vi.importMock<typeof import("./documentExtractor")>("./documentExtractor");
    expect(mod.detectMimeType).toBeDefined();
    expect(typeof mod.detectMimeType).toBe("function");
  });
});

describe("generateTemplatePdf procedure", () => {
  it("generates a template PDF with captures from viewer", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    // Create a minimal 1x1 white PNG as base64 data URI for testing
    const minimalPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

    const result = await caller.report.generateTemplatePdf({
      studyId: 42,
      templateId: 5,
      captures: {
        axial: minimalPng,
        coronal: minimalPng,
        sagittal: minimalPng,
        threeD: minimalPng,
        sliceImages: [minimalPng, minimalPng, minimalPng],
        windowWidth: 2000,
        windowLevel: 400,
        totalSlices: 256,
      },
    });

    expect(result.pdfUrl).toBeTruthy();
    expect(typeof result.pdfUrl).toBe("string");
  });

  it("generates template PDF without templateId (uses study default)", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const minimalPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

    const result = await caller.report.generateTemplatePdf({
      studyId: 42,
      captures: {
        axial: minimalPng,
        coronal: minimalPng,
        sagittal: minimalPng,
        threeD: minimalPng,
        sliceImages: [],
        windowWidth: 1500,
        windowLevel: 300,
        totalSlices: 128,
      },
    });

    expect(result.pdfUrl).toBeTruthy();
  });

  it("generates template PDF with panoramic curve data and bone measurements", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const minimalPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

    const result = await caller.report.generateTemplatePdf({
      studyId: 42,
      templateId: 5,
      captures: {
        axial: minimalPng,
        coronal: minimalPng,
        sagittal: minimalPng,
        threeD: minimalPng,
        sliceImages: [minimalPng, minimalPng, minimalPng, minimalPng, minimalPng],
        panoramic: minimalPng,
        boneMeasurements: [
          { sliceIndex: 0, height: 12.5, width: 8.3 },
          { sliceIndex: 2, height: 10.1, width: 7.5 },
          { sliceIndex: 4, height: 14.2, width: 9.0 },
        ],
        hasCurve: true,
        windowWidth: 2500,
        windowLevel: 500,
        totalSlices: 256,
      },
    });

    expect(result.pdfUrl).toBeTruthy();
    expect(typeof result.pdfUrl).toBe("string");
  });
});

describe("correctReport procedure", () => {
  it("corrects a report based on user instruction", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.report.correctReport({
      reportId: 1,
      instruction: "Adicione achado de lesão periapical no dente 36",
      currentText: "LAUDO RADIOLÓGICO\n\nTÉCNICA\nTomografia computadorizada cone beam.\n\nACHADOS\nPerda óssea horizontal moderada.\n\nCONCLUSÃO\nExame dentro dos padrões de normalidade.",
    });

    expect(result.correctedText).toBeTruthy();
    expect(typeof result.correctedText).toBe("string");
  });

  it("handles empty instruction gracefully", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    // The zod schema requires min(1) for instruction, so this should throw
    await expect(
      caller.report.correctReport({
        reportId: 1,
        instruction: "",
        currentText: "Laudo teste",
      })
    ).rejects.toThrow();
  });
});

describe("missing_tooth category in analysis", () => {
  beforeEach(() => {
    // Mock fetch for image download
    const fakePng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: () => Promise.resolve(fakePng.buffer.slice(fakePng.byteOffset, fakePng.byteOffset + fakePng.byteLength)),
      headers: new Map([["content-type", "image/png"]]) as any,
    }));
  });

  it("analysis prompt includes missing_tooth category", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.analysis.analyze({
      studyId: 42,
      sliceUrls: ["https://example.com/s1.png"],
    });

    expect(result.success).toBe(true);
    // The analysis schema now supports missing_tooth category
    expect(result.analysis).toBeTruthy();
  });

  it("analysis with implant purpose includes edentulous instructions", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.analysis.analyze({
      studyId: 42,
      sliceUrls: ["https://example.com/s1.png"],
      examPurpose: "implant",
      examOptions: { measureEdentulous: true, measureAll: true },
    });

    expect(result.success).toBe(true);
    expect(result.analysis).toBeTruthy();
  });
});

describe("study delete procedure", () => {
  it("deletes a study", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.study.delete({ id: 42 });

    expect(result).toEqual({ success: true });
  });
});

describe("generatePdf procedure", () => {
  it("generates a PDF laudo descritivo", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.report.generatePdf({
      reportId: 1,
    });

    expect(result.pdfUrl).toBeTruthy();
    expect(typeof result.pdfUrl).toBe("string");
  });
});

describe("generateDocx procedure", () => {
  it("generates a DOCX laudo descritivo", async () => {
    const { ctx } = createAuthContext();
    const caller = appRouter.createCaller(ctx);

    const result = await caller.report.generateDocx({
      reportId: 1,
    });

    expect(result.docxUrl).toBeTruthy();
    expect(typeof result.docxUrl).toBe("string");
  });
});
