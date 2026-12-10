import ExcelJS from 'exceljs';
import {
  dbAll,
  dbGet,
  dbTransaction,
  nowTimestamp,
  seedDemoLibraryData,
  syncPostgresSequences,
} from './db.ts';
import { isValidCoverUrl } from './auth.ts';

function cellToString(val: ExcelJS.CellValue | undefined): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'object') {
    if ('text' in val && typeof val.text === 'string') return val.text.trim();
    if ('result' in val && val.result !== undefined) return String(val.result).trim();
  }
  return String(val).trim();
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// ===========================
// MEMBERS EXCEL EXPORT / IMPORT
// ===========================

export async function exportMembersExcelBuffer(templateOnly = false): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Data Anggota');

  sheet.columns = [
    { header: 'Kode Barcode', key: 'member_code', width: 18 },
    { header: 'Nama Lengkap', key: 'name', width: 26 },
    { header: 'Email', key: 'email', width: 30 },
    { header: 'Nomor Telepon', key: 'phone', width: 18 },
    { header: 'Alamat', key: 'address', width: 34 },
    { header: 'Tanggal Lahir', key: 'birth_date', width: 16 },
    { header: 'Jenis Kelamin', key: 'gender', width: 16 },
  ];

  sheet.getRow(1).font = { bold: true };

  if (templateOnly) {
    sheet.addRow({
      member_code: '(Otomatis)',
      name: 'Contoh Siswa Baru',
      email: 'siswa.baru@sekolah.sch.id',
      phone: '081234567890',
      address: 'Jl. Pendidikan No. 10, Bandung',
      birth_date: '2009-05-15',
      gender: 'Laki-laki',
    });
  } else {
    const members = await dbAll<Record<string, unknown>>('SELECT * FROM members ORDER BY id ASC');
    for (const m of members) {
      sheet.addRow({
        member_code: String(m.member_code ?? ''),
        name: String(m.name ?? ''),
        email: String(m.email ?? ''),
        phone: String(m.phone ?? ''),
        address: String(m.address ?? ''),
        birth_date: String(m.birth_date ?? '').slice(0, 10),
        gender: String(m.gender ?? ''),
      });
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function importMembersFromExcelBuffer(buffer: Buffer): Promise<{
  inserted: number;
  skipped: number;
  errors: string[];
}> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    throw new Error('File Excel kosong atau tidak memiliki baris data.');
  }

  const headerRow = sheet.getRow(1);
  const colIndexMap: Record<string, number> = {};
  headerRow.eachCell((cell, colNumber) => {
    colIndexMap[normalizeHeader(cellToString(cell.value))] = colNumber;
  });

  const findCol = (aliases: string[]): number | undefined => {
    for (const alias of aliases) {
      if (colIndexMap[alias] !== undefined) return colIndexMap[alias];
    }
    return undefined;
  };

  const nameCol = findCol(['namalengkap', 'nama', 'name']);
  const emailCol = findCol(['email', 'surel']);
  const phoneCol = findCol(['nomortelepon', 'telepon', 'notelp', 'hp', 'phone']);
  const addressCol = findCol(['alamat', 'address']);
  const birthCol = findCol(['tanggallahir', 'tgllahir', 'birthdate']);
  const genderCol = findCol(['jeniskelamin', 'kelamin', 'gender']);
  const codeCol = findCol(['kodebarcode', 'kodeanggota', 'membercode']);

  if (!nameCol || !emailCol) {
    throw new Error('Header Excel wajib memiliki minimal kolom "Nama Lengkap" dan "Email".');
  }

  const errors: string[] = [];
  let inserted = 0;
  let skipped = 0;

  const year = new Date().getFullYear();

  await dbTransaction(async (tx) => {
    const maxRow = await tx.get<{ maxId: number | null }>('SELECT MAX(id) AS "maxId" FROM members');
    let nextSeq = Number(maxRow?.maxId ?? 0) + 1;

    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const name = cellToString(row.getCell(nameCol).value);
      const email = cellToString(row.getCell(emailCol).value).toLowerCase();
      if (!name && !email) continue;

      if (!name || !email.includes('@')) {
        skipped++;
        errors.push(`Baris ${r}: Nama atau email tidak valid.`);
        continue;
      }

      if (await tx.get('SELECT id FROM members WHERE LOWER(email) = ?', [email])) {
        skipped++;
        errors.push(`Baris ${r}: Email ${email} sudah terdaftar.`);
        continue;
      }

      const phone = phoneCol ? cellToString(row.getCell(phoneCol).value) || '-' : '-';
      const address = addressCol ? cellToString(row.getCell(addressCol).value) || '-' : '-';
      const rawBirth = birthCol ? cellToString(row.getCell(birthCol).value) : '';
      const birthDate = /^\d{4}-\d{2}-\d{2}$/.test(rawBirth) ? rawBirth : '2009-01-01';
      const rawGender = genderCol ? cellToString(row.getCell(genderCol).value).toLowerCase() : '';
      const gender = rawGender.includes('perempuan') || rawGender === 'p' ? 'Perempuan' : 'Laki-laki';

      let memberCode = codeCol ? cellToString(row.getCell(codeCol).value).trim().toUpperCase() : '';
      if (!memberCode || memberCode === '(OTOMATIS)') {
        do {
          memberCode = `LIB-${year}-${String(nextSeq++).padStart(4, '0')}`;
        } while (await tx.get('SELECT id FROM members WHERE UPPER(member_code) = ?', [memberCode]));
      } else if (!/^[A-Z0-9._-]{3,40}$/.test(memberCode)) {
        skipped++;
        errors.push(`Baris ${r}: Format kode barcode "${memberCode}" tidak valid (gunakan 3-40 huruf/angka/-/_/.)`);
        continue;
      } else if (await tx.get('SELECT id FROM members WHERE UPPER(member_code) = ?', [memberCode])) {
        skipped++;
        errors.push(`Baris ${r}: Kode barcode "${memberCode}" sudah digunakan.`);
        continue;
      }

      await tx.run(
        `
        INSERT INTO members (member_code, name, email, phone, address, birth_date, gender)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
        [memberCode, name, email, phone, address, birthDate, gender],
      );
      inserted++;
    }
  });

  return { inserted, skipped, errors };
}

// ===========================
// BOOKS EXCEL EXPORT / IMPORT
// ===========================

export async function exportBooksExcelBuffer(templateOnly = false): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Data Buku');

  sheet.columns = [
    { header: 'Judul', key: 'title', width: 32 },
    { header: 'Pengarang', key: 'author', width: 24 },
    { header: 'Penerbit', key: 'publisher', width: 22 },
    { header: 'ISBN', key: 'isbn', width: 20 },
    { header: 'Tahun Terbit', key: 'publish_year', width: 14 },
    { header: 'Kategori', key: 'category_name', width: 22 },
    { header: 'Kode Rak', key: 'rack_code', width: 14 },
    { header: 'Stok Total', key: 'stock_total', width: 12 },
    { header: 'Stok Tersedia', key: 'stock_available', width: 14 },
    { header: 'URL Sampul', key: 'cover_url', width: 36 },
  ];

  sheet.getRow(1).font = { bold: true };

  if (templateOnly) {
    sheet.addRow({
      title: 'Contoh Pengantar Basis Data',
      author: 'Dr. Hendra Kusuma',
      publisher: 'Informatika Nusantara',
      isbn: '978-602-999-001-1',
      publish_year: 2025,
      category_name: 'Teknologi & Komputer',
      rack_code: 'R-A1',
      stock_total: 5,
      stock_available: 5,
      cover_url: '',
    });
  } else {
    const books = await dbAll<Record<string, unknown>>(`
      SELECT b.*, c.name AS category_name, r.code AS rack_code
      FROM books b
      JOIN categories c ON c.id = b.category_id
      JOIN racks r ON r.id = b.rack_id
      ORDER BY b.id ASC
    `);

    for (const b of books) {
      sheet.addRow({
        title: String(b.title ?? ''),
        author: String(b.author ?? ''),
        publisher: String(b.publisher ?? ''),
        isbn: String(b.isbn ?? ''),
        publish_year: Number(b.publish_year ?? 2024),
        category_name: String(b.category_name ?? ''),
        rack_code: String(b.rack_code ?? ''),
        stock_total: Number(b.stock_total ?? 0),
        stock_available: Number(b.stock_available ?? 0),
        cover_url: String(b.cover_url ?? ''),
      });
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function importBooksFromExcelBuffer(buffer: Buffer): Promise<{
  inserted: number;
  skipped: number;
  errors: string[];
}> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) {
    throw new Error('File Excel kosong atau tidak memiliki baris data buku.');
  }

  const headerRow = sheet.getRow(1);
  const colIndexMap: Record<string, number> = {};
  headerRow.eachCell((cell, colNumber) => {
    colIndexMap[normalizeHeader(cellToString(cell.value))] = colNumber;
  });

  const findCol = (aliases: string[]): number | undefined => {
    for (const alias of aliases) {
      if (colIndexMap[alias] !== undefined) return colIndexMap[alias];
    }
    return undefined;
  };

  const titleCol = findCol(['judul', 'judulbuku', 'title']);
  const authorCol = findCol(['pengarang', 'penulis', 'author']);
  const publisherCol = findCol(['penerbit', 'publisher']);
  const isbnCol = findCol(['isbn']);
  const yearCol = findCol(['tahunterbit', 'tahun', 'publishyear', 'year']);
  const catCol = findCol(['kategori', 'category', 'categoryname']);
  const rackCol = findCol(['koderak', 'rak', 'rackcode', 'rack']);
  const stockCol = findCol(['stoktotal', 'stok', 'jumlahstok', 'stocktotal']);
  const coverCol = findCol(['urlsampul', 'sampul', 'coverurl']);

  if (!titleCol || !isbnCol) {
    throw new Error('Header Excel wajib memiliki minimal kolom "Judul" dan "ISBN".');
  }

  const errors: string[] = [];
  let inserted = 0;
  let skipped = 0;

  await dbTransaction(async (tx) => {
    for (let r = 2; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const title = cellToString(row.getCell(titleCol).value);
      const isbn = cellToString(row.getCell(isbnCol).value);
      if (!title && !isbn) continue;

      if (!title || !isbn) {
        skipped++;
        errors.push(`Baris ${r}: Judul atau ISBN kosong.`);
        continue;
      }

      if (await tx.get('SELECT id FROM books WHERE isbn = ?', [isbn])) {
        skipped++;
        errors.push(`Baris ${r}: ISBN ${isbn} sudah ada di katalog.`);
        continue;
      }

      const author = authorCol ? cellToString(row.getCell(authorCol).value) || 'Tim Penulis' : 'Tim Penulis';
      const publisher = publisherCol ? cellToString(row.getCell(publisherCol).value) || 'Pustaka Sekolah' : 'Pustaka Sekolah';
      const yearNum = yearCol ? Number.parseInt(cellToString(row.getCell(yearCol).value), 10) : 2024;
      const publishYear = Number.isInteger(yearNum) && yearNum >= 1900 && yearNum <= 2100 ? yearNum : 2024;

      const stockNum = stockCol ? Number.parseInt(cellToString(row.getCell(stockCol).value), 10) : 5;
      const stockTotal = Number.isInteger(stockNum) && stockNum >= 0 ? stockNum : 5;

      const catName = catCol ? cellToString(row.getCell(catCol).value) || 'Umum' : 'Umum';
      let catRow = await tx.get<{ id: number }>('SELECT id FROM categories WHERE LOWER(name) = LOWER(?)', [catName]);
      if (!catRow) {
        const newCatId = await tx.insert('INSERT INTO categories (name, description) VALUES (?, ?)', [
          catName,
          'Ditambahkan otomatis dari import Excel',
        ]);
        catRow = { id: newCatId };
      }

      const rackCode = rackCol ? (cellToString(row.getCell(rackCol).value) || 'R-UMUM').toUpperCase() : 'R-UMUM';
      let rackRow = await tx.get<{ id: number }>('SELECT id FROM racks WHERE UPPER(code) = UPPER(?)', [rackCode]);
      if (!rackRow) {
        const newRackId = await tx.insert('INSERT INTO racks (code, name, location) VALUES (?, ?, ?)', [
          rackCode,
          `Rak ${rackCode}`,
          'Area Perpustakaan',
        ]);
        rackRow = { id: newRackId };
      }

      const rawCover = coverCol ? cellToString(row.getCell(coverCol).value) : '';
      const coverUrl = isValidCoverUrl(rawCover) ? rawCover : '';

      await tx.run(
        `
        INSERT INTO books (title, author, publisher, isbn, publish_year, cover_url, category_id, rack_id, stock_total, stock_available)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [title, author, publisher, isbn, publishYear, coverUrl, catRow.id, rackRow.id, stockTotal, stockTotal],
      );
      inserted++;
    }
  });

  return { inserted, skipped, errors };
}

