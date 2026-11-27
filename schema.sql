CREATE TABLE IF NOT EXISTS students (
  id BIGSERIAL PRIMARY KEY,
  login_id TEXT UNIQUE NOT NULL,
  roll_number TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT 'ECE',
  cgpa NUMERIC(3,2) NOT NULL DEFAULT 0,
  sgpa NUMERIC(3,2) NOT NULL DEFAULT 0,
  credits INTEGER NOT NULL DEFAULT 0,
  fee_due_paise BIGINT NOT NULL DEFAULT 0 CHECK (fee_due_paise >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS teachers (
  id BIGSERIAL PRIMARY KEY,
  full_name TEXT NOT NULL UNIQUE,
  designation TEXT NOT NULL,
  email TEXT NOT NULL,
  office TEXT NOT NULL,
  office_hours TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS subjects (
  id BIGSERIAL PRIMARY KEY,
  subject_name TEXT NOT NULL,
  subject_code TEXT NOT NULL UNIQUE,
  credits INTEGER NOT NULL,
  teacher_id BIGINT REFERENCES teachers(id)
);
CREATE TABLE IF NOT EXISTS attendance (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  present INTEGER NOT NULL,
  conducted INTEGER NOT NULL,
  UNIQUE(student_id, subject_id), CHECK(present >= 0 AND conducted >= present)
);
CREATE TABLE IF NOT EXISTS results (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  semester INTEGER NOT NULL,
  subject_name TEXT NOT NULL,
  subject_code TEXT NOT NULL UNIQUE,
  credits INTEGER NOT NULL,
  grade TEXT NOT NULL,
  grade_points INTEGER NOT NULL,
  UNIQUE(student_id, semester, subject_code)
);
CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY,
  student_id BIGINT NOT NULL REFERENCES students(id),
  razorpay_order_id TEXT UNIQUE NOT NULL,
  razorpay_payment_id TEXT UNIQUE,
  amount_paise BIGINT NOT NULL CHECK(amount_paise > 0),
  purpose TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'created' CHECK(status IN ('created','verified','failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS attendance_student_idx ON attendance(student_id);
CREATE INDEX IF NOT EXISTS results_student_semester_idx ON results(student_id, semester);
CREATE INDEX IF NOT EXISTS payments_student_idx ON payments(student_id, created_at DESC);
