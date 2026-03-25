import { int, mysqlEnum, mysqlTable, text, timestamp, varchar, json, float, boolean } from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/** Sessão de análise - rastreia o fluxo wizard completo */
export const analysisSessions = mysqlTable("analysisSessions", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  /** Passo atual do wizard */
  currentStep: mysqlEnum("currentStep", [
    "exam_purpose", "report_template", "upload_dicom", "analyzing", "results"
  ]).default("exam_purpose").notNull(),
  /** Motivo/especialidade do exame */
  examPurpose: mysqlEnum("examPurpose", [
    "implant", "endodontics", "periodontics", "orthodontics",
    "third_molar", "pathology", "general"
  ]),
  /** Opções adicionais selecionadas (JSON) */
  examOptions: json("examOptions"),
  /** ID do template de laudo escolhido */
  reportTemplateId: int("reportTemplateId"),
  /** ID do estudo DICOM associado */
  studyId: int("studyId"),
  /** ID do laudo gerado */
  reportId: int("reportId"),
  /** Status geral */
  status: mysqlEnum("status", ["in_progress", "completed", "cancelled"]).default("in_progress").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type AnalysisSession = typeof analysisSessions.$inferSelect;
export type InsertAnalysisSession = typeof analysisSessions.$inferInsert;

/** Estudo DICOM (um upload de CT) */
export const studies = mysqlTable("studies", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  sessionId: int("sessionId"),
  patientName: varchar("patientName", { length: 256 }),
  patientId: varchar("patientId", { length: 128 }),
  patientBirthDate: varchar("patientBirthDate", { length: 32 }),
  patientSex: varchar("patientSex", { length: 8 }),
  studyDate: varchar("studyDate", { length: 32 }),
  studyDescription: varchar("studyDescription", { length: 512 }),
  institutionName: varchar("institutionName", { length: 256 }),
  referringPhysician: varchar("referringPhysician", { length: 256 }),
  studyInstanceUid: varchar("studyInstanceUid", { length: 128 }),
  modality: varchar("modality", { length: 16 }),
  sliceCount: int("sliceCount").default(0),
  status: mysqlEnum("status", ["uploading", "processing", "ready", "analyzing", "analyzed", "error"]).default("uploading").notNull(),
  sliceUrls: json("sliceUrls"),
  volumeMetadata: json("volumeMetadata"),
  thumbnailUrl: text("thumbnailUrl"),
  templateId: int("templateId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Study = typeof studies.$inferSelect;
export type InsertStudy = typeof studies.$inferInsert;

/** Achados/patologias detectadas pela IA */
export const findings = mysqlTable("findings", {
  id: int("id").autoincrement().primaryKey(),
  studyId: int("studyId").notNull(),
  category: mysqlEnum("category", [
    "lesion", "fracture", "crack", "bone_loss", "cyst", 
    "periapical", "impaction", "resorption", "calcification", "missing_tooth", "other"
  ]).notNull(),
  severity: mysqlEnum("severity", ["low", "medium", "high", "critical"]).default("medium").notNull(),
  description: text("description"),
  location: varchar("location", { length: 256 }),
  regionOfInterest: json("regionOfInterest"),
  confidence: float("confidence"),
  confirmed: boolean("confirmed").default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Finding = typeof findings.$inferSelect;
export type InsertFinding = typeof findings.$inferInsert;

/** Medições ósseas realizadas */
export const measurements = mysqlTable("measurements", {
  id: int("id").autoincrement().primaryKey(),
  studyId: int("studyId").notNull(),
  userId: int("userId").notNull(),
  type: mysqlEnum("type", ["distance", "angle", "area", "density"]).notNull(),
  label: varchar("label", { length: 128 }),
  value: float("value"),
  unit: varchar("unit", { length: 16 }),
  points: json("points"),
  sliceIndex: int("sliceIndex"),
  plane: mysqlEnum("plane", ["axial", "coronal", "sagittal", "transaxial"]),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Measurement = typeof measurements.$inferSelect;
export type InsertMeasurement = typeof measurements.$inferInsert;

/** Laudos radiológicos */
export const reports = mysqlTable("reports", {
  id: int("id").autoincrement().primaryKey(),
  studyId: int("studyId").notNull(),
  userId: int("userId").notNull(),
  sessionId: int("sessionId"),
  status: mysqlEnum("status", ["draft", "pending_review", "approved", "rejected"]).default("draft").notNull(),
  content: json("content"),
  fullText: text("fullText"),
  pdfUrl: text("pdfUrl"),
  docxUrl: text("docxUrl"),
  aiAnalysis: text("aiAnalysis"),
  conclusion: text("conclusion"),
  signedBy: varchar("signedBy", { length: 256 }),
  signedAt: timestamp("signedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Report = typeof reports.$inferSelect;
export type InsertReport = typeof reports.$inferInsert;

/** Templates/Modelos de exames para referência da IA */
export const examTemplates = mysqlTable("examTemplates", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  name: varchar("name", { length: 256 }).notNull(),
  description: text("description"),
  examType: mysqlEnum("examType", [
    "panoramic", "periapical", "cbct_full", "cbct_segmented",
    "atm", "sinus", "implant_planning", "orthodontic", "endodontic", "other"
  ]).default("cbct_full").notNull(),
  /** Especialidades para as quais este template é recomendado (JSON array) */
  specialties: json("specialties"),
  anatomicalRegion: varchar("anatomicalRegion", { length: 256 }),
  referenceImages: json("referenceImages"),
  reportStructure: json("reportStructure"),
  aiInstructions: text("aiInstructions"),
  checklist: json("checklist"),
  sampleReport: text("sampleReport"),
  terminology: json("terminology"),
  /** URL do PDF modelo visual (layout do exame) */
  templatePdfUrl: text("templatePdfUrl"),
  /** URL do logo da clínica/laboratório */
  logoUrl: text("logoUrl"),
  /** Nome da clínica/laboratório para cabeçalho */
  clinicName: varchar("clinicName", { length: 256 }),
  /** Endereço da clínica */
  clinicAddress: text("clinicAddress"),
  /** Telefone da clínica */
  clinicPhone: varchar("clinicPhone", { length: 64 }),
  /** Email da clínica */
  clinicEmail: varchar("clinicEmail", { length: 256 }),
  /** CRO do radiologista */
  radiologistCro: varchar("radiologistCro", { length: 64 }),
  /** Nome do radiologista */
  radiologistName: varchar("radiologistName", { length: 256 }),
  /** Texto de rodapé personalizado */
  footerText: text("footerText"),
  /** Cores do template (JSON: { primary, secondary, accent }) */
  themeColors: json("themeColors"),
  isPublic: boolean("isPublic").default(false),
  isActive: boolean("isActive").default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ExamTemplate = typeof examTemplates.$inferSelect;
export type InsertExamTemplate = typeof examTemplates.$inferInsert;
