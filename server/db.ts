import { eq, desc, and, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { 
  InsertUser, users, 
  studies, InsertStudy, Study,
  findings, InsertFinding,
  measurements, InsertMeasurement,
  reports, InsertReport,
  examTemplates, InsertExamTemplate,
  analysisSessions, InsertAnalysisSession,
} from "../drizzle/schema";
import { ENV } from './_core/env';

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

// ========== USER HELPERS ==========

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }
  const db = await getDb();
  if (!db) { console.warn("[Database] Cannot upsert user: database not available"); return; }
  try {
    const values: InsertUser = { openId: user.openId };
    const updateSet: Record<string, unknown> = {};
    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];
    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };
    textFields.forEach(assignNullable);
    if (user.lastSignedIn !== undefined) { values.lastSignedIn = user.lastSignedIn; updateSet.lastSignedIn = user.lastSignedIn; }
    if (user.role !== undefined) { values.role = user.role; updateSet.role = user.role; } 
    else if (user.openId === ENV.ownerOpenId) { values.role = 'admin'; updateSet.role = 'admin'; }
    if (!values.lastSignedIn) { values.lastSignedIn = new Date(); }
    if (Object.keys(updateSet).length === 0) { updateSet.lastSignedIn = new Date(); }
    await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
  } catch (error) { console.error("[Database] Failed to upsert user:", error); throw error; }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) { console.warn("[Database] Cannot get user: database not available"); return undefined; }
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

// ========== ANALYSIS SESSION HELPERS ==========

export async function createSession(data: InsertAnalysisSession) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(analysisSessions).values(data);
  return result[0].insertId;
}

export async function getSessionById(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.select().from(analysisSessions).where(eq(analysisSessions.id, id)).limit(1);
  return result[0] ?? null;
}

export async function getSessionsByUser(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.select().from(analysisSessions)
    .where(eq(analysisSessions.userId, userId))
    .orderBy(desc(analysisSessions.createdAt));
}

export async function updateSession(id: number, data: Partial<InsertAnalysisSession>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(analysisSessions).set(data).where(eq(analysisSessions.id, id));
}

// ========== STUDY HELPERS ==========

export async function createStudy(data: InsertStudy) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(studies).values(data);
  return result[0].insertId;
}

export async function getStudyById(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.select().from(studies).where(eq(studies.id, id)).limit(1);
  return result[0] ?? null;
}

export async function getStudiesByUser(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.select().from(studies).where(eq(studies.userId, userId)).orderBy(desc(studies.createdAt));
}

export async function updateStudy(id: number, data: Partial<InsertStudy>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(studies).set(data).where(eq(studies.id, id));
}

// ========== FINDING HELPERS ==========

export async function createFinding(data: InsertFinding) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(findings).values(data);
  return result[0].insertId;
}

export async function getFindingsByStudy(studyId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.select().from(findings).where(eq(findings.studyId, studyId)).orderBy(desc(findings.createdAt));
}

export async function updateFinding(id: number, data: Partial<InsertFinding>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(findings).set(data).where(eq(findings.id, id));
}

export async function deleteFinding(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(findings).where(eq(findings.id, id));
}

// ========== MEASUREMENT HELPERS ==========

export async function createMeasurement(data: InsertMeasurement) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(measurements).values(data);
  return result[0].insertId;
}

export async function getMeasurementsByStudy(studyId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.select().from(measurements).where(eq(measurements.studyId, studyId));
}

export async function deleteMeasurement(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.delete(measurements).where(eq(measurements.id, id));
}

// ========== REPORT HELPERS ==========

export async function createReport(data: InsertReport) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(reports).values(data);
  return result[0].insertId;
}

export async function getReportByStudy(studyId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.select().from(reports).where(eq(reports.studyId, studyId)).orderBy(desc(reports.createdAt)).limit(1);
  return result[0] ?? null;
}

export async function getReportsByUser(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.select().from(reports).where(eq(reports.userId, userId)).orderBy(desc(reports.createdAt));
}

export async function updateReport(id: number, data: Partial<InsertReport>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(reports).set(data).where(eq(reports.id, id));
}

// ========== EXAM TEMPLATE HELPERS ==========

export async function createTemplate(data: InsertExamTemplate) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.insert(examTemplates).values(data);
  return result[0].insertId;
}

export async function getTemplateById(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const result = await db.select().from(examTemplates).where(eq(examTemplates.id, id)).limit(1);
  return result[0] ?? null;
}

export async function getTemplatesByUser(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.select().from(examTemplates)
    .where(
      and(
        eq(examTemplates.isActive, true),
        or(
          eq(examTemplates.userId, userId),
          eq(examTemplates.isPublic, true)
        )
      )
    )
    .orderBy(desc(examTemplates.updatedAt));
}

export async function getAllActiveTemplates() {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.select().from(examTemplates)
    .where(eq(examTemplates.isActive, true))
    .orderBy(desc(examTemplates.updatedAt));
}

export async function updateTemplate(id: number, data: Partial<InsertExamTemplate>) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(examTemplates).set(data).where(eq(examTemplates.id, id));
}

export async function deleteTemplate(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  await db.update(examTemplates).set({ isActive: false }).where(eq(examTemplates.id, id));
}

export async function deleteStudy(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // Delete related data first
  await db.delete(findings).where(eq(findings.studyId, id));
  await db.delete(measurements).where(eq(measurements.studyId, id));
  await db.delete(reports).where(eq(reports.studyId, id));
  // Delete the study itself
  await db.delete(studies).where(eq(studies.id, id));
}
