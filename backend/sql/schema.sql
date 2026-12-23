-- Luoc do CSDL Quan ly lop hoc them mon Toan (Lop 6 - Lop 9)
-- Tuong thich Aiven MySQL (moi bang deu co PRIMARY KEY tuong minh)
-- Tat ca cot DATETIME duoc luu theo mui gio Viet Nam: Asia/Ho_Chi_Minh (UTC+7)

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(64) NOT NULL,
  setting_value VARCHAR(255) NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
  CONSTRAINT fk_mock_scores_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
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
  KEY idx_attendance_date (session_date),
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
  KEY idx_homeworks_due (due_at)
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
  CONSTRAINT fk_hw_targets_homework FOREIGN KEY (homework_id) REFERENCES homeworks (id) ON DELETE CASCADE,
  CONSTRAINT fk_hw_targets_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS homework_submission_images (
  id INT NOT NULL AUTO_INCREMENT,
  homework_target_id INT NOT NULL,
  image_url VARCHAR(500) NOT NULL,
  image_public_id VARCHAR(255) NOT NULL,
  uploaded_at DATETIME NOT NULL,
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
  file_type ENUM('image', 'word') NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size INT NOT NULL,
  file_url VARCHAR(500) NOT NULL,
  public_id VARCHAR(255) NOT NULL,
  resource_type VARCHAR(30) NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_materials_grade (grade)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
