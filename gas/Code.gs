/**
 * PustakaSekolah — Sistem Manajemen Perpustakaan Digital (Google Apps Script Backend)
 *
 * Cara Deploy:
 * 1. Buat Google Spreadsheet baru (atau buka https://script.google.com untuk Standalone Script).
 * 2. Buka Extensions > Apps Script, salin seluruh isi file ini ke Code.gs.
 * 3. Buat file HTML baru bernama `index` (index.html) dan salin isi file gas/index.html.
 * 4. Jalankan fungsi `initializeSheets()` sekali untuk menyiapkan struktur sheet & data awal.
 * 5. Klik Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).
 */

const SHEET_NAMES = {
  USERS: 'users',
  SESSIONS: 'sessions',
  SETTINGS: 'settings',
  CATEGORIES: 'categories',
  RACKS: 'racks',
  BOOKS: 'books',
  MEMBERS: 'members',
  LOANS: 'loans',
  LOAN_ITEMS: 'loan_items',
  EMAIL_LOGS: 'email_logs',
  VISITS: 'library_visits',
};

const SHEET_HEADERS = {
  users: ['id', 'name', 'email', 'password_hash', 'role', 'is_active', 'created_at'],
  sessions: ['token_hash', 'user_id', 'expires_at', 'created_at'],
  settings: ['key', 'value', 'updated_at'],
  categories: ['id', 'name', 'description', 'created_at'],
  racks: ['id', 'code', 'name', 'location', 'created_at'],
  books: [
    'id',
    'title',
    'author',
    'publisher',
    'isbn',
    'publish_year',
    'cover_url',
    'category_id',
    'rack_id',
    'stock_total',
    'stock_available',
    'created_at',
  ],
  members: ['id', 'member_code', 'name', 'email', 'phone', 'address', 'birth_date', 'gender', 'created_at'],
  loans: ['id', 'loan_code', 'member_id', 'staff_id', 'loan_date', 'notes', 'created_at'],
  loan_items: [
    'id',
    'loan_id',
    'book_id',
    'duration_days',
    'due_date',
    'returned_at',
    'status',
    'fine_amount',
    'fine_status',
    'fine_paid_at',
  ],
  email_logs: [
    'id',
    'member_id',
    'loan_item_id',
    'recipient_email',
    'recipient_name',
    'trigger_type',
    'category',
    'subject',
    'body',
    'status',
    'error_message',
    'sent_at',
  ],
  library_visits: [
    'id',
    'visit_code',
    'member_id',
    'visitor_name',
    'visitor_identifier',
    'visitor_type',
    'purpose',
    'notes',
    'visit_date',
    'check_in_at',
    'check_out_at',
    'staff_id',
  ],
};

const VISIT_PURPOSES_GAS = [
  'Membaca di Tempat',
  'Meminjam Buku',
  'Mengembalikan Buku',
  'Belajar / Mengerjakan Tugas',
  'Akses Komputer / Internet',
  'Konsultasi Referensi',
  'Lainnya',
];

function doGet() {
  ensureInitialized_();
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('PustakaSekolah — Sistem Manajemen Perpustakaan Digital')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getSpreadsheet_() {
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;

  const props = PropertiesService.getScriptProperties();
  let ssId = props.getProperty('SPREADSHEET_ID');
  if (ssId) {
    try {
      return SpreadsheetApp.openById(ssId);
    } catch (e) {
      // Create new spreadsheet if previous ID is unreachable
    }
  }
  const created = SpreadsheetApp.create('Database_PustakaSekolah');
  props.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function initializeSheets() {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();

    Object.keys(SHEET_HEADERS).forEach((name) => {
      let sheet = ss.getSheetByName(name);
      if (!sheet) {
        sheet = ss.insertSheet(name);
      }
      const headers = SHEET_HEADERS[name];
      if (sheet.getLastRow() === 0) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
        sheet.setFrozenRows(1);
      }
    });

    // Seed default settings if empty
    const settingsRows = readSheetObjects_(ss, SHEET_NAMES.SETTINGS);
    if (settingsRows.length === 0) {
      const now = formatDateTimeIso_(new Date());
      appendRows_(ss, SHEET_NAMES.SETTINGS, [
        ['fine_per_day', '10000', now],
        ['default_loan_days', '7', now],
        ['library_name', 'Perpustakaan Digital Sekolah', now],
        ['auto_email_enabled', '1', now],
        ['email_reminder_interval_hours', '24', now],
      ]);
    }

    // Seed initial library catalog & sample transactions if categories empty
    const categories = readSheetObjects_(ss, SHEET_NAMES.CATEGORIES);
    if (categories.length === 0) {
      const now = formatDateTimeIso_(new Date());
      appendRows_(ss, SHEET_NAMES.CATEGORIES, [
        [1, 'Teknologi & Komputer', 'Pemrograman, algoritma, dan literasi digital', now],
        [2, 'Sejarah & Budaya', 'Sejarah Nusantara dan kajian budaya', now],
        [3, 'Sains & Matematika', 'Fisika, kimia, biologi, dan matematika terapan', now],
        [4, 'Sastra & Bahasa', 'Karya sastra Indonesia dan antologi cerpen', now],
        [5, 'Ekonomi & Kewirausahaan', 'Ekonomi digital dan akuntansi dasar', now],
      ]);

      appendRows_(ss, SHEET_NAMES.RACKS, [
        [1, 'R-A1', 'Rak Teknologi Lantai 1', 'Sayap Timur · Baris A1', now],
        [2, 'R-A2', 'Rak Sains & Eksakta', 'Sayap Timur · Baris A2', now],
        [3, 'R-B1', 'Rak Sejarah & Sosial', 'Sayap Barat · Baris B1', now],
        [4, 'R-B2', 'Rak Sastra & Fiksi', 'Sayap Barat · Baris B2', now],
        [5, 'R-C1', 'Rak Ekonomi & Referensi', 'Area Baca Utama · Baris C1', now],
      ]);

      appendRows_(ss, SHEET_NAMES.BOOKS, [
        [1, 'Algoritma & Struktur Data Modern', 'Anna L. Chen & David J. Wong', 'Tech Press Nusantara', '978-602-441-101-1', 2024, '', 1, 1, 8, 7, now],
        [2, 'Sejarah Indonesia: Narasi Kepulauan', 'Dr. Aryani Wulan', 'Aksara Nusantara', '978-602-441-102-8', 2023, '', 2, 3, 6, 5, now],
        [3, 'Mekanika Gelombang & Fisika Modern', 'Dr. Alyssa Chen & Marcus Vance', 'Academic Press', '978-602-441-103-5', 2025, '', 3, 2, 5, 4, now],
        [4, 'Gema Esok: Antologi Sastra Nusantara', 'Eliza Reed & Arthur Morris', 'Balai Pustaka Baru', '978-602-441-104-2', 2022, '', 4, 4, 10, 9, now],
        [5, 'Ekonomi Digital & Kewirausahaan Pelajar', 'Dr. Eliza J. Harper', 'Pustaka Cendekia', '978-602-441-105-9', 2025, '', 5, 5, 7, 7, now],
        [6, 'Dasar Pemrograman Web PHP & SQL', 'Budi Santoso, M.Kom', 'Informatika Bandung', '978-602-441-106-6', 2024, '', 1, 1, 6, 6, now],
      ]);

      appendRows_(ss, SHEET_NAMES.MEMBERS, [
        [1, 'LIB-2026-0001', 'Alya Rahmawati', 'alya.rahmawati@sekolah.sch.id', '081234560001', 'Jl. Merdeka No. 14, Bandung', '2009-04-12', 'Perempuan', formatDateTimeIso_(daysAgoDate_(3))],
        [2, 'LIB-2026-0002', 'Bagas Pratama', 'bagas.pratama@sekolah.sch.id', '081234560002', 'Jl. Diponegoro No. 28, Bandung', '2008-09-23', 'Laki-laki', formatDateTimeIso_(daysAgoDate_(2))],
        [3, 'LIB-2026-0003', 'Citra Lestari', 'citra.lestari@sekolah.sch.id', '081234560003', 'Jl. Ahmad Yani No. 5, Bandung', '2009-11-02', 'Perempuan', formatDateTimeIso_(daysAgoDate_(1))],
        [4, 'LIB-2026-0004', 'Dimas Saputra', 'dimas.saputra@sekolah.sch.id', '081234560004', 'Jl. Asia Afrika No. 41, Bandung', '2008-06-18', 'Laki-laki', now],
      ]);

      appendRows_(ss, SHEET_NAMES.LOANS, [
        [1, 'TRX-2026-0001', 1, '', formatDateIso_(daysAgoDate_(2)), 'Tugas proyek informatika', now],
        [2, 'TRX-2026-0002', 2, '', formatDateIso_(daysAgoDate_(10)), 'Persiapan olimpiade fisika', now],
        [3, 'TRX-2026-0003', 3, '', formatDateIso_(daysAgoDate_(10)), 'Referensi resensi sastra', now],
      ]);

      appendRows_(ss, SHEET_NAMES.LOAN_ITEMS, [
        [1, 1, 1, 7, formatDateIso_(daysFromNowDate_(5)), '', 'Normal', 0, 'Tidak Ada', ''],
        [2, 1, 2, 7, formatDateIso_(daysFromNowDate_(5)), '', 'Normal', 0, 'Tidak Ada', ''],
        [3, 2, 3, 7, formatDateIso_(daysAgoDate_(3)), '', 'Jatuh Tempo', 30000, 'Di Denda', ''],
        [4, 3, 4, 7, formatDateIso_(daysAgoDate_(3)), formatDateTimeIso_(daysAgoDate_(1)), 'Dikembalikan', 20000, 'Lunas', formatDateTimeIso_(daysAgoDate_(1))],
      ]);

      appendRows_(ss, SHEET_NAMES.VISITS, [
        [1, 'VST-2026-0001', 1, 'Alya Rahmawati', 'LIB-2026-0001', 'Anggota', 'Meminjam Buku', 'Pinjam modul algoritma', formatDateIso_(daysAgoDate_(2)), formatDateTimeIso_(daysAgoDate_(2)), formatDateTimeIso_(daysAgoDate_(2)), ''],
        [2, 'VST-2026-0002', 2, 'Bagas Pratama', 'LIB-2026-0002', 'Anggota', 'Membaca di Tempat', 'Membaca majalah sains', formatDateIso_(daysAgoDate_(1)), formatDateTimeIso_(daysAgoDate_(1)), formatDateTimeIso_(daysAgoDate_(1)), ''],
        [3, 'VST-2026-0003', 3, 'Citra Lestari', 'LIB-2026-0003', 'Anggota', 'Belajar / Mengerjakan Tugas', 'Diskusi kelompok sastra', formatDateIso_(new Date()), now, '', ''],
        [4, 'VST-2026-0004', '', 'Ibu Sari Wijaya', 'Guru Bahasa', 'Tamu', 'Konsultasi Referensi', 'Koordinasi daftar bacaan kelas XI', formatDateIso_(new Date()), now, '', ''],
      ]);
    }

    return { ok: true, spreadsheetUrl: ss.getUrl() };
  } finally {
    lock.releaseLock();
  }
}

