/**
 * Main application router — orchestrates all sub-routers.
 *
 * Sub-routers (extracted for maintainability):
 *   server/studyRouter.ts    — study, finding, measurement
 *   server/analysisRouter.ts — MedGemma CBCT analysis
 *   server/templateRouter.ts — exam templates
 *   server/reportRouter.ts   — report generation, PDF/DOCX, AI correction
 */
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import * as db from "./db";
import { getMedGemmaStatus } from "./medgemma";

import { studyRouter, findingRouter, measurementRouter } from "./studyRouter";
import { analysisRouter } from "./analysisRouter";
import { templateRouter } from "./templateRouter";
import { reportRouter } from "./reportRouter";

export const appRouter = router({
  system: systemRouter,

  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  ai: router({
    status: protectedProcedure.query(() => getMedGemmaStatus()),
  }),

  session: router({
    create: protectedProcedure.mutation(async ({ ctx }) => {
      const id = await db.createSession({
        userId: ctx.user.id,
        currentStep: "exam_purpose",
        status: "in_progress",
      });
      return { id };
    }),

    getById: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => db.getSessionById(input.id)),

    list: protectedProcedure.query(async ({ ctx }) => db.getSessionsByUser(ctx.user.id)),

    updatePurpose: protectedProcedure
      .input(z.object({
        sessionId: z.number(),
        examPurpose: z.enum(["implant","endodontics","periodontics","orthodontics","third_molar","pathology","general"]),
        examOptions: z.any().optional(),
      }))
      .mutation(async ({ input }) => {
        await db.updateSession(input.sessionId, {
          examPurpose: input.examPurpose,
          examOptions: input.examOptions,
          currentStep: "report_template",
        });
        return { success: true };
      }),

    selectTemplate: protectedProcedure
      .input(z.object({ sessionId: z.number(), reportTemplateId: z.number().nullable() }))
      .mutation(async ({ input }) => {
        await db.updateSession(input.sessionId, {
          reportTemplateId: input.reportTemplateId,
          currentStep: "upload_dicom",
        });
        return { success: true };
      }),

    linkStudy: protectedProcedure
      .input(z.object({ sessionId: z.number(), studyId: z.number() }))
      .mutation(async ({ input }) => {
        await db.updateSession(input.sessionId, {
          studyId: input.studyId,
          currentStep: "analyzing",
        });
        return { success: true };
      }),

    complete: protectedProcedure
      .input(z.object({ sessionId: z.number(), reportId: z.number().optional() }))
      .mutation(async ({ input }) => {
        await db.updateSession(input.sessionId, {
          reportId: input.reportId,
          currentStep: "results",
          status: "completed",
        });
        return { success: true };
      }),
  }),

  study:       studyRouter,
  analysis:    analysisRouter,
  finding:     findingRouter,
  measurement: measurementRouter,
  template:    templateRouter,
  report:      reportRouter,
});

export type AppRouter = typeof appRouter;