// ===========================
// VISITS EXCEL EXPORT (STAFF)
// ===========================

export async function exportVisitsExcelBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Kunjungan Perpustakaan');

  sheet.columns = [
    { header: 'Kode Kunjungan', key: 'visit_code', width: 18 },
    { header: 'Tanggal', key: 'visit_date', width: 14 },
    { header: 'Waktu Kunjungan', key: 'check_in_at', width: 20 },
    { header: 'Nama Pengunjung', key: 'visitor_name', width: 26 },
    { header: 'Tipe Pengunjung', key: 'visitor_type', width: 20 },
    { header: 'Kode Anggota / Identitas', key: 'visitor_identifier', width: 22 },
    { header: 'Tujuan Kunjungan', key: 'purpose', width: 28 },
    { header: 'Catatan', key: 'notes', width: 34 },
  ];

  sheet.getRow(1).font = { bold: true };

  const visits = await dbAll<Record<string, unknown>>('SELECT * FROM library_visits ORDER BY id DESC');
  for (const v of visits) {
    sheet.addRow({
      visit_code: String(v.visit_code ?? ''),
      visit_date: String(v.visit_date ?? ''),
      check_in_at: String(v.check_in_at ?? ''),
      visitor_name: String(v.visitor_name ?? ''),
      visitor_type: String(v.visitor_type ?? ''),
      visitor_identifier: String(v.visitor_identifier ?? ''),
      purpose: String(v.purpose ?? ''),
      notes: String(v.notes ?? ''),
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

// ===========================
// FULL DATABASE BACKUP / RESTORE (SUPER ADMIN)
// ===========================

export interface FullBackupPayload {
  app: string;
  version: number;
  exportedAt: string;
  data: {
    settings: Array<{ key: string; value: string; updated_at: string }>;
    categories: Array<{ id: number; name: string; description: string; created_at: string }>;
    racks: Array<{ id: number; code: string; name: string; location: string; created_at: string }>;
    books: Array<Record<string, unknown>>;
    members: Array<Record<string, unknown>>;
    loans: Array<Record<string, unknown>>;
    loan_items: Array<Record<string, unknown>>;
    library_visits?: Array<Record<string, unknown>>;
    staff_directory: Array<{ id: number; name: string; email: string; role: string; is_active: number }>;
  };
}

export async function exportFullBackupJson(): Promise<FullBackupPayload> {
  const settings = await dbAll<{ key: string; value: string; updated_at: string }>(
    'SELECT key, value, updated_at FROM settings',
  );
  const categories = await dbAll<{ id: number; name: string; description: string; created_at: string }>(
    'SELECT * FROM categories ORDER BY id ASC',
  );
  const racks = await dbAll<{ id: number; code: string; name: string; location: string; created_at: string }>(
    'SELECT * FROM racks ORDER BY id ASC',
  );
  const books = await dbAll<Record<string, unknown>>('SELECT * FROM books ORDER BY id ASC');
  const members = await dbAll<Record<string, unknown>>('SELECT * FROM members ORDER BY id ASC');
  const loans = await dbAll<Record<string, unknown>>('SELECT * FROM loans ORDER BY id ASC');
  const loanItems = await dbAll<Record<string, unknown>>('SELECT * FROM loan_items ORDER BY id ASC');
  const libraryVisits = await dbAll<Record<string, unknown>>('SELECT * FROM library_visits ORDER BY id ASC');
  const staffDirectory = await dbAll<{ id: number; name: string; email: string; role: string; is_active: number }>(
    'SELECT id, name, email, role, is_active FROM users ORDER BY id ASC',
  );

  return {
    app: 'PustakaSekolah',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      settings,
      categories,
      racks,
      books,
      members,
      loans,
      loan_items: loanItems,
      library_visits: libraryVisits,
      staff_directory: staffDirectory,
    },
  };
}

export async function exportFullBackupExcelBuffer(): Promise<Buffer> {
  const backup = await exportFullBackupJson();
  const wb = new ExcelJS.Workbook();

  const addSheetFromObjects = (title: string, rows: Array<Record<string, unknown>>) => {
    const ws = wb.addWorksheet(title);
    if (rows.length === 0) {
      ws.addRow(['(Kosong)']);
      return;
    }
    const keys = Object.keys(rows[0]);
    ws.columns = keys.map((k) => ({ header: k, key: k, width: 22 }));
    ws.getRow(1).font = { bold: true };
    for (const r of rows) {
      ws.addRow(r);
    }
  };

  addSheetFromObjects('Kategori', backup.data.categories);
  addSheetFromObjects('Rak', backup.data.racks);
  addSheetFromObjects('Buku', backup.data.books);
  addSheetFromObjects('Anggota', backup.data.members);
  addSheetFromObjects('Peminjaman', backup.data.loans);
  addSheetFromObjects('Item Peminjaman', backup.data.loan_items);
  addSheetFromObjects('Kunjungan', backup.data.library_visits ?? []);
  addSheetFromObjects('Pengaturan', backup.data.settings);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function restoreFullBackupJson(rawPayload: unknown): Promise<Record<string, number>> {
  if (!rawPayload || typeof rawPayload !== 'object') {
    throw new Error('Format file backup tidak valid.');
  }
  const payload = rawPayload as Partial<FullBackupPayload>;
  if (payload.app !== 'PustakaSekolah' || !payload.data) {
    throw new Error('File JSON bukan backup resmi PustakaSekolah.');
  }

  const { settings, categories, racks, books, members, loans, loan_items, library_visits } = payload.data;
  if (
    !Array.isArray(categories) ||
    !Array.isArray(racks) ||
    !Array.isArray(books) ||
    !Array.isArray(members) ||
    !Array.isArray(loans) ||
    !Array.isArray(loan_items)
  ) {
    throw new Error('Struktur tabel di dalam file backup tidak lengkap.');
  }

  await dbTransaction(async (tx) => {
    await tx.run('DELETE FROM library_visits');
    await tx.run('DELETE FROM loan_items');
    await tx.run('DELETE FROM loans');
    await tx.run('DELETE FROM books');
    await tx.run('DELETE FROM members');
    await tx.run('DELETE FROM racks');
    await tx.run('DELETE FROM categories');

    if (Array.isArray(settings) && settings.length > 0) {
      for (const s of settings) {
        if (s.key && s.value !== undefined) {
          await tx.run(
            `
            INSERT INTO settings (key, value, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
          `,
            [String(s.key), String(s.value), String(s.updated_at || nowTimestamp())],
          );
        }
      }
    }

    for (const c of categories) {
      await tx.run('INSERT INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)', [
        Number(c.id),
        String(c.name),
        String(c.description || ''),
        String(c.created_at || nowTimestamp()),
      ]);
    }

    for (const r of racks) {
      await tx.run('INSERT INTO racks (id, code, name, location, created_at) VALUES (?, ?, ?, ?, ?)', [
        Number(r.id),
        String(r.code),
        String(r.name),
        String(r.location || ''),
        String(r.created_at || nowTimestamp()),
      ]);
    }

    for (const b of books) {
      const cover = isValidCoverUrl(String(b.cover_url || '')) ? String(b.cover_url || '') : '';
      await tx.run(
        `
        INSERT INTO books (id, title, author, publisher, isbn, publish_year, cover_url, category_id, rack_id, stock_total, stock_available, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          Number(b.id),
          String(b.title),
          String(b.author),
          String(b.publisher),
          String(b.isbn),
          Number(b.publish_year),
          cover,
          Number(b.category_id),
          Number(b.rack_id),
          Number(b.stock_total),
          Number(b.stock_available),
          String(b.created_at || nowTimestamp()),
        ],
      );
    }

    for (const m of members) {
      const gender = m.gender === 'Perempuan' ? 'Perempuan' : 'Laki-laki';
      await tx.run(
        `
        INSERT INTO members (id, member_code, name, email, phone, address, birth_date, gender, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          Number(m.id),
          String(m.member_code),
          String(m.name),
          String(m.email),
          String(m.phone),
          String(m.address),
          String(m.birth_date),
          gender,
          String(m.created_at || nowTimestamp()),
        ],
      );
    }

    for (const l of loans) {
      const rawStaffId = l.staff_id !== null && l.staff_id !== undefined ? Number(l.staff_id) : null;
      const staffExists = rawStaffId ? await tx.get('SELECT id FROM users WHERE id = ?', [rawStaffId]) : undefined;
      const safeStaffId = staffExists ? rawStaffId : null;
      await tx.run(
        `
        INSERT INTO loans (id, loan_code, member_id, staff_id, loan_date, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
        [
          Number(l.id),
          String(l.loan_code),
          Number(l.member_id),
          safeStaffId,
          String(l.loan_date),
          String(l.notes || ''),
          String(l.created_at || nowTimestamp()),
        ],
      );
    }

    for (const li of loan_items) {
      const status =
        li.status === 'Dikembalikan' ? 'Dikembalikan' : li.status === 'Jatuh Tempo' ? 'Jatuh Tempo' : 'Normal';
      const fineStatus =
        li.fine_status === 'Lunas' ? 'Lunas' : li.fine_status === 'Di Denda' ? 'Di Denda' : 'Tidak Ada';
      await tx.run(
        `
        INSERT INTO loan_items (id, loan_id, book_id, duration_days, due_date, returned_at, status, fine_amount, fine_status, fine_paid_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [
          Number(li.id),
          Number(li.loan_id),
          Number(li.book_id),
          Number(li.duration_days),
          String(li.due_date),
          li.returned_at ? String(li.returned_at) : null,
          status,
          Number(li.fine_amount || 0),
          fineStatus,
          li.fine_paid_at ? String(li.fine_paid_at) : null,
        ],
      );
    }

    if (Array.isArray(library_visits)) {
      for (const v of library_visits) {
        const rawMemberId = v.member_id !== null && v.member_id !== undefined ? Number(v.member_id) : null;
        const memberExists = rawMemberId ? await tx.get('SELECT id FROM members WHERE id = ?', [rawMemberId]) : undefined;
        const safeMemberId = memberExists ? rawMemberId : null;

        const rawStaffId = v.staff_id !== null && v.staff_id !== undefined ? Number(v.staff_id) : null;
        const staffExists = rawStaffId ? await tx.get('SELECT id FROM users WHERE id = ?', [rawStaffId]) : undefined;
        const safeStaffId = staffExists ? rawStaffId : null;

        await tx.run(
          `
          INSERT INTO library_visits (id, visit_code, member_id, visitor_name, visitor_identifier, visitor_type, purpose, notes, visit_date, check_in_at, check_out_at, staff_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
          [
            Number(v.id),
            String(v.visit_code),
            safeMemberId,
            String(v.visitor_name),
            String(v.visitor_identifier || ''),
            v.visitor_type === 'Anggota' ? 'Anggota' : 'Tamu / Non-Anggota',
            String(v.purpose || 'Lainnya'),
            String(v.notes || ''),
            String(v.visit_date || new Date().toISOString().slice(0, 10)),
            String(v.check_in_at || nowTimestamp()),
            v.check_out_at ? String(v.check_out_at) : null,
            safeStaffId,
          ],
        );
      }
    }

    await syncPostgresSequences(tx, [
      'categories',
      'racks',
      'books',
      'members',
      'loans',
      'loan_items',
      'library_visits',
    ]);
  });

  return {
    categories: categories.length,
    racks: racks.length,
    books: books.length,
    members: members.length,
    loans: loans.length,
    loan_items: loan_items.length,
    library_visits: Array.isArray(library_visits) ? library_visits.length : 0,
  };
}

export interface DatabaseDataSummary {
  categories: number;
  racks: number;
  books: number;
  members: number;
  loans: number;
  loan_items: number;
  library_visits: number;
  email_logs: number;
  admin_accounts: number;
}

export async function getDatabaseSummary(): Promise<DatabaseDataSummary> {
  const countTable = async (sql: string): Promise<number> => {
    const row = await dbGet<{ count: number }>(sql);
    return Number(row?.count ?? 0);
  };

  return {
    categories: await countTable('SELECT COUNT(*) AS count FROM categories'),
    racks: await countTable('SELECT COUNT(*) AS count FROM racks'),
    books: await countTable('SELECT COUNT(*) AS count FROM books'),
    members: await countTable('SELECT COUNT(*) AS count FROM members'),
    loans: await countTable('SELECT COUNT(*) AS count FROM loans'),
    loan_items: await countTable('SELECT COUNT(*) AS count FROM loan_items'),
    library_visits: await countTable('SELECT COUNT(*) AS count FROM library_visits'),
    email_logs: await countTable('SELECT COUNT(*) AS count FROM email_logs'),
    admin_accounts: await countTable("SELECT COUNT(*) AS count FROM users WHERE role != 'super_admin'"),
  };
}

export async function resetAllDatabaseData(options: {
  mode: 'empty' | 'demo';
  currentSuperAdminId: number;
  includeAdminAccounts?: boolean;
  resetSettings?: boolean;
}): Promise<{ before: DatabaseDataSummary; after: DatabaseDataSummary }> {
  const before = await getDatabaseSummary();

  await dbTransaction(async (tx) => {
    await tx.run('DELETE FROM email_logs');
    await tx.run('DELETE FROM library_visits');
    await tx.run('DELETE FROM loan_items');
    await tx.run('DELETE FROM loans');
    await tx.run('DELETE FROM books');
    await tx.run('DELETE FROM members');
    await tx.run('DELETE FROM racks');
    await tx.run('DELETE FROM categories');

    if (options.includeAdminAccounts) {
      await tx.run('DELETE FROM sessions WHERE user_id != ?', [options.currentSuperAdminId]);
      await tx.run("DELETE FROM users WHERE id != ? AND role != 'super_admin'", [options.currentSuperAdminId]);
    }

    if (options.resetSettings) {
      const nowIso = nowTimestamp();
      const defaults: Array<[string, string]> = [
        ['fine_per_day', '10000'],
        ['default_loan_days', '7'],
        ['library_name', 'Perpustakaan Digital Sekolah'],
        ['auto_email_enabled', '1'],
        ['email_reminder_interval_hours', '24'],
      ];
      for (const [key, value] of defaults) {
        await tx.run(
          `
          INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
        `,
          [key, value, nowIso],
        );
      }
    }

    await tx.run(
      `
      INSERT INTO settings (key, value, updated_at) VALUES ('initial_seed_completed', '1', ?)
      ON CONFLICT(key) DO UPDATE SET value = '1'
    `,
      [nowTimestamp()],
    );

    const wipedTables = [
      'email_logs',
      'library_visits',
      'loan_items',
      'loans',
      'books',
      'members',
      'racks',
      'categories',
    ];

    if (tx.dialect === 'sqlite') {
      await tx.run(`
        DELETE FROM sqlite_sequence
        WHERE name IN ('email_logs', 'library_visits', 'loan_items', 'loans', 'books', 'members', 'racks', 'categories')
      `);
    } else {
      await syncPostgresSequences(tx, wipedTables);
    }
  });

  if (options.mode === 'demo') {
    await seedDemoLibraryData();
  }

  const after = await getDatabaseSummary();
  return { before, after };
}
