/**
 * Study, Finding and Measurement routers
 * Extracted from routers.ts for maintainability.
 */
import { protectedProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import * as db from "./db";
import { storagePut } from "./storage";
import { nanoid } from "nanoid";

export const studyRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    return db.getStudiesByUser(ctx.user.id);
  }),

  getById: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ input }) => {
      return db.getStudyById(input.id);
    }),

  create: protectedProcedure
    .input(z.object({
      patientName: z.string().optional(),
      patientId: z.string().optional(),
      patientBirthDate: z.string().optional(),
      patientSex: z.string().optional(),
      studyDate: z.string().optional(),
      studyDescription: z.string().optional(),
      institutionName: z.string().optional(),
      referringPhysician: z.string().optional(),
      studyInstanceUid: z.string().optional(),
      modality: z.string().optional(),
      templateId: z.number().optional(),
      sessionId: z.number().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const studyId = await db.createStudy({ userId: ctx.user.id, ...input });
      return { id: studyId };
    }),

  uploadSlice: protectedProcedure
    .input(z.object({
      studyId: z.number(),
      sliceIndex: z.number(),
      imageData: z.string(),
      metadata: z.any().optional(),
    }))
    .mutation(async ({ input }) => {
      const buffer = Buffer.from(input.imageData, "base64");
      const fileKey = `studies/${input.studyId}/slices/slice_${String(input.sliceIndex).padStart(4, "0")}_${nanoid(6)}.png`;
      const { url } = await storagePut(fileKey, buffer, "image/png");
      return { url, sliceIndex: input.sliceIndex };
    }),

  updateSlices: protectedProcedure
    .input(z.object({
      studyId: z.number(),
      sliceUrls: z.array(z.string()),
      volumeMetadata: z.any().optional(),
      sliceCount: z.number().optional(),
      thumbnailUrl: z.string().optional(),
    }))
    .mutation(async ({ input }) => {
      await db.updateStudy(input.studyId, {
        sliceUrls: input.sliceUrls,
        volumeMetadata: input.volumeMetadata,
        sliceCount: input.sliceCount,
        thumbnailUrl: input.thumbnailUrl,
        status: "ready",
      });
      return { success: true };
    }),

  updateStatus: protectedProcedure
    .input(z.object({
      studyId: z.number(),
      status: z.enum(["uploading", "processing", "ready", "analyzing", "analyzed", "error"]),
    }))
    .mutation(async ({ input }) => {
      await db.updateStudy(input.studyId, { status: input.status });
      return { success: true };
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const study = await db.getStudyById(input.id);
      if (!study || study.userId !== ctx.user.id) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Estudo não encontrado" });
      }
      await db.deleteStudy(input.id);
      return { success: true };
    }),
});

export const findingRouter = router({
  listByStudy: protectedProcedure
    .input(z.object({ studyId: z.number() }))
    .query(async ({ input }) => db.getFindingsByStudy(input.studyId)),

  confirm: protectedProcedure
    .input(z.object({ id: z.number(), confirmed: z.boolean() }))
    .mutation(async ({ input }) => {
      await db.updateFinding(input.id, { confirmed: input.confirmed });
      return { success: true };
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await db.deleteFinding(input.id);
      return { success: true };
    }),
});

export const measurementRouter = router({
  listByStudy: protectedProcedure
    .input(z.object({ studyId: z.number() }))
    .query(async ({ input }) => db.getMeasurementsByStudy(input.studyId)),

  create: protectedProcedure
    .input(z.object({
      studyId: z.number(),
      type: z.enum(["distance", "angle", "area", "density"]),
      label: z.string().optional(),
      value: z.number(),
      unit: z.string().optional(),
      points: z.any(),
      sliceIndex: z.number().optional(),
      plane: z.enum(["axial", "coronal", "sagittal", "transaxial"]).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const id = await db.createMeasurement({ ...input, userId: ctx.user.id });
      return { id };
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => {
      await db.deleteMeasurement(input.id);
      return { success: true };
    }),
});