function ensureInitialized_() {
  const ss = getSpreadsheet_();
  if (!ss.getSheetByName(SHEET_NAMES.BOOKS) || !ss.getSheetByName(SHEET_NAMES.USERS)) {
    initializeSheets();
  }
  [SHEET_NAMES.EMAIL_LOGS, SHEET_NAMES.VISITS].forEach(function (sheetName) {
    let sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    if (sheet.getLastRow() === 0) {
      const headers = SHEET_HEADERS[sheetName];
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    }
  });
}

// ===========================
// UTILITY & SHEET HELPERS
// ===========================

function readSheetObjects_(ss, sheetName) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const data = sheet.getDataRange().getValues();
  const headers = data[0];
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    const obj = { _rowIndex: i + 1 };
    for (let c = 0; c < headers.length; c++) {
      let val = data[i][c];
      if (val instanceof Date) {
        val = formatDateTimeIso_(val);
      }
      obj[headers[c]] = val;
    }
    rows.push(obj);
  }
  return rows;
}

function appendRows_(ss, sheetName, rowsMatrix) {
  if (!rowsMatrix || rowsMatrix.length === 0) return;
  const sheet = ss.getSheetByName(sheetName);
  const startRow = sheet.getLastRow() + 1;
  sheet.getRange(startRow, 1, rowsMatrix.length, rowsMatrix[0].length).setValues(rowsMatrix);
}

function updateRowByIndex_(ss, sheetName, rowIndex, rowValues) {
  const sheet = ss.getSheetByName(sheetName);
  sheet.getRange(rowIndex, 1, 1, rowValues.length).setValues([rowValues]);
}

function deleteRowByIndex_(ss, sheetName, rowIndex) {
  const sheet = ss.getSheetByName(sheetName);
  sheet.deleteRow(rowIndex);
}

function nextId_(rows) {
  let maxId = 0;
  for (let i = 0; i < rows.length; i++) {
    const idNum = Number(rows[i].id) || 0;
    if (idNum > maxId) maxId = idNum;
  }
  return maxId + 1;
}

function formatDateIso_(date) {
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function formatDateTimeIso_(date) {
  return Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

function daysAgoDate_(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d;
}

function daysFromNowDate_(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

function addDaysIso_(isoDate, days) {
  const parts = String(isoDate).slice(0, 10).split('-');
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d.toISOString().slice(0, 10);
}

function calculateDaysLate_(dueDateStr, refDateStr) {
  const dueStr = String(dueDateStr).slice(0, 10);
  const refStr = refDateStr ? String(refDateStr).slice(0, 10) : formatDateIso_(new Date());
  const dueParts = dueStr.split('-');
  const refParts = refStr.split('-');
  if (dueParts.length !== 3 || refParts.length !== 3) return 0;
  const dueMs = Date.UTC(Number(dueParts[0]), Number(dueParts[1]) - 1, Number(dueParts[2]));
  const refMs = Date.UTC(Number(refParts[0]), Number(refParts[1]) - 1, Number(refParts[2]));
  const diffDays = Math.floor((refMs - dueMs) / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 0;
}

function sha256Hex_(input) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input, Utilities.Charset.UTF_8);
  return bytes
    .map((b) => {
      const v = b < 0 ? b + 256 : b;
      return ('0' + v.toString(16)).slice(-2);
    })
    .join('');
}

function hashPassword_(password) {
  const salt = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  const hash = sha256Hex_(salt + ':' + password);
  return salt + ':' + hash;
}

function verifyPassword_(password, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2) return false;
  return sha256Hex_(parts[0] + ':' + password) === parts[1];
}

function getSettingsMap_(ss) {
  const rows = readSheetObjects_(ss, SHEET_NAMES.SETTINGS);
  const map = {
    fine_per_day: 10000,
    default_loan_days: 7,
    library_name: 'Perpustakaan Digital Sekolah',
    auto_email_enabled: true,
    email_reminder_interval_hours: 24,
  };
  rows.forEach((r) => {
    if (r.key === 'fine_per_day') map.fine_per_day = Number(r.value) || 10000;
    if (r.key === 'default_loan_days') map.default_loan_days = Number(r.value) || 7;
    if (r.key === 'library_name') map.library_name = String(r.value || 'Perpustakaan Digital Sekolah');
    if (r.key === 'auto_email_enabled') map.auto_email_enabled = String(r.value) !== '0';
    if (r.key === 'email_reminder_interval_hours') {
      const n = Number(r.value);
      map.email_reminder_interval_hours = isFinite(n) && n >= 1 && n <= 720 ? Math.round(n) : 24;
    }
  });
  return map;
}

function syncOverdueItems_(ss) {
  const settings = getSettingsMap_(ss);
  const finePerDay = settings.fine_per_day;
  const todayStr = formatDateIso_(new Date());
  const items = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);

  items.forEach((item) => {
    if (!item.returned_at) {
      const daysLate = calculateDaysLate_(item.due_date, todayStr);
      const newStatus = daysLate > 0 ? 'Jatuh Tempo' : 'Normal';
      const newFine = daysLate > 0 ? daysLate * finePerDay : 0;
      const newFineStatus = daysLate > 0 ? (item.fine_status === 'Lunas' ? 'Lunas' : 'Di Denda') : 'Tidak Ada';

      if (
        item.status !== newStatus ||
        Number(item.fine_amount) !== newFine ||
        item.fine_status !== newFineStatus
      ) {
        updateRowByIndex_(ss, SHEET_NAMES.LOAN_ITEMS, item._rowIndex, [
          item.id,
          item.loan_id,
          item.book_id,
          item.duration_days,
          String(item.due_date).slice(0, 10),
          '',
          newStatus,
          newFine,
          newFineStatus,
          item.fine_paid_at || '',
        ]);
      }
    }
  });
}

// ===========================
// AUTHENTICATION & SESSIONS
// ===========================

function getAuthStatus() {
  ensureInitialized_();
  const ss = getSpreadsheet_();
  const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
  const hasSuperAdmin = users.some((u) => u.role === 'super_admin');
  return { needsSetup: !hasSuperAdmin };
}

function claimSuperAdmin(payload) {
  ensureInitialized_();
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
    if (users.some((u) => u.role === 'super_admin')) {
      throw new Error('Akun Super Admin sudah diklaim sebelumnya.');
    }

    const name = String(payload.name || '').trim();
    const email = String(payload.email || '').trim().toLowerCase();
    const password = String(payload.password || '');

    if (name.length < 2 || email.indexOf('@') === -1 || password.length < 6) {
      throw new Error('Nama (min 2 karakter), email valid, dan kata sandi (min 6 karakter) wajib diisi.');
    }

    const userId = nextId_(users);
    const now = formatDateTimeIso_(new Date());
    appendRows_(ss, SHEET_NAMES.USERS, [
      [userId, name, email, hashPassword_(password), 'super_admin', 1, now],
    ]);

    const token = createSession_(ss, userId);
    return { token: token, user: { id: userId, name: name, email: email, role: 'super_admin' } };
  } finally {
    lock.releaseLock();
  }
}

function login(emailInput, passwordInput) {
  ensureInitialized_();
  const ss = getSpreadsheet_();
  const email = String(emailInput || '').trim().toLowerCase();
  const password = String(passwordInput || '');
  const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
  const user = users.find((u) => String(u.email).toLowerCase() === email);

  if (!user || !verifyPassword_(password, user.password_hash)) {
    throw new Error('Email atau kata sandi salah.');
  }
  if (Number(user.is_active) !== 1) {
    throw new Error('Akun Anda sedang dinonaktifkan.');
  }

  const token = createSession_(ss, Number(user.id));
  return {
    token: token,
    user: { id: Number(user.id), name: user.name, email: user.email, role: user.role },
  };
}

function logout(token) {
  if (!token) return { ok: true };
  const ss = getSpreadsheet_();
  const tokenHash = sha256Hex_(String(token));
  const sessions = readSheetObjects_(ss, SHEET_NAMES.SESSIONS);
  const match = sessions.find((s) => s.token_hash === tokenHash);
  if (match) {
    deleteRowByIndex_(ss, SHEET_NAMES.SESSIONS, match._rowIndex);
  }
  return { ok: true };
}

function createSession_(ss, userId) {
  const rawToken = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const tokenHash = sha256Hex_(rawToken);
  const expiresAt = formatDateTimeIso_(daysFromNowDate_(7));
  const now = formatDateTimeIso_(new Date());
  appendRows_(ss, SHEET_NAMES.SESSIONS, [[tokenHash, userId, expiresAt, now]]);
  return rawToken;
}

