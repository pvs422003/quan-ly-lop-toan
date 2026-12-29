-- =====================================================================
-- MIGRATION SQL: BANG DIEM 5 COT & CONG CU CHAM / VE ANH BTVN
-- Tuong thich MySQL 8.x, MariaDB va TiDB Cloud Serverless
-- An toan du lieu: Khong xoa bang cu, khong ghi de anh bai lam goc
-- =====================================================================

-- 1. Tao bang diem student_scores (ho tro nhieu lan kiem tra trong cung 1 cot)
CREATE TABLE IF NOT EXISTS student_scores (
  id INT NOT NULL AUTO_INCREMENT,
  student_id INT NOT NULL,
  score_type ENUM('KTTX', 'KTGK1', 'KTGK2', 'KTCK1', 'KTCK2') NOT NULL,
  score DECIMAL(4, 2) NOT NULL,
  exam_date DATE NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_student_scores_lookup (student_id, score_type, exam_date),
  KEY idx_student_scores_updated (updated_at),
  CONSTRAINT fk_student_scores_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Chuyen du lieu diem kiem tra thu cu tu bang mock_scores (neu co) sang cot KTTX
-- Cau lenh an toan: chay lai nhieu lan khong bi nhan doi du lieu
INSERT INTO student_scores (student_id, score_type, score, exam_date, note, created_at, updated_at)
SELECT
  m.student_id,
  'KTTX' AS score_type,
  m.score,
  COALESCE(m.exam_date, DATE(m.created_at)) AS exam_date,
  m.note,
  m.created_at,
  m.created_at
FROM mock_scores m
WHERE NOT EXISTS (
  SELECT 1
  FROM student_scores ss
  WHERE ss.student_id = m.student_id
    AND ss.score = m.score
    AND ss.exam_date = COALESCE(m.exam_date, DATE(m.created_at))
    AND ss.note = m.note
);

-- 3. Bo sung cac cot luu ban cham / khoanh loi tren anh BTVN (giu nguyen image_url goc)
-- Luu y: Tach tung lenh ALTER TABLE doc lap de tuong thich 100% ca TiDB Cloud lan MySQL 8.0
ALTER TABLE homework_submission_images ADD COLUMN annotated_image_url VARCHAR(500) DEFAULT NULL;
ALTER TABLE homework_submission_images ADD COLUMN annotated_public_id VARCHAR(255) DEFAULT NULL;
ALTER TABLE homework_submission_images ADD COLUMN annotated_at DATETIME DEFAULT NULL;
ALTER TABLE homework_submission_images ADD COLUMN updated_at DATETIME DEFAULT NULL;
