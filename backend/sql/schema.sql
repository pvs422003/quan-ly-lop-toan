-- Luoc do CSDL Quan ly lop hoc them mon Toan (Lop 6 - Lop 9)
-- Tuong thich MySQL 8 / TiDB Cloud (moi bang deu co PRIMARY KEY va INDEX toi uu truy van)
-- Tat ca cot DATETIME duoc luu theo mui gio Viet Nam: Asia/Ho_Chi_Minh (UTC+7)

CREATE TABLE IF NOT EXISTS users (
  id INT NOT NULL AUTO_INCREMENT,
  username VARCHAR(50) NOT NULL,
  pin_hash VARCHAR(255) NOT NULL,
  role ENUM('admin', 'student') NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS students (
  id INT NOT NULL AUTO_INCREMENT,
  user_id INT NOT NULL,
  full_name VARCHAR(120) NOT NULL,
  grade TINYINT NOT NULL,
  school VARCHAR(150) NOT NULL DEFAULT '',
  student_phone VARCHAR(25) NOT NULL DEFAULT '',
  parent_phone VARCHAR(25) NOT NULL DEFAULT '',
  address VARCHAR(255) NOT NULL DEFAULT '',
  current_cycle_number INT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_students_user_id (user_id),
  KEY idx_students_grade (grade),
  KEY idx_students_grade_name (grade, full_name),
  CONSTRAINT fk_students_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_schedules (
  id INT NOT NULL AUTO_INCREMENT,
  student_id INT NOT NULL,
  day_of_week TINYINT NOT NULL,
  start_time VARCHAR(5) NOT NULL,
  end_time VARCHAR(5) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_schedules_student (student_id),
  KEY idx_schedules_day (day_of_week),
  KEY idx_schedules_day_start (day_of_week, start_time),
  CONSTRAINT fk_schedules_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mock_scores (
  id INT NOT NULL AUTO_INCREMENT,
  student_id INT NOT NULL,
  score DECIMAL(4, 2) NOT NULL,
  exam_date DATE DEFAULT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_mock_scores_student (student_id),
  KEY idx_mock_scores_student_date (student_id, exam_date),
  CONSTRAINT fk_mock_scores_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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

CREATE TABLE IF NOT EXISTS tuition_cycles (
  id INT NOT NULL AUTO_INCREMENT,
  student_id INT NOT NULL,
  cycle_number INT NOT NULL,
  sessions_count INT NOT NULL,
  started_at DATETIME DEFAULT NULL,
  closed_at DATETIME NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_cycles_student (student_id),
  KEY idx_cycles_student_num (student_id, cycle_number),
  CONSTRAINT fk_cycles_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attendance_sessions (
  id INT NOT NULL AUTO_INCREMENT,
  student_id INT NOT NULL,
  tuition_cycle_id INT DEFAULT NULL,
  attended_at DATETIME NOT NULL,
  session_date DATE NOT NULL,
  schedule_slot VARCHAR(30) NOT NULL DEFAULT '',
  session_type ENUM('regular', 'extra', 'makeup') NOT NULL DEFAULT 'regular',
  image_url VARCHAR(500) DEFAULT NULL,
  image_public_id VARCHAR(255) DEFAULT NULL,
  note VARCHAR(500) NOT NULL DEFAULT '',
  client_request_id VARCHAR(64) DEFAULT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_request_id (client_request_id),
  KEY idx_attendance_student_cycle (student_id, tuition_cycle_id),
  KEY idx_attendance_student_cycle_at (student_id, tuition_cycle_id, attended_at),
  KEY idx_attendance_date (session_date),
  KEY idx_attendance_updated (updated_at),
  CONSTRAINT fk_attendance_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_attendance_cycle FOREIGN KEY (tuition_cycle_id) REFERENCES tuition_cycles (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS homeworks (
  id INT NOT NULL AUTO_INCREMENT,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  due_at DATETIME NOT NULL,
  target_type ENUM('grade', 'custom') NOT NULL,
  target_grade TINYINT DEFAULT NULL,
  attachment_url VARCHAR(500) DEFAULT NULL,
  attachment_public_id VARCHAR(255) DEFAULT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_homeworks_due (due_at),
  KEY idx_homeworks_created (created_at),
  KEY idx_homeworks_grade (target_grade)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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

CREATE TABLE IF NOT EXISTS homework_targets (
  id INT NOT NULL AUTO_INCREMENT,
  homework_id INT NOT NULL,
  student_id INT NOT NULL,
  status ENUM('pending', 'submitted', 'reviewed') NOT NULL DEFAULT 'pending',
  submitted_at DATETIME DEFAULT NULL,
  teacher_comment TEXT DEFAULT NULL,
  reviewed_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_homework_student (homework_id, student_id),
  KEY idx_hw_targets_student (student_id),
  KEY idx_hw_targets_status (status),
  KEY idx_hw_targets_student_status (student_id, status),
  KEY idx_hw_targets_submitted (submitted_at),
  CONSTRAINT fk_hw_targets_homework FOREIGN KEY (homework_id) REFERENCES homeworks (id) ON DELETE CASCADE,
  CONSTRAINT fk_hw_targets_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS homework_submission_images (
  id INT NOT NULL AUTO_INCREMENT,
  homework_target_id INT NOT NULL,
  image_url VARCHAR(500) NOT NULL,
  image_public_id VARCHAR(255) NOT NULL,
  annotated_image_url VARCHAR(500) DEFAULT NULL,
  annotated_public_id VARCHAR(255) DEFAULT NULL,
  annotated_at DATETIME DEFAULT NULL,
  uploaded_at DATETIME NOT NULL,
  updated_at DATETIME DEFAULT NULL,
  PRIMARY KEY (id),
  KEY idx_hw_images_target (homework_target_id),
  CONSTRAINT fk_hw_images_target FOREIGN KEY (homework_target_id) REFERENCES homework_targets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS materials (
  id INT NOT NULL AUTO_INCREMENT,
  grade TINYINT NOT NULL,
  note VARCHAR(255) NOT NULL,
  original_filename VARCHAR(255) NOT NULL,
  file_ext VARCHAR(15) NOT NULL,
  file_type ENUM('image', 'word', 'pdf') NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size INT NOT NULL,
  file_url VARCHAR(500) NOT NULL,
  public_id VARCHAR(255) NOT NULL,
  resource_type VARCHAR(30) NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_materials_grade (grade),
  KEY idx_materials_grade_created (grade, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
