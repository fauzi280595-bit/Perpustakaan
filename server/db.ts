import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'library.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function isoDateDaysAgo(daysAgo: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString().slice(0, 10);
}

function isoDateDaysFromNow(daysFromNow: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  return date.toISOString().slice(0, 10);
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS racks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      location TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      publisher TEXT NOT NULL,
      isbn TEXT NOT NULL UNIQUE,
      publish_year INTEGER NOT NULL,
      cover_url TEXT NOT NULL DEFAULT '',
      category_id INTEGER NOT NULL,
      rack_id INTEGER NOT NULL,
      stock_total INTEGER NOT NULL CHECK (stock_total >= 0),
      stock_available INTEGER NOT NULL CHECK (stock_available >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT,
      FOREIGN KEY (rack_id) REFERENCES racks(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      address TEXT NOT NULL,
      birth_date TEXT NOT NULL,
      gender TEXT NOT NULL CHECK (gender IN ('Laki-laki', 'Perempuan')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_code TEXT NOT NULL UNIQUE,
      member_id INTEGER NOT NULL,
      staff_id INTEGER,
      loan_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE RESTRICT,
      FOREIGN KEY (staff_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS loan_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      book_id INTEGER NOT NULL,
      duration_days INTEGER NOT NULL CHECK (duration_days > 0),
      due_date TEXT NOT NULL,
      returned_at TEXT,
      status TEXT NOT NULL CHECK (status IN ('Normal', 'Jatuh Tempo', 'Dikembalikan')),
      fine_amount INTEGER NOT NULL DEFAULT 0,
      fine_status TEXT NOT NULL DEFAULT 'Tidak Ada' CHECK (fine_status IN ('Tidak Ada', 'Di Denda', 'Lunas')),
      fine_paid_at TEXT,
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
      FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER,
      loan_item_id INTEGER,
      recipient_email TEXT NOT NULL,
      recipient_name TEXT NOT NULL,
      trigger_type TEXT NOT NULL CHECK (trigger_type IN ('Otomatis', 'Manual')),
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Terkirim', 'Simulasi', 'Gagal')),
      error_message TEXT NOT NULL DEFAULT '',
      sent_by_user_id INTEGER,
      sent_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL,
      FOREIGN KEY (loan_item_id) REFERENCES loan_items(id) ON DELETE SET NULL,
      FOREIGN KEY (sent_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS library_visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_code TEXT NOT NULL UNIQUE,
      member_id INTEGER,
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
      check_in_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      check_out_at TEXT,
      staff_id INTEGER,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL,
      FOREIGN KEY (staff_id) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)
  `);
  insertSetting.run('fine_per_day', '10000');
  insertSetting.run('default_loan_days', '7');
  insertSetting.run('library_name', 'Perpustakaan Digital Sekolah');
  insertSetting.run('auto_email_enabled', '1');
  insertSetting.run('email_reminder_interval_hours', '24');

  const seedFlagRow = db
    .prepare("SELECT value FROM settings WHERE key = 'initial_seed_completed'")
    .get() as { value: string } | undefined;
  const categoryCount = (db.prepare('SELECT COUNT(*) AS count FROM categories').get() as { count: number }).count;

  if (categoryCount > 0 && seedFlagRow?.value !== '1') {
    insertSetting.run('initial_seed_completed', '1');
  } else if (categoryCount === 0 && seedFlagRow?.value !== '1') {
    seedDemoLibraryData();
    insertSetting.run('initial_seed_completed', '1');
  }
}

export function seedDemoLibraryData(): void {
  const categoryCount = (db.prepare('SELECT COUNT(*) AS count FROM categories').get() as { count: number }).count;
  if (categoryCount === 0) {
    const seedTransaction = db.transaction(() => {
      const insertCategory = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)');
      const cTek = insertCategory.run('Teknologi & Komputer', 'Pemrograman, algoritma, jaringan komputer, dan literasi digital').lastInsertRowid;
      const cSej = insertCategory.run('Sejarah & Budaya', 'Sejarah Nusantara, wawasan kebangsaan, dan kajian budaya').lastInsertRowid;
      const cSains = insertCategory.run('Sains & Matematika', 'Fisika, kimia, biologi, dan matematika terapan SMA/SMK').lastInsertRowid;
      const cSastra = insertCategory.run('Sastra & Bahasa', 'Karya sastra Indonesia, antologi puisi, dan tata bahasa').lastInsertRowid;
      const cEkon = insertCategory.run('Ekonomi & Kewirausahaan', 'Ekonomi digital, manajemen usaha, dan akuntansi dasar').lastInsertRowid;

      const insertRack = db.prepare('INSERT INTO racks (code, name, location) VALUES (?, ?, ?)');
      const rA1 = insertRack.run('R-A1', 'Rak Teknologi Lantai 1', 'Sayap Timur · Baris A1').lastInsertRowid;
      const rA2 = insertRack.run('R-A2', 'Rak Sains & Eksakta', 'Sayap Timur · Baris A2').lastInsertRowid;
      const rB1 = insertRack.run('R-B1', 'Rak Sejarah & Sosial', 'Sayap Barat · Baris B1').lastInsertRowid;
      const rB2 = insertRack.run('R-B2', 'Rak Sastra & Fiksi', 'Sayap Barat · Baris B2').lastInsertRowid;
      const rC1 = insertRack.run('R-C1', 'Rak Ekonomi & Referensi', 'Area Baca Utama · Baris C1').lastInsertRowid;

      const insertBook = db.prepare(`
        INSERT INTO books (title, author, publisher, isbn, publish_year, cover_url, category_id, rack_id, stock_total, stock_available)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const coverTech = '/src/assets/images/cover_algoritma_pemrograman_1795318475542.jpg';
      const coverHist = '/src/assets/images/cover_sejarah_nusantara_1795318476059.jpg';
      const coverPhys = '/src/assets/images/cover_fisika_kuantum_1795318475890.jpg';
      const coverLit = '/src/assets/images/cover_sastra_indonesia_1795318476650.jpg';
      const coverEcon = '/src/assets/images/cover_ekonomi_digital_1795318475854.jpg';

      const b1 = insertBook.run('Algoritma & Struktur Data Modern', 'Anna L. Chen & David J. Wong', 'Tech Press Nusantara', '978-602-441-101-1', 2024, coverTech, cTek, rA1, 8, 7).lastInsertRowid;
      const b2 = insertBook.run('Sejarah Indonesia: Narasi Kepulauan', 'Dr. Aryani Wulan', 'Aksara Nusantara', '978-602-441-102-8', 2023, coverHist, cSej, rB1, 6, 5).lastInsertRowid;
      const b3 = insertBook.run('Mekanika Gelombang & Fisika Modern', 'Dr. Alyssa Chen & Marcus Vance', 'Academic Press', '978-602-441-103-5', 2025, coverPhys, cSains, rA2, 5, 4).lastInsertRowid;
      const b4 = insertBook.run('Gema Esok: Antologi Sastra Nusantara', 'Eliza Reed & Arthur Morris', 'Balai Pustaka Baru', '978-602-441-104-2', 2022, coverLit, cSastra, rB2, 10, 9).lastInsertRowid;
      const b5 = insertBook.run('Ekonomi Digital & Kewirausahaan Pelajar', 'Dr. Eliza J. Harper & Marcus L. Chen', 'Pustaka Cendekia', '978-602-441-105-9', 2025, coverEcon, cEkon, rC1, 7, 7).lastInsertRowid;
      const b6 = insertBook.run('Dasar Pemrograman Web PHP & SQL', 'Budi Santoso, M.Kom', 'Informatika Bandung', '978-602-441-106-6', 2024, coverTech, cTek, rA1, 6, 6).lastInsertRowid;
      insertBook.run('Biografi Tokoh Perintis Kemerdekaan', 'Prof. Hendra Wijaya', 'Aksara Nusantara', '978-602-441-107-3', 2021, coverHist, cSej, rB1, 4, 4);
      insertBook.run('Kalkulus & Geometri Analitik SMA', 'Dra. Ratna Kusuma', 'Erlangga Akademik', '978-602-441-108-0', 2023, coverPhys, cSains, rA2, 9, 9);
      insertBook.run('Kumpulan Cerpen Senja di Sekolah', 'Nadia Kartika', 'Pustaka Sastra', '978-602-441-109-7', 2024, coverLit, cSastra, rB2, 5, 5);
      insertBook.run('Pengantar Akuntansi & Literasi Keuangan', 'Rizal Firmansyah, S.E.', 'Pustaka Cendekia', '978-602-441-110-3', 2023, coverEcon, cEkon, rC1, 6, 6);

      const insertMember = db.prepare(`
        INSERT INTO members (member_code, name, email, phone, address, birth_date, gender, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const m1 = insertMember.run('LIB-2026-0001', 'Alya Rahmawati', 'alya.rahmawati@sekolah.sch.id', '081234560001', 'Jl. Merdeka No. 14, Bandung', '2009-04-12', 'Perempuan', `${isoDateDaysAgo(5)} 08:30:00`).lastInsertRowid;
      const m2 = insertMember.run('LIB-2026-0002', 'Bagas Pratama', 'bagas.pratama@sekolah.sch.id', '081234560002', 'Jl. Diponegoro No. 28, Bandung', '2008-09-23', 'Laki-laki', `${isoDateDaysAgo(4)} 09:15:00`).lastInsertRowid;
      const m3 = insertMember.run('LIB-2026-0003', 'Citra Lestari', 'citra.lestari@sekolah.sch.id', '081234560003', 'Jl. Ahmad Yani No. 5, Bandung', '2009-11-02', 'Perempuan', `${isoDateDaysAgo(2)} 10:10:00`).lastInsertRowid;
      const m4 = insertMember.run('LIB-2026-0004', 'Dimas Saputra', 'dimas.saputra@sekolah.sch.id', '081234560004', 'Jl. Asia Afrika No. 41, Bandung', '2008-06-18', 'Laki-laki', `${isoDateDaysAgo(1)} 11:20:00`).lastInsertRowid;
      const m5 = insertMember.run('LIB-2026-0005', 'Eka Putri Maharani', 'eka.putri@sekolah.sch.id', '081234560005', 'Jl. Braga No. 9, Bandung', '2010-01-30', 'Perempuan', `${isoDateDaysAgo(0)} 08:05:00`).lastInsertRowid;

      const insertLoan = db.prepare(`
        INSERT INTO loans (loan_code, member_id, staff_id, loan_date, notes, created_at)
        VALUES (?, ?, NULL, ?, ?, ?)
      `);
      const insertLoanItem = db.prepare(`
        INSERT INTO loan_items (loan_id, book_id, duration_days, due_date, returned_at, status, fine_amount, fine_status, fine_paid_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      // 1. Active normal loan (borrowed 2 days ago, due in 5 days)
      const l1 = insertLoan.run('TRX-2026-0001', m1, isoDateDaysAgo(2), 'Tugas proyek informatika & sejarah', `${isoDateDaysAgo(2)} 09:30:00`).lastInsertRowid;
      insertLoanItem.run(l1, b1, 7, isoDateDaysFromNow(5), null, 'Normal', 0, 'Tidak Ada', null);
      insertLoanItem.run(l1, b2, 7, isoDateDaysFromNow(5), null, 'Normal', 0, 'Tidak Ada', null);

      // 2. Active overdue loan (borrowed 10 days ago, 7 days duration -> 3 days late -> Rp30.000 unpaid fine)
      const l2 = insertLoan.run('TRX-2026-0002', m2, isoDateDaysAgo(10), 'Persiapan olimpiade fisika', `${isoDateDaysAgo(10)} 10:15:00`).lastInsertRowid;
      insertLoanItem.run(l2, b3, 7, isoDateDaysAgo(3), null, 'Jatuh Tempo', 30000, 'Di Denda', null);

      // 3. Returned late with unpaid fine (returned yesterday, 2 days late -> Rp20.000 Di Denda)
      const l3 = insertLoan.run('TRX-2026-0003', m3, isoDateDaysAgo(10), 'Referensi resensi sastra', `${isoDateDaysAgo(10)} 13:00:00`).lastInsertRowid;
      insertLoanItem.run(l3, b4, 7, isoDateDaysAgo(3), `${isoDateDaysAgo(1)} 14:20:00`, 'Dikembalikan', 20000, 'Di Denda', null);

      // 4. Returned late with paid fine (Lunas -> Rp20.000)
      const l4 = insertLoan.run('TRX-2026-0004', m4, isoDateDaysAgo(12), 'Modul praktikum', `${isoDateDaysAgo(12)} 11:00:00`).lastInsertRowid;
      insertLoanItem.run(l4, b6, 7, isoDateDaysAgo(5), `${isoDateDaysAgo(3)} 11:45:00`, 'Dikembalikan', 20000, 'Lunas', `${isoDateDaysAgo(3)} 11:50:00`);

      // 5. Returned on time today
      const l5 = insertLoan.run('TRX-2026-0005', m5, isoDateDaysAgo(4), 'Bacaan pekan literasi', `${isoDateDaysAgo(4)} 08:45:00`).lastInsertRowid;
      insertLoanItem.run(l5, b5, 7, isoDateDaysFromNow(3), `${isoDateDaysAgo(0)} 09:10:00`, 'Dikembalikan', 0, 'Tidak Ada', null);

      // 6. Active normal loan created today
      const l6 = insertLoan.run('TRX-2026-0006', m4, isoDateDaysAgo(0), 'Pinjaman baca akhir pekan', `${isoDateDaysAgo(0)} 10:00:00`).lastInsertRowid;
      insertLoanItem.run(l6, b4, 14, isoDateDaysFromNow(14), null, 'Normal', 0, 'Tidak Ada', null);
    });

    seedTransaction();
  }

  const visitCount = (db.prepare('SELECT COUNT(*) AS count FROM library_visits').get() as { count: number }).count;
  if (visitCount === 0) {
    const membersList = db.prepare('SELECT id, member_code, name FROM members ORDER BY id ASC').all() as Array<{
      id: number;
      member_code: string;
      name: string;
    }>;
    const insertVisit = db.prepare(`
      INSERT INTO library_visits (visit_code, member_id, visitor_name, visitor_identifier, visitor_type, purpose, notes, visit_date, check_in_at, check_out_at, staff_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    `);
    const visitTx = db.transaction(() => {
      if (membersList.length >= 4) {
        insertVisit.run('VIS-2026-0001', membersList[0].id, membersList[0].name, membersList[0].member_code, 'Anggota', 'Membaca di Tempat', 'Membaca koleksi sastra di ruang baca utama', isoDateDaysAgo(2), `${isoDateDaysAgo(2)} 08:15:00`, `${isoDateDaysAgo(2)} 09:30:00`);
        insertVisit.run('VIS-2026-0002', membersList[1].id, membersList[1].name, membersList[1].member_code, 'Anggota', 'Belajar / Mengerjakan Tugas', 'Diskusi tugas fisika kelompok', isoDateDaysAgo(1), `${isoDateDaysAgo(1)} 10:00:00`, `${isoDateDaysAgo(1)} 11:45:00`);
        insertVisit.run('VIS-2026-0003', membersList[2].id, membersList[2].name, membersList[2].member_code, 'Anggota', 'Mengembalikan Buku', 'Pengembalian buku di loket sirkulasi', isoDateDaysAgo(1), `${isoDateDaysAgo(1)} 14:10:00`, `${isoDateDaysAgo(1)} 14:25:00`);
        insertVisit.run('VIS-2026-0004', membersList[3].id, membersList[3].name, membersList[3].member_code, 'Anggota', 'Meminjam Buku', 'Peminjaman buku bacaan akhir pekan', isoDateDaysAgo(0), `${isoDateDaysAgo(0)} 09:50:00`, `${isoDateDaysAgo(0)} 10:15:00`);
        insertVisit.run('VIS-2026-0005', membersList[0].id, membersList[0].name, membersList[0].member_code, 'Anggota', 'Membaca di Tempat', 'Membaca majalah sains di area tenang', isoDateDaysAgo(0), `${isoDateDaysAgo(0)} 10:30:00`, null);
      }
      insertVisit.run('VIS-2026-0006', null, 'Rama Aditya', 'Kelas XI IPA 2', 'Tamu / Non-Anggota', 'Akses Komputer / Internet', 'Mencari referensi karya tulis ilmiah', isoDateDaysAgo(0), `${isoDateDaysAgo(0)} 11:05:00`, null);
    });
    visitTx();
  }

  db.prepare(`
    INSERT INTO settings (key, value) VALUES ('initial_seed_completed', '1')
    ON CONFLICT(key) DO UPDATE SET value = '1'
  `).run();
}

export function getFinePerDay(): number {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'fine_per_day'").get() as { value: string } | undefined;
  const parsed = row ? Number.parseInt(row.value, 10) : 10000;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 10000;
}

export function getDefaultLoanDays(): number {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'default_loan_days'").get() as { value: string } | undefined;
  const parsed = row ? Number.parseInt(row.value, 10) : 7;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 7;
}

export function calculateDaysLate(dueDateStr: string, referenceDateStr?: string): number {
  const ref = referenceDateStr ? new Date(referenceDateStr.slice(0, 10) + 'T00:00:00Z') : new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const due = new Date(dueDateStr.slice(0, 10) + 'T00:00:00Z');
  const diffMs = ref.getTime() - due.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 0;
}

export function syncOverdueStatuses(): void {
  const finePerDay = getFinePerDay();
  const today = new Date().toISOString().slice(0, 10);
  const activeItems = db.prepare(`
    SELECT id, due_date, fine_status FROM loan_items WHERE returned_at IS NULL
  `).all() as Array<{ id: number; due_date: string; fine_status: string }>;

  const updateStmt = db.prepare(`
    UPDATE loan_items
    SET status = ?, fine_amount = ?, fine_status = ?
    WHERE id = ?
  `);

  const tx = db.transaction(() => {
    for (const item of activeItems) {
      const daysLate = calculateDaysLate(item.due_date, today);
      if (daysLate > 0) {
        const fineAmount = daysLate * finePerDay;
        const fineStatus = item.fine_status === 'Lunas' ? 'Lunas' : 'Di Denda';
        updateStmt.run('Jatuh Tempo', fineAmount, fineStatus, item.id);
      } else {
        updateStmt.run('Normal', 0, 'Tidak Ada', item.id);
      }
    }
  });
  tx();
}
