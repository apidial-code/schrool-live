const lessonCounts = {
  "year5-6": 23,
  year7: 28,
} as const;

export const eliteCourseLevels = Object.keys(lessonCounts) as Array<keyof typeof lessonCounts>;
export const eliteSessionsPerLesson = 2;

export function eliteCourseRules(yearLevel: string) {
  if (!Object.hasOwn(lessonCounts, yearLevel)) return undefined;
  const lessonCount = lessonCounts[yearLevel as keyof typeof lessonCounts];
  return { lessonCount, sessionCount: lessonCount * eliteSessionsPerLesson };
}

export function isGuidedConstruction(yearLevel: string, lesson: { orderIndex: number | null; title: string | null }) {
  return yearLevel === "year7" && lesson.orderIndex === 21 && lesson.title === "Construction in Geometry";
}