function requireSession_(ss, token, superAdminOnly) {
  if (!token) throw new Error('Autentikasi diperlukan. Silakan masuk.');
  const tokenHash = sha256Hex_(String(token));
  const sessions = readSheetObjects_(ss, SHEET_NAMES.SESSIONS);
  const session = sessions.find((s) => s.token_hash === tokenHash);
  if (!session) throw new Error('Sesi tidak ditemukan atau sudah berakhir.');

  const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
  const user = users.find((u) => Number(u.id) === Number(session.user_id));
  if (!user || Number(user.is_active) !== 1) {
    throw new Error('Akun petugas tidak aktif.');
  }
  if (superAdminOnly && user.role !== 'super_admin') {
    throw new Error('Akses ditolak. Fitur ini khusus Super Admin.');
  }
  return { id: Number(user.id), name: user.name, email: user.email, role: user.role };
}

// ===========================
// PUBLIC CATALOG
// ===========================

function getPublicCatalog(filters) {
  ensureInitialized_();
  const ss = getSpreadsheet_();
  const categories = readSheetObjects_(ss, SHEET_NAMES.CATEGORIES);
  const racks = readSheetObjects_(ss, SHEET_NAMES.RACKS);
  const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
  const settings = getSettingsMap_(ss);

  const catMap = {};
  categories.forEach((c) => {
    catMap[Number(c.id)] = c;
  });
  const rackMap = {};
  racks.forEach((r) => {
    rackMap[Number(r.id)] = r;
  });

  const q = filters && filters.q ? String(filters.q).trim().toLowerCase() : '';
  const catFilter = filters && filters.categoryId ? Number(filters.categoryId) : null;
  const rackFilter = filters && filters.rackId ? Number(filters.rackId) : null;
  const availFilter = filters && filters.availability ? String(filters.availability) : 'all';

  let totalStock = 0;
  let availableStock = 0;

  const enriched = books.map((b) => {
    totalStock += Number(b.stock_total) || 0;
    availableStock += Number(b.stock_available) || 0;
    const cat = catMap[Number(b.category_id)] || {};
    const rack = rackMap[Number(b.rack_id)] || {};
    return {
      id: Number(b.id),
      title: b.title,
      author: b.author,
      publisher: b.publisher,
      isbn: String(b.isbn),
      publish_year: Number(b.publish_year),
      cover_url: b.cover_url || '',
      category_id: Number(b.category_id),
      category_name: cat.name || '-',
      rack_id: Number(b.rack_id),
      rack_code: rack.code || '-',
      rack_name: rack.name || '-',
      rack_location: rack.location || '',
      stock_total: Number(b.stock_total),
      stock_available: Number(b.stock_available),
    };
  });

  const filtered = enriched.filter((b) => {
    if (q) {
      const match =
        String(b.title).toLowerCase().indexOf(q) !== -1 ||
        String(b.author).toLowerCase().indexOf(q) !== -1 ||
        String(b.publisher).toLowerCase().indexOf(q) !== -1 ||
        String(b.isbn).toLowerCase().indexOf(q) !== -1;
      if (!match) return false;
    }
    if (catFilter && b.category_id !== catFilter) return false;
    if (rackFilter && b.rack_id !== rackFilter) return false;
    if (availFilter === 'available' && b.stock_available <= 0) return false;
    if (availFilter === 'unavailable' && b.stock_available > 0) return false;
    return true;
  });

  const visits = readSheetObjects_(ss, SHEET_NAMES.VISITS);
  const todayStr = formatDateIso_(new Date());
  const todayVisitsCount = visits.filter((v) => String(v.visit_date).slice(0, 10) === todayStr).length;

  return {
    books: filtered,
    categories: categories,
    racks: racks,
    summary: {
      totalTitles: books.length,
      totalStock: totalStock,
      availableStock: availableStock,
      categoryCount: categories.length,
      rackCount: racks.length,
      finePerDay: settings.fine_per_day,
      defaultLoanDays: settings.default_loan_days,
      todayVisitsCount: todayVisitsCount,
      totalVisitsCount: visits.length,
    },
  };
}

function getPublicVisitsSummary() {
  ensureInitialized_();
  const ss = getSpreadsheet_();
  const visits = readSheetObjects_(ss, SHEET_NAMES.VISITS);
  const todayStr = formatDateIso_(new Date());
  return {
    todayVisitsCount: visits.filter((v) => String(v.visit_date).slice(0, 10) === todayStr).length,
    totalVisitsCount: visits.length,
    purposes: VISIT_PURPOSES_GAS,
  };
}

function recordPublicVisit(payload) {
  ensureInitialized_();
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    const result = createVisitInternal_(ss, payload, null);
    return {
      ok: true,
      visit: result,
      summary: getPublicVisitsSummary(),
    };
  } finally {
    lock.releaseLock();
  }
}

// ===========================
// DASHBOARD ANALYTICS
// ===========================

function getDashboardData(token, selectedYearInput) {
  const ss = getSpreadsheet_();
  requireSession_(ss, token, false);
  syncOverdueItems_(ss);

  const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
  const racks = readSheetObjects_(ss, SHEET_NAMES.RACKS);
  const categories = readSheetObjects_(ss, SHEET_NAMES.CATEGORIES);
  const members = readSheetObjects_(ss, SHEET_NAMES.MEMBERS);
  const loans = readSheetObjects_(ss, SHEET_NAMES.LOANS);
  const loanItems = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);
  const visits = readSheetObjects_(ss, SHEET_NAMES.VISITS);
  const settings = getSettingsMap_(ss);

  let totalBookStock = 0;
  let availableBookStock = 0;
  books.forEach((b) => {
    totalBookStock += Number(b.stock_total) || 0;
    availableBookStock += Number(b.stock_available) || 0;
  });

  let activeLoanItemsCount = 0;
  let overdueItemsCount = 0;
  let finePaidTotal = 0;
  let fineUnpaidTotal = 0;
  let paidFineCount = 0;
  let unpaidFineCount = 0;

  loanItems.forEach((li) => {
    if (!li.returned_at) {
      activeLoanItemsCount++;
      if (li.status === 'Jatuh Tempo') overdueItemsCount++;
    }
    const fine = Number(li.fine_amount) || 0;
    if (fine > 0) {
      if (li.fine_status === 'Lunas') {
        finePaidTotal += fine;
        paidFineCount++;
      } else if (li.fine_status === 'Di Denda') {
        fineUnpaidTotal += fine;
        unpaidFineCount++;
      }
    }
  });

  const currentYear = new Date().getFullYear();
  const parsedYear = Number(selectedYearInput);
  const selectedYear = parsedYear >= 2000 && parsedYear <= 2100 ? parsedYear : currentYear;

  const yearSet = {};
  yearSet[currentYear] = true;
  yearSet[selectedYear] = true;
  loans.forEach((l) => {
    const y = Number(String(l.loan_date).slice(0, 4));
    if (y >= 2000 && y <= 2100) yearSet[y] = true;
  });
  loanItems.forEach((li) => {
    const y1 = Number(String(li.due_date).slice(0, 4));
    if (y1 >= 2000 && y1 <= 2100) yearSet[y1] = true;
    if (li.returned_at) {
      const y2 = Number(String(li.returned_at).slice(0, 4));
      if (y2 >= 2000 && y2 <= 2100) yearSet[y2] = true;
    }
  });
  const availableYears = Object.keys(yearSet).map(Number).sort(function (a, b) { return b - a; });

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const yearPrefix = String(selectedYear) + '-';
  const loanMap = {};
  loans.forEach((l) => (loanMap[Number(l.id)] = l));

  const monthlyReport = [];
  for (let m = 1; m <= 12; m++) {
    const mStr = ('0' + m).slice(-2);
    const ymPrefix = yearPrefix + mStr;

    const mBorrowings = loans.filter((l) => String(l.loan_date).slice(0, 7) === ymPrefix).length;
    const mReturns = loanItems.filter((li) => li.returned_at && String(li.returned_at).slice(0, 7) === ymPrefix).length;

    let mFinePaid = 0;
    let mFineUnpaid = 0;
    loanItems.forEach((li) => {
      const fine = Number(li.fine_amount) || 0;
      if (fine <= 0) return;
      if (li.fine_status === 'Lunas') {
        const refYm = String(li.fine_paid_at || li.returned_at || li.due_date).slice(0, 7);
        if (refYm === ymPrefix) mFinePaid += fine;
      } else if (li.fine_status === 'Di Denda') {
        const refYm = String(li.due_date).slice(0, 7);
        if (refYm === ymPrefix) mFineUnpaid += fine;
      }
    });

    monthlyReport.push({
      month: m,
      label: monthNames[m - 1],
      borrowings: mBorrowings,
      returns: mReturns,
      finePaid: mFinePaid,
      fineUnpaid: mFineUnpaid,
      fineTotal: mFinePaid + mFineUnpaid,
    });
  }

  const dailySeries = [];
  for (let i = 6; i >= 0; i--) {
    const d = daysAgoDate_(i);
    const iso = formatDateIso_(d);
    const label = Utilities.formatDate(d, Session.getScriptTimeZone(), 'dd MMM');
    const newMembers = members.filter((m) => String(m.created_at).slice(0, 10) === iso).length;
    const borrowings = loans.filter((l) => String(l.loan_date).slice(0, 10) === iso).length;
    const returns = loanItems.filter((li) => li.returned_at && String(li.returned_at).slice(0, 10) === iso).length;
    const overdueDueOnDate = loanItems.filter(
      (li) =>
        String(li.due_date).slice(0, 10) === iso &&
        (!li.returned_at || String(li.returned_at).slice(0, 10) > iso)
    ).length;
    const dayVisits = visits.filter((v) => String(v.visit_date).slice(0, 10) === iso).length;

    dailySeries.push({
      date: iso,
      label: label,
      newMembers: newMembers,
      borrowings: borrowings,
      returns: returns,
      overdueDueOnDate: overdueDueOnDate,
      visits: dayVisits,
    });
  }

  const memberMap = {};
  members.forEach((m) => (memberMap[Number(m.id)] = m));
  const bookMap = {};
  books.forEach((b) => (bookMap[Number(b.id)] = b));

  const recentOverdue = loanItems
    .filter((li) => !li.returned_at && li.status === 'Jatuh Tempo')
    .slice(0, 6)
    .map((li) => {
      const loan = loanMap[Number(li.loan_id)] || {};
      const member = memberMap[Number(loan.member_id)] || {};
      const book = bookMap[Number(li.book_id)] || {};
      return {
        item_id: Number(li.id),
        loan_code: loan.loan_code || '-',
        member_name: member.name || '-',
        member_code: member.member_code || '-',
        book_title: book.title || '-',
        due_date: String(li.due_date).slice(0, 10),
        fine_amount: Number(li.fine_amount) || 0,
        fine_status: li.fine_status,
      };
    });

  const maleCount = members.filter((m) => String(m.gender) === 'Laki-laki').length;
  const femaleCount = members.filter((m) => String(m.gender) === 'Perempuan').length;
  const todayIsoStr = formatDateIso_(new Date());
  const todayVisitsCount = visits.filter((v) => String(v.visit_date).slice(0, 10) === todayIsoStr).length;

  return {
    cards: {
      totalBookTitles: books.length,
      totalBookStock: totalBookStock,
      availableBookStock: availableBookStock,
      rackCount: racks.length,
      categoryCount: categories.length,
      memberCount: members.length,
      loanTransactionCount: loans.length,
      activeLoanItemsCount: activeLoanItemsCount,
      overdueItemsCount: overdueItemsCount,
      todayVisitsCount: todayVisitsCount,
    },
    visitsSummary: {
      todayVisitsCount: todayVisitsCount,
      totalVisitsCount: visits.length,
    },
    fines: {
      finePaidTotal: finePaidTotal,
      fineUnpaidTotal: fineUnpaidTotal,
      unpaidFineCount: unpaidFineCount,
      paidFineCount: paidFineCount,
    },
    memberGenderDistribution: {
      maleCount: maleCount,
      femaleCount: femaleCount,
      total: members.length,
    },
    todayReport: dailySeries[dailySeries.length - 1],
    dailySeries: dailySeries,
    selectedYear: selectedYear,
    availableYears: availableYears,
    monthlyReport: monthlyReport,
    recentOverdue: recentOverdue,
    finePerDay: settings.fine_per_day,
    libraryName: settings.library_name,
  };
}

