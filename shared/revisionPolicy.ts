export const revisionPassScore = 8;

const bodmas = {
  key: "year-5-6-bodmas",
  courseId: 2,
  lessonId: 8,
  title: "Year 5/6 BODMAS",
  reason: "Practise the order of operations before returning to substitution.",
} as const;

export function revisionRecommendation(yearLevel: number, lessonNumber: number) {
  return yearLevel === 7 && lessonNumber === 17 ? bodmas : undefined;
}

type SubmittedAttempt = {
  yearLevel: number;
  lessonNumber: number;
  difficulty: "easy" | "medium" | "challenging";
  validScore: number;
  submissionNumberForDifficulty: number;
  // Populate only from a question or response that distinguishes this skill.
  diagnosedSkill?: "order-of-operations";
};

export function revisionDecision(attempt: SubmittedAttempt) {
  const firstEasyBelowPass =
    attempt.difficulty === "easy" &&
    attempt.submissionNumberForDifficulty === 1 &&
    attempt.validScore < revisionPassScore;
  const fourthSubmission = attempt.submissionNumberForDifficulty === 4;

  if (!firstEasyBelowPass && !fourthSubmission) return { action: "none" } as const;

  const reason = firstEasyBelowPass ? "first-easy-below-pass" : "fourth-submission";
  const recommendation = revisionRecommendation(attempt.yearLevel, attempt.lessonNumber);

  if (recommendation && attempt.diagnosedSkill === "order-of-operations") {
    return { action: "assign", reason, recommendation } as const;
  }
  return { action: "review", reason, recommendation } as const;
}

export function hasPassedRevision(validScore: number) {
  return validScore >= revisionPassScore;
}
