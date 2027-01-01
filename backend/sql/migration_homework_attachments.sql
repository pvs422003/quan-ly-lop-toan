-- =====================================================================
-- MIGRATION SQL: HO TRO DINH KEM NHIEU ANH DE BAI KHI GIAO BTVN
-- Tuong thich MySQL 8.x, MariaDB va TiDB Cloud Serverless
-- Luu y: Bang nay cung duoc tu dong tao khi backend khoi dong (bootstrap)
-- =====================================================================

CREATE TABLE IF NOT EXISTS homework_attachments (
  id INT NOT NULL AUTO_INCREMENT,
  homework_id INT NOT NULL,
  image_url VARCHAR(500) NOT NULL,
  image_public_id VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_hw_attachments_homework (homework_id),
  CONSTRAINT fk_hw_attachments_homework FOREIGN KEY (homework_id) REFERENCES homeworks (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sao chep an toan cac anh de bai cu (neu co) tu bang homeworks sang homework_attachments
INSERT INTO homework_attachments (homework_id, image_url, image_public_id, created_at)
SELECT
  h.id,
  h.attachment_url,
  COALESCE(h.attachment_public_id, ''),
  h.created_at
FROM homeworks h
WHERE h.attachment_url IS NOT NULL
  AND h.attachment_url <> ''
  AND NOT EXISTS (
    SELECT 1
    FROM homework_attachments ha
    WHERE ha.homework_id = h.id
      AND ha.image_url = h.attachment_url
  );