// ===========================
// MASTER DATA CRUD
// ===========================

function getMasterData(token) {
  const ss = getSpreadsheet_();
  requireSession_(ss, token, false);
  const categories = readSheetObjects_(ss, SHEET_NAMES.CATEGORIES);
  const racks = readSheetObjects_(ss, SHEET_NAMES.RACKS);
  const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
  const members = readSheetObjects_(ss, SHEET_NAMES.MEMBERS);
  const loans = readSheetObjects_(ss, SHEET_NAMES.LOANS);
  const loanItems = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);
  const settings = getSettingsMap_(ss);

  const catMap = {};
  categories.forEach((c) => (catMap[Number(c.id)] = c));
  const rackMap = {};
  racks.forEach((r) => (rackMap[Number(r.id)] = r));

  const enrichedBooks = books.map((b) => ({
    id: Number(b.id),
    title: b.title,
    author: b.author,
    publisher: b.publisher,
    isbn: String(b.isbn),
    publish_year: Number(b.publish_year),
    cover_url: b.cover_url || '',
    category_id: Number(b.category_id),
    category_name: (catMap[Number(b.category_id)] || {}).name || '-',
    rack_id: Number(b.rack_id),
    rack_code: (rackMap[Number(b.rack_id)] || {}).code || '-',
    rack_name: (rackMap[Number(b.rack_id)] || {}).name || '-',
    stock_total: Number(b.stock_total),
    stock_available: Number(b.stock_available),
  }));

  const loanMemberMap = {};
  loans.forEach((l) => (loanMemberMap[Number(l.id)] = Number(l.member_id)));

  const enrichedMembers = members.map((m) => {
    const mId = Number(m.id);
    let activeCount = 0;
    let unpaidFines = 0;
    loanItems.forEach((li) => {
      if (loanMemberMap[Number(li.loan_id)] === mId) {
        if (!li.returned_at) activeCount++;
        if (li.fine_status === 'Di Denda') unpaidFines += Number(li.fine_amount) || 0;
      }
    });
    return {
      id: mId,
      member_code: m.member_code,
      name: m.name,
      email: m.email,
      phone: String(m.phone),
      address: m.address,
      birth_date: String(m.birth_date).slice(0, 10),
      gender: m.gender,
      active_loans_count: activeCount,
      unpaid_fines_total: unpaidFines,
    };
  });

  return {
    categories: categories,
    racks: racks,
    books: enrichedBooks,
    members: enrichedMembers,
    settings: settings,
  };
}

