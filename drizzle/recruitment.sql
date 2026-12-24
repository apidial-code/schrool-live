CREATE TABLE IF NOT EXISTS recruitment_applications (
  id VARCHAR(36) PRIMARY KEY,
  role VARCHAR(16) NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL,
  location VARCHAR(160) NOT NULL,
  experience TEXT NOT NULL,
  role_detail TEXT NOT NULL,
  availability TEXT NOT NULL,
  source VARCHAR(40) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'new',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reply_body TEXT NULL,
  replied_by INT NULL,
  replied_at TIMESTAMP NULL,
  INDEX recruitment_status_created (status, created_at),
  INDEX recruitment_role_created (role, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
