import assert from "node:assert/strict";
import { TRPCError } from "@trpc/server";
import type { Context } from "../_core/context.js";
import { adminProcedure, protectedProcedure, router } from "../_core/trpc.js";

const stagingOrigin = "https://schrool-platform-staging-3583c1139100.herokuapp.com";

type Action = "prepared" | "approved" | "released";
type AuditEntry = { action: Action; actorId: number; at: string };

async function checkRefundPermissions() {
  if (process.env.APP_BASE_URL?.trim() !== stagingOrigin) {
    throw new Error("This refund permission simulation requires the Schrool staging origin.");
  }

  // This is an isolated fixture. The router is never mounted on the app router.
  const audit: AuditEntry[] = [];
  const active = protectedProcedure.use(({ ctx, next }) => {
    if (ctx.user.accountStatus !== "active") {
      throw new TRPCError({ code: "FORBIDDEN", message: "Active account required." });
    }
    return next();
  });
  const view = active.use(({ ctx, next }) => {
    if (!["admin", "super_admin"].includes(ctx.user.role)) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Refund record access required." });
    }
    return next();
  });
  const superAdmin = active.use(({ ctx, next }) => {
    if (ctx.user.role !== "super_admin") {
      throw new TRPCError({ code: "FORBIDDEN", message: "Super Admin access required." });
    }
    return next();
  });

  function record(action: Action, actorId: number, previous: Action | undefined) {
    if (audit.at(-1)?.action !== previous) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Refund action is out of order." });
    }
    audit.push({ action, actorId, at: new Date().toISOString() });
    return { status: action };
  }

  const simulation = router({
    view: view.query(() => audit.map(entry => ({ ...entry }))),
    prepare: adminProcedure.mutation(({ ctx }) => {
      if (ctx.user.accountStatus !== "active") {
        throw new TRPCError({ code: "FORBIDDEN", message: "Active account required." });
      }
      return record("prepared", ctx.user.id, undefined);
    }),
    approve: superAdmin.mutation(({ ctx }) => record("approved", ctx.user.id, "prepared")),
    release: superAdmin.mutation(({ ctx }) => record("released", ctx.user.id, "approved")),
  });

  function caller(role: string | null, id: number, accountStatus = "active") {
    // These are synthetic identities, with no application sessions or database accounts.
    const context: Context = {
      req: {} as Context["req"],
      res: {} as Context["res"],
      user: role ? { id, role, accountStatus, name: null, email: null } : null,
      sessionTokenHash: null,
    };
    return simulation.createCaller(context);
  }

  const admin = caller("admin", 1);
  const approver = caller("super_admin", 2);
  const releaser = caller("super_admin", 3);
  for (const role of ["teacher", "consultant", "parent", "student"]) {
    const other = caller(role, 4);
    await assert.rejects(other.view(), { code: "FORBIDDEN" });
    await assert.rejects(other.prepare(), { code: "FORBIDDEN" });
    await assert.rejects(other.approve(), { code: "FORBIDDEN" });
    await assert.rejects(other.release(), { code: "FORBIDDEN" });
  }
  await assert.rejects(caller(null, 0).view(), { code: "UNAUTHORIZED" });
  await assert.rejects(caller("admin", 1, "pending").prepare(), { code: "FORBIDDEN" });
  await assert.rejects(caller("super_admin", 2, "pending").release(), { code: "FORBIDDEN" });
  await assert.rejects(approver.approve(), { code: "PRECONDITION_FAILED" });
  assert.deepEqual(await admin.prepare(), { status: "prepared" });
  await assert.rejects(admin.approve(), { code: "FORBIDDEN" });
  await assert.rejects(admin.release(), { code: "FORBIDDEN" });
  await assert.rejects(releaser.release(), { code: "PRECONDITION_FAILED" });
  assert.deepEqual(await approver.approve(), { status: "approved" });
  await assert.rejects(admin.release(), { code: "FORBIDDEN" });
  assert.deepEqual(await releaser.release(), { status: "released" });
  await assert.rejects(releaser.release(), { code: "PRECONDITION_FAILED" });
  assert.deepEqual(await admin.view(), await approver.view());
  assert.deepEqual(audit.map(({ action, actorId }) => [action, actorId]), [
    ["prepared", 1], ["approved", 2], ["released", 3],
  ]);

  console.log("PASS: Admin prepared and viewed. Admin approval and release were denied.");
  console.log("PASS: Super Admin approved and simulated release. Out-of-order and duplicate release were denied.");
  console.log("PASS: Preparation, approval and release each recorded an actor and timestamp.");
  console.log("Simulation only: no HTTP routes, database writes or payment provider calls.");
}

checkRefundPermissions().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