function saveCategory(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const name = String(payload.name || '').trim();
    const description = String(payload.description || '').trim();
    if (name.length < 2) throw new Error('Nama kategori minimal 2 karakter.');

    const rows = readSheetObjects_(ss, SHEET_NAMES.CATEGORIES);
    const id = payload.id ? Number(payload.id) : null;

    if (rows.some((r) => String(r.name).toLowerCase() === name.toLowerCase() && Number(r.id) !== id)) {
      throw new Error('Nama kategori sudah terdaftar.');
    }

    if (id) {
      const existing = rows.find((r) => Number(r.id) === id);
      if (!existing) throw new Error('Kategori tidak ditemukan.');
      updateRowByIndex_(ss, SHEET_NAMES.CATEGORIES, existing._rowIndex, [
        id,
        name,
        description,
        existing.created_at,
      ]);
    } else {
      const newId = nextId_(rows);
      appendRows_(ss, SHEET_NAMES.CATEGORIES, [[newId, name, description, formatDateTimeIso_(new Date())]]);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function deleteCategory(token, id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
    if (books.some((b) => Number(b.category_id) === Number(id))) {
      throw new Error('Kategori masih digunakan oleh buku yang terdaftar.');
    }
    const rows = readSheetObjects_(ss, SHEET_NAMES.CATEGORIES);
    const target = rows.find((r) => Number(r.id) === Number(id));
    if (!target) throw new Error('Kategori tidak ditemukan.');
    deleteRowByIndex_(ss, SHEET_NAMES.CATEGORIES, target._rowIndex);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function saveRack(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const code = String(payload.code || '').trim().toUpperCase();
    const name = String(payload.name || '').trim();
    const location = String(payload.location || '').trim();
    if (code.length < 2 || name.length < 2) throw new Error('Kode dan nama rak wajib diisi.');

    const rows = readSheetObjects_(ss, SHEET_NAMES.RACKS);
    const id = payload.id ? Number(payload.id) : null;
    if (rows.some((r) => String(r.code).toUpperCase() === code && Number(r.id) !== id)) {
      throw new Error('Kode rak sudah terdaftar.');
    }

    if (id) {
      const existing = rows.find((r) => Number(r.id) === id);
      if (!existing) throw new Error('Rak tidak ditemukan.');
      updateRowByIndex_(ss, SHEET_NAMES.RACKS, existing._rowIndex, [
        id,
        code,
        name,
        location,
        existing.created_at,
      ]);
    } else {
      appendRows_(ss, SHEET_NAMES.RACKS, [[nextId_(rows), code, name, location, formatDateTimeIso_(new Date())]]);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function deleteRack(token, id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
    if (books.some((b) => Number(b.rack_id) === Number(id))) {
      throw new Error('Rak masih ditempati oleh koleksi buku.');
    }
    const rows = readSheetObjects_(ss, SHEET_NAMES.RACKS);
    const target = rows.find((r) => Number(r.id) === Number(id));
    if (!target) throw new Error('Rak tidak ditemukan.');
    deleteRowByIndex_(ss, SHEET_NAMES.RACKS, target._rowIndex);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function saveBook(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const title = String(payload.title || '').trim();
    const author = String(payload.author || '').trim();
    const publisher = String(payload.publisher || '').trim();
    const isbn = String(payload.isbn || '').trim();
    const publishYear = Number(payload.publish_year);
    const coverUrl = String(payload.cover_url || '').trim();
    const categoryId = Number(payload.category_id);
    const rackId = Number(payload.rack_id);
    const stockTotal = Number(payload.stock_total);

    if (!title || !author || !publisher || !isbn) {
      throw new Error('Judul, pengarang, penerbit, dan ISBN wajib diisi.');
    }
    if (coverUrl && coverUrl.indexOf('https://') !== 0 && coverUrl.indexOf('http://') !== 0) {
      throw new Error('URL sampul buku harus diawali dengan https:// atau http://');
    }

    const rows = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
    const id = payload.id ? Number(payload.id) : null;
    if (rows.some((r) => String(r.isbn) === isbn && Number(r.id) !== id)) {
      throw new Error('ISBN sudah terdaftar pada buku lain.');
    }

    if (id) {
      const existing = rows.find((r) => Number(r.id) === id);
      if (!existing) throw new Error('Buku tidak ditemukan.');
      const borrowed = Number(existing.stock_total) - Number(existing.stock_available);
      if (stockTotal < borrowed) {
        throw new Error('Stok total tidak boleh kurang dari jumlah buku yang sedang dipinjam (' + borrowed + ').');
      }
      updateRowByIndex_(ss, SHEET_NAMES.BOOKS, existing._rowIndex, [
        id,
        title,
        author,
        publisher,
        isbn,
        publishYear,
        coverUrl,
        categoryId,
        rackId,
        stockTotal,
        stockTotal - borrowed,
        existing.created_at,
      ]);
    } else {
      appendRows_(ss, SHEET_NAMES.BOOKS, [
        [
          nextId_(rows),
          title,
          author,
          publisher,
          isbn,
          publishYear,
          coverUrl,
          categoryId,
          rackId,
          stockTotal,
          stockTotal,
          formatDateTimeIso_(new Date()),
        ],
      ]);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function deleteBook(token, id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const loanItems = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);
    if (loanItems.some((li) => Number(li.book_id) === Number(id))) {
      throw new Error('Buku memiliki riwayat transaksi peminjaman sehingga tidak dapat dihapus.');
    }
    const rows = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
    const target = rows.find((r) => Number(r.id) === Number(id));
    if (!target) throw new Error('Buku tidak ditemukan.');
    deleteRowByIndex_(ss, SHEET_NAMES.BOOKS, target._rowIndex);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function saveMember(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const name = String(payload.name || '').trim();
    const email = String(payload.email || '').trim().toLowerCase();
    const phone = String(payload.phone || '').trim();
    const address = String(payload.address || '').trim();
    const birthDate = String(payload.birth_date || '').slice(0, 10);
    const gender = payload.gender === 'Perempuan' ? 'Perempuan' : 'Laki-laki';
    const manualCode = String(payload.member_code || '').trim().toUpperCase();

    if (!name || email.indexOf('@') === -1 || !phone || !address || !birthDate) {
      throw new Error('Semua kolom biodata anggota wajib diisi.');
    }
    if (manualCode && !/^[A-Z0-9._-]{3,40}$/.test(manualCode)) {
      throw new Error('Kode barcode manual harus 3–40 karakter (huruf, angka, -, _, atau .).');
    }

    const rows = readSheetObjects_(ss, SHEET_NAMES.MEMBERS);
    const id = payload.id ? Number(payload.id) : null;
    if (rows.some((r) => String(r.email).toLowerCase() === email && Number(r.id) !== id)) {
      throw new Error('Email anggota sudah terdaftar.');
    }

    if (id) {
      const existing = rows.find((r) => Number(r.id) === id);
      if (!existing) throw new Error('Anggota tidak ditemukan.');
      const finalCode = manualCode || String(existing.member_code);
      if (rows.some((r) => String(r.member_code).toUpperCase() === finalCode && Number(r.id) !== id)) {
        throw new Error('Kode barcode "' + finalCode + '" sudah digunakan anggota lain.');
      }
      updateRowByIndex_(ss, SHEET_NAMES.MEMBERS, existing._rowIndex, [
        id,
        finalCode,
        name,
        email,
        phone,
        address,
        birthDate,
        gender,
        existing.created_at,
      ]);
    } else {
      const newId = nextId_(rows);
      const year = new Date().getFullYear();
      const memberCode = manualCode || ('LIB-' + year + '-' + ('0000' + newId).slice(-4));
      if (rows.some((r) => String(r.member_code).toUpperCase() === memberCode)) {
        throw new Error('Kode barcode "' + memberCode + '" sudah digunakan anggota lain.');
      }
      appendRows_(ss, SHEET_NAMES.MEMBERS, [
        [newId, memberCode, name, email, phone, address, birthDate, gender, formatDateTimeIso_(new Date())],
      ]);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function deleteMember(token, id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const loans = readSheetObjects_(ss, SHEET_NAMES.LOANS);
    if (loans.some((l) => Number(l.member_id) === Number(id))) {
      throw new Error('Anggota memiliki riwayat transaksi sehingga tidak dapat dihapus.');
    }
    const rows = readSheetObjects_(ss, SHEET_NAMES.MEMBERS);
    const target = rows.find((r) => Number(r.id) === Number(id));
    if (!target) throw new Error('Anggota tidak ditemukan.');
    deleteRowByIndex_(ss, SHEET_NAMES.MEMBERS, target._rowIndex);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// ===========================
// LOANS, RETURNS & FINES
// ===========================

function getLoansAndFines(token) {
  const ss = getSpreadsheet_();
  requireSession_(ss, token, false);
  syncOverdueItems_(ss);

  const loans = readSheetObjects_(ss, SHEET_NAMES.LOANS);
  const loanItems = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);
  const members = readSheetObjects_(ss, SHEET_NAMES.MEMBERS);
  const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
  const racks = readSheetObjects_(ss, SHEET_NAMES.RACKS);
  const settings = getSettingsMap_(ss);

  const memberMap = {};
  members.forEach((m) => (memberMap[Number(m.id)] = m));
  const bookMap = {};
  books.forEach((b) => (bookMap[Number(b.id)] = b));
  const rackMap = {};
  racks.forEach((r) => (rackMap[Number(r.id)] = r));

  const enrichedLoans = loans
    .map((l) => {
      const m = memberMap[Number(l.member_id)] || {};
      const items = loanItems
        .filter((li) => Number(li.loan_id) === Number(l.id))
        .map((li) => {
          const b = bookMap[Number(li.book_id)] || {};
          const r = rackMap[Number(b.rack_id)] || {};
          return {
            id: Number(li.id),
            loan_id: Number(li.loan_id),
            book_id: Number(li.book_id),
            book_title: b.title || '-',
            rack_code: r.code || '-',
            duration_days: Number(li.duration_days),
            due_date: String(li.due_date).slice(0, 10),
            returned_at: li.returned_at || null,
            status: li.status,
            fine_amount: Number(li.fine_amount) || 0,
            fine_status: li.fine_status,
            fine_paid_at: li.fine_paid_at || null,
          };
        });
      return {
        id: Number(l.id),
        loan_code: l.loan_code,
        member_id: Number(l.member_id),
        member_code: m.member_code || '-',
        member_name: m.name || '-',
        member_email: m.email || '-',
        loan_date: String(l.loan_date).slice(0, 10),
        notes: l.notes || '',
        items: items,
      };
    })
    .reverse();

  const emailLogs = readSheetObjects_(ss, SHEET_NAMES.EMAIL_LOGS).slice().reverse().slice(0, 30);

  const fines = [];
  let totalUnpaid = 0;
  let totalPaid = 0;

  enrichedLoans.forEach((loan) => {
    loan.items.forEach((item) => {
      const isOverdueUnreturned = !item.returned_at && item.status === 'Jatuh Tempo';
      if (item.fine_amount > 0 || isOverdueUnreturned) {
        if (item.fine_status === 'Di Denda') totalUnpaid += item.fine_amount;
        if (item.fine_status === 'Lunas') totalPaid += item.fine_amount;
        const lastLog = emailLogs.find(
          (el) => (Number(el.loan_item_id) === item.id || Number(el.member_id) === loan.member_id) && el.status === 'Terkirim'
        );
        fines.push({
          id: item.id,
          loan_code: loan.loan_code,
          member_id: loan.member_id,
          member_code: loan.member_code,
          member_name: loan.member_name,
          member_email: loan.member_email,
          book_title: item.book_title,
          due_date: item.due_date,
          returned_at: item.returned_at,
          loan_status: item.status,
          days_late: calculateDaysLate_(item.due_date, item.returned_at),
          fine_amount: item.fine_amount,
          fine_status: item.fine_status,
          fine_paid_at: item.fine_paid_at,
          last_reminded_at: lastLog ? lastLog.sent_at : null,
        });
      }
    });
  });

  return {
    loans: enrichedLoans,
    fines: fines,
    fineTotals: { totalUnpaid: totalUnpaid, totalPaid: totalPaid },
    finePerDay: settings.fine_per_day,
    notificationSettings: settings,
    emailLogs: emailLogs,
  };
}

function createLoan(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    const user = requireSession_(ss, token, false);
    const memberId = Number(payload.member_id);
    const notes = String(payload.notes || '').trim();
    const items = Array.isArray(payload.items) ? payload.items : [];

    if (!memberId || items.length === 0) {
      throw new Error('Pilih anggota dan minimal satu buku.');
    }

    const members = readSheetObjects_(ss, SHEET_NAMES.MEMBERS);
    if (!members.some((m) => Number(m.id) === memberId)) {
      throw new Error('Anggota tidak ditemukan.');
    }

    const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
    const loans = readSheetObjects_(ss, SHEET_NAMES.LOANS);
    const loanItems = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);

    // Validate stock first before mutating
    const bookUpdates = [];
    for (let i = 0; i < items.length; i++) {
      const bookId = Number(items[i].book_id);
      const duration = Math.max(1, Math.min(90, Number(items[i].duration_days) || 7));
      const book = books.find((b) => Number(b.id) === bookId);
      if (!book) throw new Error('Salah satu buku tidak ditemukan.');
      if (Number(book.stock_available) < 1) {
        throw new Error('Stok buku "' + book.title + '" sedang habis.');
      }
      bookUpdates.push({ book: book, duration: duration });
    }

    const loanId = nextId_(loans);
    const todayStr = formatDateIso_(new Date());
    const nowStr = formatDateTimeIso_(new Date());
    const loanCode = 'TRX-' + new Date().getFullYear() + '-' + ('0000' + loanId).slice(-4);

    appendRows_(ss, SHEET_NAMES.LOANS, [[loanId, loanCode, memberId, user.id, todayStr, notes, nowStr]]);

    let nextItemId = nextId_(loanItems);
    const newItemRows = [];

    bookUpdates.forEach((entry) => {
      const b = entry.book;
      const dueDate = addDaysIso_(todayStr, entry.duration);
      newItemRows.push([nextItemId++, loanId, Number(b.id), entry.duration, dueDate, '', 'Normal', 0, 'Tidak Ada', '']);
      updateRowByIndex_(ss, SHEET_NAMES.BOOKS, b._rowIndex, [
        b.id,
        b.title,
        b.author,
        b.publisher,
        b.isbn,
        b.publish_year,
        b.cover_url,
        b.category_id,
        b.rack_id,
        b.stock_total,
        Number(b.stock_available) - 1,
        b.created_at,
      ]);
    });

    appendRows_(ss, SHEET_NAMES.LOAN_ITEMS, newItemRows);
    return { ok: true, loan_code: loanCode };
  } finally {
    lock.releaseLock();
  }
}

function returnLoanItems(token, loanId, itemIdOrNull) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const settings = getSettingsMap_(ss);
    const todayStr = formatDateIso_(new Date());
    const nowStr = formatDateTimeIso_(new Date());

    const loanItems = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);
    const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);

    const targets = loanItems.filter(
      (li) =>
        Number(li.loan_id) === Number(loanId) &&
        !li.returned_at &&
        (!itemIdOrNull || Number(li.id) === Number(itemIdOrNull))
    );

    if (targets.length === 0) {
      throw new Error('Tidak ada item buku aktif yang perlu dikembalikan.');
    }

    targets.forEach((item) => {
      const daysLate = calculateDaysLate_(item.due_date, todayStr);
      const fineAmount = daysLate * settings.fine_per_day;
      const fineStatus = fineAmount > 0 ? 'Di Denda' : 'Tidak Ada';

      updateRowByIndex_(ss, SHEET_NAMES.LOAN_ITEMS, item._rowIndex, [
        item.id,
        item.loan_id,
        item.book_id,
        item.duration_days,
        String(item.due_date).slice(0, 10),
        nowStr,
        'Dikembalikan',
        fineAmount,
        fineStatus,
        item.fine_paid_at || '',
      ]);

      const b = books.find((bk) => Number(bk.id) === Number(item.book_id));
      if (b) {
        const restoredStock = Math.min(Number(b.stock_total), Number(b.stock_available) + 1);
        b.stock_available = restoredStock;
        updateRowByIndex_(ss, SHEET_NAMES.BOOKS, b._rowIndex, [
          b.id,
          b.title,
          b.author,
          b.publisher,
          b.isbn,
          b.publish_year,
          b.cover_url,
          b.category_id,
          b.rack_id,
          b.stock_total,
          restoredStock,
          b.created_at,
        ]);
      }
    });

    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function payFine(token, itemId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const loanItems = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);
    const target = loanItems.find((li) => Number(li.id) === Number(itemId));
    if (!target || Number(target.fine_amount) <= 0) {
      throw new Error('Data denda tidak ditemukan.');
    }
    if (target.fine_status === 'Lunas') {
      throw new Error('Denda ini sudah lunas.');
    }
    const nowStr = formatDateTimeIso_(new Date());
    updateRowByIndex_(ss, SHEET_NAMES.LOAN_ITEMS, target._rowIndex, [
      target.id,
      target.loan_id,
      target.book_id,
      target.duration_days,
      String(target.due_date).slice(0, 10),
      target.returned_at || '',
      target.status,
      target.fine_amount,
      'Lunas',
      nowStr,
    ]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function sendAndLogGasEmail_(ss, params) {
  const email = String(params.recipientEmail || '').replace(/[\r\n]+/g, ' ').trim();
  const subject = String(params.subject || '').replace(/[\r\n]+/g, ' ').trim();
  const body = String(params.body || '');
  const nowStr = formatDateTimeIso_(new Date());

  let status = 'Terkirim';
  let errorMsg = '';
  if (!email || email.indexOf('@') === -1) {
    status = 'Gagal';
    errorMsg = 'Alamat email anggota tidak valid.';
  } else {
    try {
      MailApp.sendEmail(email, subject, body);
    } catch (err) {
      status = 'Gagal';
      errorMsg = err && err.message ? err.message : 'Gagal mengirim email via MailApp.';
    }
  }

  const logs = readSheetObjects_(ss, SHEET_NAMES.EMAIL_LOGS);
  const newId = nextId_(logs);
  appendRows_(ss, SHEET_NAMES.EMAIL_LOGS, [
    [
      newId,
      params.memberId || '',
      params.loanItemId || '',
      email,
      params.recipientName || '',
      params.triggerType || 'Manual',
      params.category || 'Denda',
      subject,
      body,
      status,
      errorMsg,
      nowStr,
    ],
  ]);

  return { id: newId, status: status, error_message: errorMsg, recipient_email: email };
}

function sendManualFineReminder(token, itemId, customSubject, customMessage) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    ensureInitialized_();
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    syncOverdueItems_(ss);

    const settings = getSettingsMap_(ss);
    const items = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);
    const item = items.find((li) => Number(li.id) === Number(itemId));
    if (!item) throw new Error('Data peminjaman atau denda tidak ditemukan.');

    const loans = readSheetObjects_(ss, SHEET_NAMES.LOANS);
    const loan = loans.find((l) => Number(l.id) === Number(item.loan_id));
    const members = readSheetObjects_(ss, SHEET_NAMES.MEMBERS);
    const member = loan ? members.find((m) => Number(m.id) === Number(loan.member_id)) : null;
    const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
    const book = books.find((b) => Number(b.id) === Number(item.book_id));

    if (!loan || !member || !book) throw new Error('Data anggota atau buku tidak lengkap.');

    const daysLate = calculateDaysLate_(item.due_date, item.returned_at);
    const isOverdueUnreturned = !item.returned_at && item.status === 'Jatuh Tempo';
    const category = isOverdueUnreturned && Number(item.fine_amount) > 0
      ? 'Jatuh Tempo & Denda'
      : isOverdueUnreturned
        ? 'Jatuh Tempo'
        : 'Denda';

    const subject = String(customSubject || '').trim() || ('[' + settings.library_name + '] Pengingat ' + category + ' — ' + book.title);
    const body = String(customMessage || '').trim() || [
      'Halo ' + member.name + ' (' + member.member_code + '),',
      '',
      'Kami mengingatkan terkait catatan peminjaman buku Anda di ' + settings.library_name + ':',
      '- Kode Transaksi : ' + loan.loan_code,
      '- Judul Buku     : ' + book.title,
      '- Jatuh Tempo    : ' + String(item.due_date).slice(0, 10),
      '- Keterlambatan  : ' + daysLate + ' hari',
      '- Nominal Denda  : Rp' + Number(item.fine_amount || 0).toLocaleString('id-ID') + ' (' + item.fine_status + ')',
      '',
      'Mohon segera menyelesaikan pengembalian buku dan/atau administrasi denda di perpustakaan.',
      '',
      'Terima kasih,',
      'Petugas ' + settings.library_name,
    ].join('\n');

    return sendAndLogGasEmail_(ss, {
      memberId: Number(member.id),
      loanItemId: Number(item.id),
      recipientEmail: member.email,
      recipientName: member.name,
      triggerType: 'Manual',
      category: category,
      subject: subject,
      body: body,
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Dapat dijalankan manual oleh petugas dari UI atau dijadwalkan sebagai Time-Driven Trigger di Apps Script.
 */
function runAutomaticOverdueEmails(tokenOrNull, forceRun) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    ensureInitialized_();
    const ss = getSpreadsheet_();
    if (tokenOrNull) {
      requireSession_(ss, tokenOrNull, false);
    }
    syncOverdueItems_(ss);
    const settings = getSettingsMap_(ss);
    if (!settings.auto_email_enabled && !forceRun) {
      return { checkedMembers: 0, sentCount: 0, failedCount: 0 };
    }

    const items = readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS);
    const loans = readSheetObjects_(ss, SHEET_NAMES.LOANS);
    const members = readSheetObjects_(ss, SHEET_NAMES.MEMBERS);
    const books = readSheetObjects_(ss, SHEET_NAMES.BOOKS);
    const logs = readSheetObjects_(ss, SHEET_NAMES.EMAIL_LOGS);

    const loanMap = {};
    loans.forEach((l) => (loanMap[Number(l.id)] = l));
    const memberMap = {};
    members.forEach((m) => (memberMap[Number(m.id)] = m));
    const bookMap = {};
    books.forEach((b) => (bookMap[Number(b.id)] = b));

    const grouped = {};
    items.forEach((li) => {
      const isOverdue = !li.returned_at && li.status === 'Jatuh Tempo';
      const hasUnpaidFine = li.fine_status === 'Di Denda' && Number(li.fine_amount) > 0;
      if (!isOverdue && !hasUnpaidFine) return;
      const loan = loanMap[Number(li.loan_id)];
      if (!loan) return;
      const mId = Number(loan.member_id);
      if (!grouped[mId]) grouped[mId] = [];
      grouped[mId].push({ item: li, loan: loan, book: bookMap[Number(li.book_id)] || {} });
    });

    const cooldownMs = settings.email_reminder_interval_hours * 3600 * 1000;
    const nowMs = Date.now();
    let checkedMembers = 0;
    let sentCount = 0;
    let failedCount = 0;

    Object.keys(grouped).forEach((mIdStr) => {
      checkedMembers++;
      const mId = Number(mIdStr);
      const member = memberMap[mId];
      if (!member) return;

      if (!forceRun) {
        const recent = logs.some((lg) => {
          if (Number(lg.member_id) !== mId || lg.status !== 'Terkirim') return false;
          const sentMs = new Date(String(lg.sent_at).replace(' ', 'T')).getTime();
          return isFinite(sentMs) && (nowMs - sentMs) < cooldownMs;
        });
        if (recent) return;
      }

      const entries = grouped[mId];
      let totalFine = 0;
      const lines = entries.map((en, idx) => {
        const fineAmt = en.item.fine_status === 'Di Denda' ? Number(en.item.fine_amount || 0) : 0;
        totalFine += fineAmt;
        return (
          (idx + 1) + '. ' + (en.book.title || '-') + ' (' + en.loan.loan_code + ') — Tempo ' +
          String(en.item.due_date).slice(0, 10) + ' · Denda Rp' + fineAmt.toLocaleString('id-ID')
        );
      });

      const subject = '[' + settings.library_name + '] Notifikasi Otomatis Jatuh Tempo & Denda (' + member.member_code + ')';
      const body = [
        'Halo ' + member.name + ' (' + member.member_code + '),',
        '',
        'Sistem ' + settings.library_name + ' mencatat adanya buku yang melewati jatuh tempo dan/atau denda aktif:',
        '',
        lines.join('\n'),
        '',
        'Total Tunggakan Denda: Rp' + totalFine.toLocaleString('id-ID'),
        'Mohon segera mengembalikan buku dan menyelesaikan administrasi di perpustakaan.',
      ].join('\n');

      const res = sendAndLogGasEmail_(ss, {
        memberId: mId,
        loanItemId: Number(entries[0].item.id),
        recipientEmail: member.email,
        recipientName: member.name,
        triggerType: 'Otomatis',
        category: 'Jatuh Tempo & Denda',
        subject: subject,
        body: body,
      });
      if (res.status === 'Terkirim') sentCount++;
      else failedCount++;
    });

    return { checkedMembers: checkedMembers, sentCount: sentCount, failedCount: failedCount };
  } finally {
    lock.releaseLock();
  }
}

// ===========================
// LIBRARY VISITS (BUKU TAMU)
// ===========================

function createVisitInternal_(ss, payload, staffId) {
  const members = readSheetObjects_(ss, SHEET_NAMES.MEMBERS);
  const visits = readSheetObjects_(ss, SHEET_NAMES.VISITS);

  const memberCodeInput = String(payload && payload.member_code ? payload.member_code : '').trim().toUpperCase();
  const memberIdInput = payload && payload.member_id ? Number(payload.member_id) : null;
  let matchedMember = null;
  if (memberIdInput) {
    matchedMember = members.find((m) => Number(m.id) === memberIdInput) || null;
  } else if (memberCodeInput) {
    matchedMember = members.find((m) => String(m.member_code).toUpperCase() === memberCodeInput) || null;
  }

  if ((memberIdInput || memberCodeInput) && !matchedMember) {
    throw new Error('Anggota dengan kode tersebut tidak ditemukan.');
  }

  const purpose = String(payload && payload.purpose ? payload.purpose : '').trim();
  if (VISIT_PURPOSES_GAS.indexOf(purpose) === -1) {
    throw new Error('Tujuan kunjungan tidak valid.');
  }

  const visitorType = matchedMember ? 'Anggota' : 'Tamu';
  const visitorName = matchedMember
    ? String(matchedMember.name)
    : String(payload && payload.visitor_name ? payload.visitor_name : '').trim();
  const visitorIdentifier = matchedMember
    ? String(matchedMember.member_code)
    : String(payload && payload.visitor_identifier ? payload.visitor_identifier : 'Pengunjung Umum').trim();
  const notes = String(payload && payload.notes ? payload.notes : '').trim();

  if (!visitorName || visitorName.length < 2) {
    throw new Error('Nama pengunjung minimal 2 karakter atau pilih anggota terdaftar.');
  }

  const newId = nextId_(visits);
  const visitCode = 'VST-' + new Date().getFullYear() + '-' + ('0000' + newId).slice(-4);
  const visitDate = formatDateIso_(new Date());
  const checkInAt = formatDateTimeIso_(new Date());

  appendRows_(ss, SHEET_NAMES.VISITS, [
    [
      newId,
      visitCode,
      matchedMember ? Number(matchedMember.id) : '',
      visitorName,
      visitorIdentifier,
      visitorType,
      purpose,
      notes,
      visitDate,
      checkInAt,
      '',
      staffId || '',
    ],
  ]);

  return {
    id: newId,
    visit_code: visitCode,
    member_id: matchedMember ? Number(matchedMember.id) : null,
    visitor_name: visitorName,
    visitor_identifier: visitorIdentifier,
    visitor_type: visitorType,
    purpose: purpose,
    notes: notes,
    visit_date: visitDate,
    check_in_at: checkInAt,
    check_out_at: null,
  };
}

function getVisits(token, filters) {
  ensureInitialized_();
  const ss = getSpreadsheet_();
  requireSession_(ss, token, false);
  const visits = readSheetObjects_(ss, SHEET_NAMES.VISITS);
  const todayStr = formatDateIso_(new Date());

  const range = filters && filters.range ? String(filters.range) : '30d';
  const purpose = filters && filters.purpose ? String(filters.purpose) : '';
  const q = filters && filters.q ? String(filters.q).trim().toLowerCase() : '';

  const cutoff7 = formatDateIso_(daysAgoDate_(6));
  const cutoff30 = formatDateIso_(daysAgoDate_(29));

  const filtered = visits
    .slice()
    .reverse()
    .filter((v) => {
      const vd = String(v.visit_date).slice(0, 10);
      if (range === 'today' && vd !== todayStr) return false;
      if (range === '7d' && vd < cutoff7) return false;
      if (range === '30d' && vd < cutoff30) return false;
      if (purpose && v.purpose !== purpose) return false;
      if (q) {
        const hay = (v.visit_code + ' ' + v.visitor_name + ' ' + v.visitor_identifier + ' ' + v.purpose + ' ' + (v.notes || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    })
    .map((v) => ({
      id: Number(v.id),
      visit_code: v.visit_code,
      member_id: v.member_id ? Number(v.member_id) : null,
      visitor_name: v.visitor_name,
      visitor_identifier: v.visitor_identifier,
      visitor_type: v.visitor_type,
      purpose: v.purpose,
      notes: v.notes || '',
      visit_date: String(v.visit_date).slice(0, 10),
      check_in_at: v.check_in_at,
    }));

  const breakdownMap = {};
  filtered.forEach((v) => {
    breakdownMap[v.purpose] = (breakdownMap[v.purpose] || 0) + 1;
  });
  const purposeBreakdown = Object.keys(breakdownMap)
    .map((k) => ({ purpose: k, count: breakdownMap[k] }))
    .sort((a, b) => b.count - a.count);

  return {
    visits: filtered,
    summary: {
      todayVisitsCount: visits.filter((v) => String(v.visit_date).slice(0, 10) === todayStr).length,
      totalVisitsCount: visits.length,
      filteredCount: filtered.length,
    },
    purposeBreakdown: purposeBreakdown,
    purposes: VISIT_PURPOSES_GAS,
  };
}

function recordVisit(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    ensureInitialized_();
    const ss = getSpreadsheet_();
    const user = requireSession_(ss, token, false);
    const visit = createVisitInternal_(ss, payload, user.id);
    return { ok: true, visit: visit };
  } finally {
    lock.releaseLock();
  }
}

function deleteVisit(token, visitId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    ensureInitialized_();
    const ss = getSpreadsheet_();
    requireSession_(ss, token, false);
    const visits = readSheetObjects_(ss, SHEET_NAMES.VISITS);
    const target = visits.find((v) => Number(v.id) === Number(visitId));
    if (!target) throw new Error('Data kunjungan tidak ditemukan.');
    deleteRowByIndex_(ss, SHEET_NAMES.VISITS, target._rowIndex);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

// ===========================
// SUPER ADMIN EXCLUSIVE
// ===========================

function getAccounts(token) {
  const ss = getSpreadsheet_();
  requireSession_(ss, token, true);
  const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
  return {
    accounts: users.map((u) => ({
      id: Number(u.id),
      name: u.name,
      email: u.email,
      role: u.role,
      is_active: Number(u.is_active),
      created_at: u.created_at,
    })),
  };
}

function createAccount(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, true);
    const name = String(payload.name || '').trim();
    const email = String(payload.email || '').trim().toLowerCase();
    const password = String(payload.password || '');
    const role = payload.role === 'super_admin' ? 'super_admin' : 'admin';

    if (name.length < 2 || email.indexOf('@') === -1 || password.length < 6) {
      throw new Error('Nama, email valid, dan kata sandi (min 6 karakter) wajib diisi.');
    }
    const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
    if (users.some((u) => String(u.email).toLowerCase() === email)) {
      throw new Error('Email akun sudah terdaftar.');
    }
    appendRows_(ss, SHEET_NAMES.USERS, [
      [nextId_(users), name, email, hashPassword_(password), role, 1, formatDateTimeIso_(new Date())],
    ]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function toggleAccountStatus(token, id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    const current = requireSession_(ss, token, true);
    if (current.id === Number(id)) throw new Error('Tidak dapat menonaktifkan akun sendiri.');
    const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
    const target = users.find((u) => Number(u.id) === Number(id));
    if (!target) throw new Error('Akun tidak ditemukan.');
    const nextState = Number(target.is_active) === 1 ? 0 : 1;
    updateRowByIndex_(ss, SHEET_NAMES.USERS, target._rowIndex, [
      target.id,
      target.name,
      target.email,
      target.password_hash,
      target.role,
      nextState,
      target.created_at,
    ]);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function deleteAccount(token, id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    const current = requireSession_(ss, token, true);
    if (current.id === Number(id)) throw new Error('Tidak dapat menghapus akun sendiri.');
    const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
    const target = users.find((u) => Number(u.id) === Number(id));
    if (!target) throw new Error('Akun tidak ditemukan.');
    deleteRowByIndex_(ss, SHEET_NAMES.USERS, target._rowIndex);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function saveSettings(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const ss = getSpreadsheet_();
    requireSession_(ss, token, true);
    const finePerDay = Number(payload.fine_per_day);
    const defaultLoanDays = Number(payload.default_loan_days);
    const libraryName = String(payload.library_name || 'Perpustakaan Digital Sekolah').trim();

    if (!isFinite(finePerDay) || finePerDay < 0) throw new Error('Tarif denda tidak valid.');
    if (!isFinite(defaultLoanDays) || defaultLoanDays < 1 || defaultLoanDays > 90) {
      throw new Error('Durasi pinjam default harus antara 1 hingga 90 hari.');
    }

    const rows = readSheetObjects_(ss, SHEET_NAMES.SETTINGS);
    const nowStr = formatDateTimeIso_(new Date());
    const updates = {
      fine_per_day: String(Math.round(finePerDay)),
      default_loan_days: String(Math.round(defaultLoanDays)),
      library_name: libraryName,
    };
    if (typeof payload.auto_email_enabled === 'boolean') {
      updates.auto_email_enabled = payload.auto_email_enabled ? '1' : '0';
    }
    if (payload.email_reminder_interval_hours !== undefined) {
      const interval = Math.max(1, Math.min(720, Math.round(Number(payload.email_reminder_interval_hours) || 24)));
      updates.email_reminder_interval_hours = String(interval);
    }

    Object.keys(updates).forEach((key) => {
      const existing = rows.find((r) => r.key === key);
      if (existing) {
        updateRowByIndex_(ss, SHEET_NAMES.SETTINGS, existing._rowIndex, [key, updates[key], nowStr]);
      } else {
        appendRows_(ss, SHEET_NAMES.SETTINGS, [[key, updates[key], nowStr]]);
      }
    });

    syncOverdueItems_(ss);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function exportBackupJson(token) {
  const ss = getSpreadsheet_();
  const user = requireSession_(ss, token, true);
  const stripMeta = function (rows) {
    return rows.map(function (r) {
      const copy = {};
      Object.keys(r).forEach(function (k) {
        if (k !== '_rowIndex') copy[k] = r[k];
      });
      return copy;
    });
  };
  return {
    app: 'PustakaSekolah',
    version: 1,
    exportedAt: formatDateTimeIso_(new Date()),
    exportedBy: user.email,
    data: {
      settings: stripMeta(readSheetObjects_(ss, SHEET_NAMES.SETTINGS)),
      categories: stripMeta(readSheetObjects_(ss, SHEET_NAMES.CATEGORIES)),
      racks: stripMeta(readSheetObjects_(ss, SHEET_NAMES.RACKS)),
      books: stripMeta(readSheetObjects_(ss, SHEET_NAMES.BOOKS)),
      members: stripMeta(readSheetObjects_(ss, SHEET_NAMES.MEMBERS)),
      loans: stripMeta(readSheetObjects_(ss, SHEET_NAMES.LOANS)),
      loan_items: stripMeta(readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS)),
      library_visits: stripMeta(readSheetObjects_(ss, SHEET_NAMES.VISITS)),
    },
  };
}

function restoreBackupJson(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    ensureInitialized_();
    const ss = getSpreadsheet_();
    requireSession_(ss, token, true);
    if (!payload || payload.app !== 'PustakaSekolah' || !payload.data) {
      throw new Error('Format file backup JSON tidak valid.');
    }
    const d = payload.data;
    const replaceSheet = function (sheetName, rowsData) {
      const sheet = ss.getSheetByName(sheetName);
      const headers = SHEET_HEADERS[sheetName];
      sheet.clearContents();
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      if (Array.isArray(rowsData) && rowsData.length > 0) {
        const matrix = rowsData.map(function (obj) {
          return headers.map(function (h) {
            return obj[h] !== undefined && obj[h] !== null ? obj[h] : '';
          });
        });
        sheet.getRange(2, 1, matrix.length, headers.length).setValues(matrix);
      }
    };
    if (Array.isArray(d.settings) && d.settings.length > 0) replaceSheet(SHEET_NAMES.SETTINGS, d.settings);
    replaceSheet(SHEET_NAMES.CATEGORIES, d.categories || []);
    replaceSheet(SHEET_NAMES.RACKS, d.racks || []);
    replaceSheet(SHEET_NAMES.BOOKS, d.books || []);
    replaceSheet(SHEET_NAMES.MEMBERS, d.members || []);
    replaceSheet(SHEET_NAMES.LOANS, d.loans || []);
    replaceSheet(SHEET_NAMES.LOAN_ITEMS, d.loan_items || []);
    if (Array.isArray(d.library_visits)) {
      replaceSheet(SHEET_NAMES.VISITS, d.library_visits);
    }
    return {
      ok: true,
      restored: {
        categories: (d.categories || []).length,
        racks: (d.racks || []).length,
        books: (d.books || []).length,
        members: (d.members || []).length,
        loans: (d.loans || []).length,
        loan_items: (d.loan_items || []).length,
        library_visits: Array.isArray(d.library_visits) ? d.library_visits.length : 0,
      },
    };
  } finally {
    lock.releaseLock();
  }
}

function getDataSummary(token) {
  ensureInitialized_();
  const ss = getSpreadsheet_();
  requireSession_(ss, token, true);
  const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
  return {
    summary: {
      categories: readSheetObjects_(ss, SHEET_NAMES.CATEGORIES).length,
      racks: readSheetObjects_(ss, SHEET_NAMES.RACKS).length,
      books: readSheetObjects_(ss, SHEET_NAMES.BOOKS).length,
      members: readSheetObjects_(ss, SHEET_NAMES.MEMBERS).length,
      loans: readSheetObjects_(ss, SHEET_NAMES.LOANS).length,
      loan_items: readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS).length,
      library_visits: readSheetObjects_(ss, SHEET_NAMES.VISITS).length,
      email_logs: readSheetObjects_(ss, SHEET_NAMES.EMAIL_LOGS).length,
      admin_accounts: users.filter((u) => u.role !== 'super_admin').length,
    },
  };
}

function resetAllData(token, payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    ensureInitialized_();
    const ss = getSpreadsheet_();
    const currentUser = requireSession_(ss, token, true);

    const mode = payload && payload.mode === 'demo' ? 'demo' : 'empty';
    const confirmationText = String(payload && payload.confirmationText ? payload.confirmationText : '').trim();
    const password = String(payload && payload.password ? payload.password : '');
    const includeAdminAccounts = Boolean(payload && payload.includeAdminAccounts);
    const resetSettings = Boolean(payload && payload.resetSettings);

    if (confirmationText !== 'HAPUS SEMUA DATA') {
      throw new Error('Ketik teks konfirmasi persis "HAPUS SEMUA DATA".');
    }
    if (!password) {
      throw new Error('Masukkan kata sandi Super Admin untuk memverifikasi tindakan ini.');
    }

    const users = readSheetObjects_(ss, SHEET_NAMES.USERS);
    const userRecord = users.find((u) => Number(u.id) === Number(currentUser.id));
    if (!userRecord || !verifyPassword_(password, userRecord.password_hash)) {
      throw new Error('Kata sandi Super Admin tidak sesuai.');
    }

    const clearSheetKeepHeader = function (sheetName) {
      const sheet = ss.getSheetByName(sheetName);
      if (!sheet) return;
      const headers = SHEET_HEADERS[sheetName];
      sheet.clearContents();
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    };

    [
      SHEET_NAMES.EMAIL_LOGS,
      SHEET_NAMES.VISITS,
      SHEET_NAMES.LOAN_ITEMS,
      SHEET_NAMES.LOANS,
      SHEET_NAMES.BOOKS,
      SHEET_NAMES.MEMBERS,
      SHEET_NAMES.RACKS,
      SHEET_NAMES.CATEGORIES,
    ].forEach(clearSheetKeepHeader);

    if (includeAdminAccounts) {
      const remainingUsers = users.filter(
        (u) => Number(u.id) === Number(currentUser.id) || u.role === 'super_admin'
      );
      clearSheetKeepHeader(SHEET_NAMES.USERS);
      if (remainingUsers.length > 0) {
        appendRows_(
          ss,
          SHEET_NAMES.USERS,
          remainingUsers.map((u) => [
            u.id,
            u.name,
            u.email,
            u.password_hash,
            u.role,
            u.is_active,
            u.created_at,
          ])
        );
      }
      const allowedUserIds = remainingUsers.map((u) => Number(u.id));
      const sessions = readSheetObjects_(ss, SHEET_NAMES.SESSIONS).filter(
        (s) => allowedUserIds.indexOf(Number(s.user_id)) !== -1
      );
      clearSheetKeepHeader(SHEET_NAMES.SESSIONS);
      if (sessions.length > 0) {
        appendRows_(
          ss,
          SHEET_NAMES.SESSIONS,
          sessions.map((s) => [s.token_hash, s.user_id, s.expires_at, s.created_at])
        );
      }
    }

    if (resetSettings) {
      clearSheetKeepHeader(SHEET_NAMES.SETTINGS);
      const now = formatDateTimeIso_(new Date());
      appendRows_(ss, SHEET_NAMES.SETTINGS, [
        ['fine_per_day', '10000', now],
        ['default_loan_days', '7', now],
        ['library_name', 'Perpustakaan Digital Sekolah', now],
        ['auto_email_enabled', '1', now],
        ['email_reminder_interval_hours', '24', now],
      ]);
    }

    if (mode === 'demo') {
      initializeSheets();
    }

    const updatedUsers = readSheetObjects_(ss, SHEET_NAMES.USERS);
    return {
      ok: true,
      mode: mode,
      summary: {
        categories: readSheetObjects_(ss, SHEET_NAMES.CATEGORIES).length,
        racks: readSheetObjects_(ss, SHEET_NAMES.RACKS).length,
        books: readSheetObjects_(ss, SHEET_NAMES.BOOKS).length,
        members: readSheetObjects_(ss, SHEET_NAMES.MEMBERS).length,
        loans: readSheetObjects_(ss, SHEET_NAMES.LOANS).length,
        loan_items: readSheetObjects_(ss, SHEET_NAMES.LOAN_ITEMS).length,
        library_visits: readSheetObjects_(ss, SHEET_NAMES.VISITS).length,
        email_logs: readSheetObjects_(ss, SHEET_NAMES.EMAIL_LOGS).length,
        admin_accounts: updatedUsers.filter((u) => u.role !== 'super_admin').length,
      },
    };
  } finally {
    lock.releaseLock();
  }
}
