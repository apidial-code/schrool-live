import mysql from "mysql2/promise";

const [mode, ...extra] = process.argv.slice(2);
if (extra.length || !["--preview", "--apply"].includes(mode)) {
  throw new Error("Use --preview or --apply.");
}
if (
  process.env.APP_BASE_URL?.trim() !== "https://schrool-platform-staging-3583c1139100.herokuapp.com" ||
  !process.env.JAWSDB_URL ||
  process.env.DATABASE_URL !== process.env.JAWSDB_URL
) throw new Error("Staging configuration check failed.");

const db = await mysql.createConnection(process.env.JAWSDB_URL);
try {
  const [lessons] = await db.execute(
    "SELECT id FROM lessons WHERE (id = 90 AND course_id = 5 AND order_index = 5 AND title = ?) OR (id = 126 AND course_id = 6 AND order_index = 2 AND title = ?)",
    ["Significant Figures and Accuracy in Calculations", "Significant Figures and Rounding at the End"],
  );
  if (lessons.length !== 2) throw new Error("Significant Figures lesson IDs do not match staging.");

  const [columns] = await db.query("SHOW COLUMNS FROM revision_assignments LIKE 'core_lesson_id'");
  const [indexes] = await db.query("SHOW INDEX FROM revision_assignments");
  const unique = new Map();
  for (const index of indexes.filter(row => row.Non_unique === 0)) {
    const fields = unique.get(index.Key_name) ?? [];
    fields[index.Seq_in_index - 1] = index.Column_name;
    unique.set(index.Key_name, fields);
  }
  const legacy = Array.from(unique).filter(([, fields]) => fields.join(",") === "enrollment_id");
  const composite = unique.get("revision_enrollment_core_lesson")?.join(",") === "enrollment_id,core_lesson_id";
  if (columns.length && composite && !legacy.length) {
    console.log("Revision assignments already support multiple lessons per enrolment.");
  } else {
    if (columns.length || legacy.length !== 1 || unique.has("revision_enrollment_core_lesson")) {
      throw new Error("Unexpected revision assignment schema.");
    }
    if (mode === "--preview") {
      console.log("PREVIEW: would add lesson-specific assignments and preserve existing revision records.");
    } else {
      const index = db.escapeId(legacy[0][0]);
      await db.query(`ALTER TABLE revision_assignments
        ADD COLUMN core_lesson_id INT NOT NULL DEFAULT 0,
        DROP INDEX ${index},
        ADD UNIQUE INDEX revision_enrollment_core_lesson (enrollment_id, core_lesson_id)`);
      console.log("Revision assignments now support multiple lessons per enrolment.");
    }
  }
} finally {
  await db.end();
}
