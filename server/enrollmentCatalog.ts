import { eliteCourseRules } from "../shared/eliteCourseRules.js";
// Server-only catalogue. Never import this module into src/ or shared/.
// Elite quotes must be returned only by an authorised enrolment endpoint.
export type EnrollmentTier = "standard" | "elite";
export type PaymentOption = "full" | "deposit50" | "deposit25";
export const ENROLLMENT_CATALOG_VERSION = "Y56-2026-11-03-v1";

export interface PaymentPart {
  monthOffset: number;
  courseAmountCents: number;
  administrationFeeCents: number;
  amountCents: number;
}

const secondaryCourses = {
  year7: { name: "Math II Year 7", lessonCount: 28, standardPriceCents: 89700, elitePriceCents: 648700, tutoringWeeks: 32 },
  year8: { name: "Math III Year 8", lessonCount: null, standardPriceCents: 94700, elitePriceCents: 688700, tutoringWeeks: 39 },
  year9: { name: "Math IV Year 9", lessonCount: null, standardPriceCents: 99700, elitePriceCents: 698700, tutoringWeeks: 42 },
} as const;

export type SecondaryCourseKey = keyof typeof secondaryCourses;
export const enrollmentCourseKeys = ["year5-6", "year7", "year8", "year9"] as const;
export type EnrollmentCourseKey = typeof enrollmentCourseKeys[number];

export function getEnrollmentQuote(courseKey: EnrollmentCourseKey, tier: EnrollmentTier, option: PaymentOption) {
  return courseKey === "year5-6" ? getYear56Quote(tier, option) : getSecondaryCourseQuote(courseKey, tier, option);
}

function getPaymentQuote(basePriceCents: number, tier: EnrollmentTier, option: PaymentOption) {
  if (tier !== "standard" && tier !== "elite") {
    throw new Error("Invalid enrolment product.");
  }
  const schedule: PaymentPart[] = [];
  const add = (monthOffset: number, courseAmountCents: number, administrationFeeCents = 0) => {
    schedule.push({ monthOffset, courseAmountCents, administrationFeeCents,
      amountCents: courseAmountCents + administrationFeeCents });
  };
  if (option === "full") {
    add(0, Math.round(basePriceCents * 95 / 100));
  } else if (option === "deposit50") {
    const deposit = Math.round(basePriceCents / 2);
    add(0, deposit);
    const remaining = basePriceCents - deposit;
    if (tier === "standard") {
      add(1, remaining, 3000);
    } else {
      const first = Math.round(remaining / 2);
      add(1, first, 3000);
      add(2, remaining - first, 3000);
    }
  } else if (option === "deposit25" && tier === "elite") {
    const deposit = Math.round(basePriceCents / 4);
    add(0, deposit);
    const remaining = basePriceCents - deposit;
    const instalment = Math.round(remaining / 5);
    for (let month = 1; month <= 5; month++) {
      add(month, month === 5 ? remaining - instalment * 4 : instalment, 3000);
    }
  } else {
    throw new Error("This payment option is not available for the selected product.");
  }
  return {
    basePriceCents,
    discountCents: option === "full" ? basePriceCents - schedule[0].courseAmountCents : 0,
    administrationFeeTotalCents: schedule.reduce((total, part) => total + part.administrationFeeCents, 0),
    totalPayableCents: schedule.reduce((total, part) => total + part.amountCents, 0),
    dueNowCents: schedule[0].amountCents,
    schedule,
  };
}

function getExtraSessionPolicy(tier: EnrollmentTier) {
  return tier === "elite"
      ? "Tutor explains the need through internal parent messaging. Parent agrees to the fee and time. A linked administrator note is recorded. The additional session supplements the regular schedule and is invoiced after completion."
      : null;
}

export function getYear56Quote(tier: EnrollmentTier, option: PaymentOption) {
  return {
    catalogVersion: ENROLLMENT_CATALOG_VERSION,
    courseKey: "year5-6" as const,
    courseName: "Math I Year 5/6",
    tier,
    paymentOption: option,
    currency: "AUD" as const,
    lessonCount: eliteCourseRules("year5-6")!.lessonCount,
    accessMonthsFromEnrolment: tier === "standard" ? 12 : null,
    sessionsPerLesson: tier === "elite" ? 2 : 0,
    weeklySessions: tier === "elite" ? 2 : 0,
    includedZoomSessions: tier === "elite" ? eliteCourseRules("year5-6")!.sessionCount : 0,
    studentCreatedQuestionsPerLesson: tier === "elite" ? 5 : 0,
    requiresTutorApproval: tier === "elite",
    phoneSupport: tier === "standard"
      ? { months: 3, minutesPerWeek: 30, unusedMinutesAccumulate: false }
      : null,
    extraSessionPolicy: getExtraSessionPolicy(tier),
    ...getPaymentQuote(tier === "standard" ? 74900 : 598700, tier, option),
  };
}

export function getSecondaryCourseQuote(courseKey: SecondaryCourseKey, tier: EnrollmentTier, option: PaymentOption) {
  const course = secondaryCourses[courseKey];
  const elite = tier === "elite";
  const delivery = eliteCourseRules(courseKey);
  return {
    catalogVersion: courseKey === "year7" && elite ? "Y7-elite-56-sessions-v1" : "Y7-Y9-2026-11-30-v1",
    courseKey,
    courseName: course.name,
    tier,
    paymentOption: option,
    currency: "AUD" as const,
    lessonCount: course.lessonCount,
    accessMonthsFromEnrolment: elite ? null : 12,
    tutoringWeeks: elite ? (delivery?.lessonCount ?? course.tutoringWeeks) : 0,
    weeklySessions: elite ? 2 : 0,
    includedZoomSessions: elite ? (delivery?.sessionCount ?? course.tutoringWeeks * 2) : 0,
    phoneSupport: !elite ? { months: 3, minutesPerWeek: 30, unusedMinutesAccumulate: false } : null,
    extraSessionPolicy: getExtraSessionPolicy(tier),
    includedResourcesWeeks: elite ? course.tutoringWeeks + 1 : 0,
    ...getPaymentQuote(elite ? course.elitePriceCents : course.standardPriceCents, tier, option),
  };
}
