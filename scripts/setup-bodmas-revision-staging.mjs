import mysql from "mysql2/promise";

if (
  process.env.APP_BASE_URL?.trim() !== "https://schrool-platform-staging-3583c1139100.herokuapp.com" ||
  !process.env.JAWSDB_URL ||
  process.env.DATABASE_URL !== process.env.JAWSDB_URL
) throw new Error("Staging configuration check failed");

const mode = process.argv[2];
if (mode !== "--preview" && mode !== "--apply") throw new Error("Use --preview or --apply.");
const db = await mysql.createConnection(process.env.JAWSDB_URL);
try {
  const [rows] = await db.execute(
    "SELECT id, title FROM lessons WHERE (id = 8 AND course_id = 2 AND order_index = 6) OR (id = 42 AND course_id = 3 AND order_index = 17)"
  );
  console.table(rows);
  if (rows.length !== 2 ||
      rows.find(row => row.id === 8)?.title !== "Combination of All Principles BODMAS" ||
      rows.find(row => row.id === 42)?.title !== "Substitution and Simple Formulae") {
    throw new Error("Pilot lesson check failed");
  }
  const [questions] = await db.execute(
    "SELECT COUNT(*) AS total FROM lesson_questions WHERE lesson_id = 8 AND difficulty = 'easy'"
  );
  if (questions[0].total !== 10) throw new Error("Expected ten Easy BODMAS questions");
  const [eligible] = await db.execute(
    `SELECT COUNT(*) AS total
      FROM elite_allocations a
      JOIN enrollments e ON e.id = a.enrollment_id
      JOIN users student ON student.id = e.student_id AND student.role = 'student' AND student.account_status = 'active'
      JOIN users tutor ON tutor.id = a.teacher_id AND tutor.role = 'teacher' AND tutor.account_status = 'active'
      WHERE e.course_id = 3 AND e.tier = 'elite' AND e.status = 'active' AND e.payment_status = 'paid'
        AND (e.access_ends_at IS NULL OR e.access_ends_at > CURRENT_TIMESTAMP)`
  );
  console.log("Eligible Year 7 tutor allocations:", eligible[0].total);
  if (mode === "--apply") {
    await db.execute(`CREATE TABLE IF NOT EXISTS revision_assignments (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      enrollment_id INT NOT NULL UNIQUE,
      reason VARCHAR(255) NOT NULL,
      completed_at TIMESTAMP NULL DEFAULT NULL
    ) ENGINE=InnoDB`);
    console.log("Revision assignment storage is ready.");
  } else {
    console.log("Preview passed. Apply will create revision assignment storage if needed.");
  }
} finally {
  await db.end();
}
