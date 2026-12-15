import { TRPCError } from "@trpc/server";

export function requireMatchingEliteAgreement(snapshot: string | null, sessionCount: number) {
  // Older agreements can explicitly promise a different package. Keep the
  // signed record intact and let Admin reconcile it before booking or closing.
  let includedZoomSessions: unknown;
  try {
    includedZoomSessions = snapshot ? JSON.parse(snapshot)?.quote?.includedZoomSessions : undefined;
  } catch {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Review the saved Elite agreement before continuing." });
  }
  if (includedZoomSessions !== undefined && includedZoomSessions !== sessionCount) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "The saved Elite agreement has a different session count. Admin must reconcile it before continuing.",
    });
  }
}
