-- Skema PostgreSQL untuk Supabase (PustakaSekolah)
-- Catatan: Aplikasi juga otomatis menjalankan CREATE TABLE IF NOT EXISTS saat startup pertama,
-- namun file ini dapat dijalankan langsung di Supabase SQL Editor bila diperlukan.

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS racks (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS books (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  publisher TEXT NOT NULL,
  isbn TEXT NOT NULL UNIQUE,
  publish_year INTEGER NOT NULL,
  cover_url TEXT NOT NULL DEFAULT '',
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  rack_id INTEGER NOT NULL REFERENCES racks(id) ON DELETE RESTRICT,
  stock_total INTEGER NOT NULL CHECK (stock_total >= 0),
  stock_available INTEGER NOT NULL CHECK (stock_available >= 0),
  created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS members (
  id SERIAL PRIMARY KEY,
  member_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  birth_date TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('Laki-laki', 'Perempuan')),
  created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS loans (
  id SERIAL PRIMARY KEY,
  loan_code TEXT NOT NULL UNIQUE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  staff_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  loan_date TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS loan_items (
  id SERIAL PRIMARY KEY,
  loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE RESTRICT,
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  due_date TEXT NOT NULL,
  returned_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('Normal', 'Jatuh Tempo', 'Dikembalikan')),
  fine_amount INTEGER NOT NULL DEFAULT 0,
  fine_status TEXT NOT NULL DEFAULT 'Tidak Ada' CHECK (fine_status IN ('Tidak Ada', 'Di Denda', 'Lunas')),
  fine_paid_at TEXT
);

CREATE TABLE IF NOT EXISTS email_logs (
  id SERIAL PRIMARY KEY,
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  loan_item_id INTEGER REFERENCES loan_items(id) ON DELETE SET NULL,
  recipient_email TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('Otomatis', 'Manual')),
  category TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Terkirim', 'Simulasi', 'Gagal')),
  error_message TEXT NOT NULL DEFAULT '',
  sent_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  sent_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
);

CREATE TABLE IF NOT EXISTS library_visits (
  id SERIAL PRIMARY KEY,
  visit_code TEXT NOT NULL UNIQUE,
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  visitor_name TEXT NOT NULL,
  visitor_identifier TEXT NOT NULL DEFAULT '',
  visitor_type TEXT NOT NULL CHECK (visitor_type IN ('Anggota', 'Tamu / Non-Anggota')),
  purpose TEXT NOT NULL CHECK (purpose IN (
    'Membaca di Tempat',
    'Meminjam Buku',
    'Mengembalikan Buku',
    'Belajar / Mengerjakan Tugas',
    'Akses Komputer / Internet',
    'Konsultasi Referensi',
    'Lainnya'
  )),
  notes TEXT NOT NULL DEFAULT '',
  visit_date TEXT NOT NULL,
  check_in_at TEXT NOT NULL DEFAULT (TO_CHAR(CURRENT_TIMESTAMP AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')),
  check_out_at TEXT,
  staff_id INTEGER REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_books_category ON books(category_id);
CREATE INDEX IF NOT EXISTS idx_books_rack ON books(rack_id);
CREATE INDEX IF NOT EXISTS idx_loans_member ON loans(member_id);
CREATE INDEX IF NOT EXISTS idx_loan_items_loan ON loan_items(loan_id);
CREATE INDEX IF NOT EXISTS idx_loan_items_status ON loan_items(status);
CREATE INDEX IF NOT EXISTS idx_visits_date ON library_visits(visit_date);
