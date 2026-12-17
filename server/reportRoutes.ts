import ExcelJS from 'exceljs';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  calculateDaysLate,
  dbAll,
  dbGet,
  getFinePerDay,
  syncOverdueStatuses,
} from './db.ts';
import { requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';

export const reportsRouter = Router();

const MONTH_LABELS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const SHORT_MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function wrap(handler: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req as AuthenticatedRequest, res, next).catch((err) => {
      console.error('Report route error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Gagal memuat data laporan.' });
      }
    });
  };
}

function parseYear(raw: unknown): number {
  const n = Number(raw);
  const current = new Date().getFullYear();
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : current;
}

function parseMonth(raw: unknown): number {
  const n = Number(raw);
  const current = new Date().getMonth() + 1;
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : current;
}

function parseIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  return trimmed;
}

function getDaysInMonth(year: number, month: number): string[] {
  const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const dates: string[] = [];
  for (let d = 1; d <= totalDays; d += 1) {
    dates.push(`${ym}-${String(d).padStart(2, '0')}`);
  }
  return dates;
}

async function getAvailableYears(): Promise<number[]> {
  const current = new Date().getFullYear();
  const rows = await dbAll<{ yr: number }>(`
    SELECT DISTINCT CAST(substr(loan_date, 1, 4) AS INTEGER) AS yr FROM loans
    UNION
    SELECT DISTINCT CAST(substr(due_date, 1, 4) AS INTEGER) AS yr FROM loan_items
    UNION
    SELECT DISTINCT CAST(substr(visit_date, 1, 4) AS INTEGER) AS yr FROM library_visits
  `);
  const set = new Set<number>([current, current - 1]);
  for (const r of rows) {
    if (Number.isInteger(r.yr) && r.yr >= 2000 && r.yr <= 2100) {
      set.add(r.yr);
    }
  }
  return Array.from(set).sort((a, b) => b - a);
}

async function buildLoansReportData(params: {
  mode: 'daily' | 'monthly';
  year: number;
  month: number;
  date: string | null;
}) {
  await syncOverdueStatuses();
  const availableYears = await getAvailableYears();
  const ym = `${params.year}-${String(params.month).padStart(2, '0')}`;

  const dailyRows = [];
  if (params.mode === 'daily') {
    const monthDates = getDaysInMonth(params.year, params.month);
    const [loanDaily, itemDaily, returnDaily, overdueDaily] = await Promise.all([
      dbAll<{ dt: string; count: number }>(
        `SELECT loan_date AS dt, COUNT(*) AS count
         FROM loans
         WHERE substr(loan_date, 1, 7) = ?
         GROUP BY loan_date`,
        [ym],
      ),
      dbAll<{ dt: string; borrowed: number; active: number }>(
        `SELECT l.loan_date AS dt,
                COUNT(*) AS borrowed,
                COUNT(CASE WHEN li.returned_at IS NULL THEN 1 END) AS active
         FROM loan_items li
         JOIN loans l ON l.id = li.loan_id
         WHERE substr(l.loan_date, 1, 7) = ?
         GROUP BY l.loan_date`,
        [ym],
      ),
      dbAll<{ dt: string; count: number }>(
        `SELECT substr(returned_at, 1, 10) AS dt, COUNT(*) AS count
         FROM loan_items
         WHERE returned_at IS NOT NULL AND substr(returned_at, 1, 7) = ?
         GROUP BY substr(returned_at, 1, 10)`,
        [ym],
      ),
      dbAll<{ dt: string; count: number }>(
        `SELECT l.loan_date AS dt, COUNT(*) AS count
         FROM loan_items li
         JOIN loans l ON l.id = li.loan_id
         WHERE substr(l.loan_date, 1, 7) = ? AND li.status = 'Jatuh Tempo' AND li.returned_at IS NULL
         GROUP BY l.loan_date`,
        [ym],
      ),
    ]);

    const txMap = new Map(loanDaily.map((r) => [r.dt, Number(r.count)]));
    const itemMap = new Map(itemDaily.map((r) => [r.dt, { borrowed: Number(r.borrowed), active: Number(r.active) }]));
    const retMap = new Map(returnDaily.map((r) => [r.dt, Number(r.count)]));
    const ovMap = new Map(overdueDaily.map((r) => [r.dt, Number(r.count)]));

    for (const dt of monthDates) {
      const dayNum = dt.slice(8, 10);
      const it = itemMap.get(dt) ?? { borrowed: 0, active: 0 };
      dailyRows.push({
        date: dt,
        label: `${dayNum} ${SHORT_MONTH_LABELS[params.month - 1]}`,
        transactions: txMap.get(dt) ?? 0,
        borrowedBooks: it.borrowed,
        returnedBooks: retMap.get(dt) ?? 0,
        activeBooks: it.active,
        overdueBooks: ovMap.get(dt) ?? 0,
      });
    }
  }

  const monthlyRows = [];
  for (let m = 1; m <= 12; m += 1) {
    const curYm = `${params.year}-${String(m).padStart(2, '0')}`;
    const [txRow, itemStats, retRow, ovRow] = await Promise.all([
      dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM loans WHERE substr(loan_date, 1, 7) = ?', [curYm]),
      dbGet<{ borrowed: number; active: number; fineTotal: number }>(
        `SELECT COUNT(*) AS borrowed,
                COUNT(CASE WHEN li.returned_at IS NULL THEN 1 END) AS active,
                COALESCE(SUM(li.fine_amount), 0) AS "fineTotal"
         FROM loan_items li
         JOIN loans l ON l.id = li.loan_id
         WHERE substr(l.loan_date, 1, 7) = ?`,
        [curYm],
      ),
      dbGet<{ count: number }>(
        'SELECT COUNT(*) AS count FROM loan_items WHERE returned_at IS NOT NULL AND substr(returned_at, 1, 7) = ?',
        [curYm],
      ),
      dbGet<{ count: number }>(
        `SELECT COUNT(*) AS count
         FROM loan_items li
         JOIN loans l ON l.id = li.loan_id
         WHERE substr(l.loan_date, 1, 7) = ? AND li.status = 'Jatuh Tempo' AND li.returned_at IS NULL`,
        [curYm],
      ),
    ]);

    monthlyRows.push({
      month: m,
      monthLabel: MONTH_LABELS[m - 1],
      shortLabel: SHORT_MONTH_LABELS[m - 1],
      transactions: Number(txRow?.count ?? 0),
      borrowedBooks: Number(itemStats?.borrowed ?? 0),
      returnedBooks: Number(retRow?.count ?? 0),
      activeBooks: Number(itemStats?.active ?? 0),
      overdueBooks: Number(ovRow?.count ?? 0),
      fineTotal: Number(itemStats?.fineTotal ?? 0),
    });
  }

  let whereSql = 'WHERE substr(l.loan_date, 1, 4) = ?';
  const whereParams: unknown[] = [String(params.year)];
  if (params.mode === 'daily') {
    if (params.date) {
      whereSql = 'WHERE l.loan_date = ?';
      whereParams[0] = params.date;
    } else {
      whereSql = 'WHERE substr(l.loan_date, 1, 7) = ?';
      whereParams[0] = ym;
    }
  }

  const detailItems = await dbAll<{
    id: number;
    loan_id: number;
    loan_code: string;
    loan_date: string;
    member_id: number;
    member_code: string;
    member_name: string;
    book_id: number;
    book_title: string;
    book_isbn: string;
    duration_days: number;
    due_date: string;
    returned_at: string | null;
    status: string;
    fine_amount: number;
    fine_status: string;
  }>(
    `SELECT
       li.id, li.loan_id, l.loan_code, l.loan_date,
       m.id AS member_id, m.member_code, m.name AS member_name,
       b.id AS book_id, b.title AS book_title, b.isbn AS book_isbn,
       li.duration_days, li.due_date, li.returned_at, li.status, li.fine_amount, li.fine_status
     FROM loan_items li
     JOIN loans l ON l.id = li.loan_id
     JOIN members m ON m.id = l.member_id
     JOIN books b ON b.id = li.book_id
     ${whereSql}
     ORDER BY l.loan_date DESC, li.id DESC`,
    whereParams,
  );

  const summary = {
    transactions: new Set(detailItems.map((i) => i.loan_id)).size,
    borrowedBooks: detailItems.length,
    returnedBooks: detailItems.filter((i) => Boolean(i.returned_at)).length,
    activeBooks: detailItems.filter((i) => !i.returned_at).length,
    overdueBooks: detailItems.filter((i) => !i.returned_at && i.status === 'Jatuh Tempo').length,
    fineTotal: detailItems.reduce((acc, i) => acc + Number(i.fine_amount ?? 0), 0),
  };

  return {
    mode: params.mode,
    year: params.year,
    month: params.month,
    date: params.date,
    availableYears,
    summary,
    dailyRows,
    monthlyRows,
    detailItems,
  };
}

async function buildVisitsReportData(params: {
  mode: 'daily' | 'monthly';
  year: number;
  month: number;
  date: string | null;
}) {
  const availableYears = await getAvailableYears();
  const ym = `${params.year}-${String(params.month).padStart(2, '0')}`;

  const dailyRows = [];
  if (params.mode === 'daily') {
    const monthDates = getDaysInMonth(params.year, params.month);
    const grouped = await dbAll<{ dt: string; total: number; memberCount: number; guestCount: number }>(
      `SELECT visit_date AS dt,
              COUNT(*) AS total,
              COUNT(CASE WHEN visitor_type = 'Anggota' THEN 1 END) AS "memberCount",
              COUNT(CASE WHEN visitor_type != 'Anggota' THEN 1 END) AS "guestCount"
       FROM library_visits
       WHERE substr(visit_date, 1, 7) = ?
       GROUP BY visit_date`,
      [ym],
    );
    const map = new Map(grouped.map((r) => [r.dt, r]));
    for (const dt of monthDates) {
      const row = map.get(dt);
      const dayNum = dt.slice(8, 10);
      dailyRows.push({
        date: dt,
        label: `${dayNum} ${SHORT_MONTH_LABELS[params.month - 1]}`,
        totalVisits: Number(row?.total ?? 0),
        memberVisits: Number(row?.memberCount ?? 0),
        guestVisits: Number(row?.guestCount ?? 0),
      });
    }
  }

  const monthlyRows = [];
  for (let m = 1; m <= 12; m += 1) {
    const curYm = `${params.year}-${String(m).padStart(2, '0')}`;
    const stats = (await dbGet<{ total: number; memberCount: number; guestCount: number }>(
      `SELECT COUNT(*) AS total,
              COUNT(CASE WHEN visitor_type = 'Anggota' THEN 1 END) AS "memberCount",
              COUNT(CASE WHEN visitor_type != 'Anggota' THEN 1 END) AS "guestCount"
       FROM library_visits
       WHERE substr(visit_date, 1, 7) = ?`,
      [curYm],
    )) ?? { total: 0, memberCount: 0, guestCount: 0 };

    monthlyRows.push({
      month: m,
      monthLabel: MONTH_LABELS[m - 1],
      shortLabel: SHORT_MONTH_LABELS[m - 1],
      totalVisits: Number(stats.total),
      memberVisits: Number(stats.memberCount),
      guestVisits: Number(stats.guestCount),
    });
  }

  let whereSql = 'WHERE substr(v.visit_date, 1, 4) = ?';
  const whereParams: unknown[] = [String(params.year)];
  if (params.mode === 'daily') {
    if (params.date) {
      whereSql = 'WHERE v.visit_date = ?';
      whereParams[0] = params.date;
    } else {
      whereSql = 'WHERE substr(v.visit_date, 1, 7) = ?';
      whereParams[0] = ym;
    }
  }

  const visits = await dbAll<{
    id: number;
    visit_code: string;
    member_id: number | null;
    visitor_name: string;
    visitor_identifier: string;
    visitor_type: string;
    purpose: string;
    notes: string;
    visit_date: string;
    check_in_at: string;
    check_out_at: string | null;
    staff_name: string | null;
  }>(
    `SELECT
       v.id, v.visit_code, v.member_id, v.visitor_name, v.visitor_identifier,
       v.visitor_type, v.purpose, v.notes, v.visit_date, v.check_in_at, v.check_out_at,
       u.name AS staff_name
     FROM library_visits v
     LEFT JOIN users u ON u.id = v.staff_id
     ${whereSql}
     ORDER BY v.visit_date DESC, v.check_in_at DESC, v.id DESC`,
    whereParams,
  );

  const purposeCounts = new Map<string, number>();
  for (const v of visits) {
    purposeCounts.set(v.purpose, (purposeCounts.get(v.purpose) ?? 0) + 1);
  }
  const purposeBreakdown = Array.from(purposeCounts.entries())
    .map(([purpose, count]) => ({ purpose, count }))
    .sort((a, b) => b.count - a.count);

  const summary = {
    totalVisits: visits.length,
    memberVisits: visits.filter((v) => v.visitor_type === 'Anggota').length,
    guestVisits: visits.filter((v) => v.visitor_type !== 'Anggota').length,
  };

  return {
    mode: params.mode,
    year: params.year,
    month: params.month,
    date: params.date,
    availableYears,
    summary,
    dailyRows,
    monthlyRows,
    purposeBreakdown,
    visits,
  };
}

async function buildFinesReportData(params: {
  status: 'all' | 'Di Denda' | 'Lunas';
  year: number | null;
  month: number | null;
}) {
  await syncOverdueStatuses();
  const finePerDay = await getFinePerDay();
  const availableYears = await getAvailableYears();

  const clauses = ['li.fine_amount > 0'];
  const sqlParams: unknown[] = [];

  if (params.status === 'Di Denda' || params.status === 'Lunas') {
    clauses.push('li.fine_status = ?');
    sqlParams.push(params.status);
  }

  if (params.year !== null && params.month !== null) {
    clauses.push('substr(li.due_date, 1, 7) = ?');
    sqlParams.push(`${params.year}-${String(params.month).padStart(2, '0')}`);
  } else if (params.year !== null) {
    clauses.push('substr(li.due_date, 1, 4) = ?');
    sqlParams.push(String(params.year));
  }

  const rows = await dbAll<{
    id: number;
    loan_id: number;
    loan_code: string;
    loan_date: string;
    book_id: number;
    book_title: string;
    book_isbn: string;
    member_id: number;
    member_code: string;
    member_name: string;
    member_phone: string;
    member_email: string;
    due_date: string;
    returned_at: string | null;
    loan_status: string;
    fine_amount: number;
    fine_status: 'Tidak Ada' | 'Di Denda' | 'Lunas';
    fine_paid_at: string | null;
  }>(
    `SELECT
       li.id, li.loan_id, l.loan_code, l.loan_date,
       b.id AS book_id, b.title AS book_title, b.isbn AS book_isbn,
       m.id AS member_id, m.member_code, m.name AS member_name, m.phone AS member_phone, m.email AS member_email,
       li.due_date, li.returned_at, li.status AS loan_status,
       li.fine_amount, li.fine_status, li.fine_paid_at
     FROM loan_items li
     JOIN loans l ON l.id = li.loan_id
     JOIN books b ON b.id = li.book_id
     JOIN members m ON m.id = l.member_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY CASE WHEN li.fine_status = 'Di Denda' THEN 0 ELSE 1 END, li.due_date DESC`,
    sqlParams,
  );

  const todayIso = new Date().toISOString().slice(0, 10);
  const fines = rows.map((r) => ({
    ...r,
    days_late: calculateDaysLate(r.due_date, r.returned_at ? r.returned_at.slice(0, 10) : todayIso),
  }));

  const summary = {
    totalAmount: fines.reduce((acc, f) => acc + Number(f.fine_amount), 0),
    paidAmount: fines.filter((f) => f.fine_status === 'Lunas').reduce((acc, f) => acc + Number(f.fine_amount), 0),
    unpaidAmount: fines.filter((f) => f.fine_status === 'Di Denda').reduce((acc, f) => acc + Number(f.fine_amount), 0),
    totalCount: fines.length,
    paidCount: fines.filter((f) => f.fine_status === 'Lunas').length,
    unpaidCount: fines.filter((f) => f.fine_status === 'Di Denda').length,
  };

  return {
    finePerDay,
    availableYears,
    summary,
    fines,
  };
}

reportsRouter.use(requireAuth);

reportsRouter.get(
  '/loans',
  wrap(async (req, res) => {
    const mode = req.query.mode === 'monthly' ? 'monthly' : 'daily';
    const year = parseYear(req.query.year);
    const month = parseMonth(req.query.month);
    const date = parseIsoDate(req.query.date);

    const report = await buildLoansReportData({ mode, year, month, date });
    res.json(report);
  }),
);

reportsRouter.get(
  '/loans/export-excel',
  wrap(async (req, res) => {
    const mode = req.query.mode === 'monthly' ? 'monthly' : 'daily';
    const year = parseYear(req.query.year);
    const month = parseMonth(req.query.month);
    const date = parseIsoDate(req.query.date);

    const report = await buildLoansReportData({ mode, year, month, date });
    const workbook = new ExcelJS.Workbook();

    if (mode === 'daily') {
      const sheet = workbook.addWorksheet(`Rekap Harian ${SHORT_MONTH_LABELS[month - 1]} ${year}`);
      sheet.columns = [
        { header: 'Tanggal', key: 'date', width: 14 },
        { header: 'Hari', key: 'label', width: 14 },
        { header: 'Transaksi Pinjam', key: 'transactions', width: 18 },
        { header: 'Buku Dipinjam', key: 'borrowedBooks', width: 16 },
        { header: 'Buku Dikembalikan', key: 'returnedBooks', width: 18 },
        { header: 'Masih Dipinjam', key: 'activeBooks', width: 16 },
        { header: 'Jatuh Tempo', key: 'overdueBooks', width: 15 },
      ];
      sheet.getRow(1).font = { bold: true };
      for (const r of report.dailyRows) sheet.addRow(r);
    } else {
      const sheet = workbook.addWorksheet(`Rekap Bulanan ${year}`);
      sheet.columns = [
        { header: 'Bulan', key: 'monthLabel', width: 16 },
        { header: 'Transaksi Pinjam', key: 'transactions', width: 18 },
        { header: 'Buku Dipinjam', key: 'borrowedBooks', width: 16 },
        { header: 'Buku Dikembalikan', key: 'returnedBooks', width: 18 },
        { header: 'Masih Dipinjam', key: 'activeBooks', width: 16 },
        { header: 'Jatuh Tempo', key: 'overdueBooks', width: 15 },
        { header: 'Total Denda (Rp)', key: 'fineTotal', width: 18 },
      ];
      sheet.getRow(1).font = { bold: true };
      for (const r of report.monthlyRows) sheet.addRow(r);
    }

    const detailSheet = workbook.addWorksheet('Detail Peminjaman');
    detailSheet.columns = [
      { header: 'Kode Transaksi', key: 'loan_code', width: 18 },
      { header: 'Tanggal Pinjam', key: 'loan_date', width: 14 },
      { header: 'Kode Anggota', key: 'member_code', width: 16 },
      { header: 'Nama Anggota', key: 'member_name', width: 24 },
      { header: 'Judul Buku', key: 'book_title', width: 32 },
      { header: 'Durasi (Hari)', key: 'duration_days', width: 14 },
      { header: 'Jatuh Tempo', key: 'due_date', width: 14 },
      { header: 'Tgl Kembali', key: 'returned_at', width: 18 },
      { header: 'Status', key: 'status', width: 16 },
      { header: 'Denda (Rp)', key: 'fine_amount', width: 14 },
      { header: 'Status Denda', key: 'fine_status', width: 14 },
    ];
    detailSheet.getRow(1).font = { bold: true };
    for (const item of report.detailItems) {
      detailSheet.addRow({
        ...item,
        returned_at: item.returned_at ? item.returned_at.slice(0, 10) : '-',
      });
    }

    const buf = Buffer.from(await workbook.xlsx.writeBuffer());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="laporan-peminjaman-${mode}-${year}.xlsx"`);
    res.send(buf);
  }),
);

reportsRouter.get(
  '/visits',
  wrap(async (req, res) => {
    const mode = req.query.mode === 'monthly' ? 'monthly' : 'daily';
    const year = parseYear(req.query.year);
    const month = parseMonth(req.query.month);
    const date = parseIsoDate(req.query.date);

    const report = await buildVisitsReportData({ mode, year, month, date });
    res.json(report);
  }),
);

reportsRouter.get(
  '/visits/export-excel',
  wrap(async (req, res) => {
    const mode = req.query.mode === 'monthly' ? 'monthly' : 'daily';
    const year = parseYear(req.query.year);
    const month = parseMonth(req.query.month);
    const date = parseIsoDate(req.query.date);

    const report = await buildVisitsReportData({ mode, year, month, date });
    const workbook = new ExcelJS.Workbook();

    if (mode === 'daily') {
      const sheet = workbook.addWorksheet(`Kunjungan Harian ${SHORT_MONTH_LABELS[month - 1]} ${year}`);
      sheet.columns = [
        { header: 'Tanggal', key: 'date', width: 14 },
        { header: 'Hari', key: 'label', width: 14 },
        { header: 'Total Kunjungan', key: 'totalVisits', width: 18 },
        { header: 'Anggota', key: 'memberVisits', width: 14 },
        { header: 'Tamu / Non-Anggota', key: 'guestVisits', width: 20 },
      ];
      sheet.getRow(1).font = { bold: true };
      for (const r of report.dailyRows) sheet.addRow(r);
    } else {
      const sheet = workbook.addWorksheet(`Kunjungan Bulanan ${year}`);
      sheet.columns = [
        { header: 'Bulan', key: 'monthLabel', width: 16 },
        { header: 'Total Kunjungan', key: 'totalVisits', width: 18 },
        { header: 'Anggota', key: 'memberVisits', width: 14 },
        { header: 'Tamu / Non-Anggota', key: 'guestVisits', width: 20 },
      ];
      sheet.getRow(1).font = { bold: true };
      for (const r of report.monthlyRows) sheet.addRow(r);
    }

    const detailSheet = workbook.addWorksheet('Detail Kunjungan');
    detailSheet.columns = [
      { header: 'Kode Kunjungan', key: 'visit_code', width: 18 },
      { header: 'Tanggal', key: 'visit_date', width: 14 },
      { header: 'Waktu Masuk', key: 'check_in_at', width: 20 },
      { header: 'Waktu Keluar', key: 'check_out_at', width: 20 },
      { header: 'Nama Pengunjung', key: 'visitor_name', width: 26 },
      { header: 'Tipe', key: 'visitor_type', width: 20 },
      { header: 'Identitas / Barcode', key: 'visitor_identifier', width: 20 },
      { header: 'Tujuan', key: 'purpose', width: 26 },
      { header: 'Catatan', key: 'notes', width: 28 },
    ];
    detailSheet.getRow(1).font = { bold: true };
    for (const v of report.visits) {
      detailSheet.addRow({
        ...v,
        check_out_at: v.check_out_at || '-',
        notes: v.notes || '-',
      });
    }

    const buf = Buffer.from(await workbook.xlsx.writeBuffer());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="laporan-kunjungan-${mode}-${year}.xlsx"`);
    res.send(buf);
  }),
);

reportsRouter.get(
  '/fines',
  wrap(async (req, res) => {
    const status =
      req.query.status === 'Di Denda' || req.query.status === 'Lunas' ? req.query.status : 'all';
    const year = req.query.year && req.query.year !== 'all' ? parseYear(req.query.year) : null;
    const month =
      year !== null && req.query.month && req.query.month !== 'all' ? parseMonth(req.query.month) : null;

    const report = await buildFinesReportData({ status, year, month });
    res.json(report);
  }),
);

reportsRouter.get(
  '/fines/export-excel',
  wrap(async (req, res) => {
    const status =
      req.query.status === 'Di Denda' || req.query.status === 'Lunas' ? req.query.status : 'all';
    const year = req.query.year && req.query.year !== 'all' ? parseYear(req.query.year) : null;
    const month =
      year !== null && req.query.month && req.query.month !== 'all' ? parseMonth(req.query.month) : null;

    const report = await buildFinesReportData({ status, year, month });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Laporan Denda');
    sheet.columns = [
      { header: 'Kode Transaksi', key: 'loan_code', width: 18 },
      { header: 'Tanggal Pinjam', key: 'loan_date', width: 14 },
      { header: 'Kode Anggota', key: 'member_code', width: 16 },
      { header: 'Nama Anggota', key: 'member_name', width: 24 },
      { header: 'Email Anggota', key: 'member_email', width: 26 },
      { header: 'Judul Buku', key: 'book_title', width: 32 },
      { header: 'Jatuh Tempo', key: 'due_date', width: 14 },
      { header: 'Tgl Kembali', key: 'returned_at', width: 14 },
      { header: 'Hari Terlambat', key: 'days_late', width: 15 },
      { header: 'Nominal Denda (Rp)', key: 'fine_amount', width: 18 },
      { header: 'Status Denda', key: 'fine_status', width: 14 },
      { header: 'Tgl Bayar', key: 'fine_paid_at', width: 18 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const f of report.fines) {
      sheet.addRow({
        ...f,
        returned_at: f.returned_at ? f.returned_at.slice(0, 10) : 'Belum Kembali',
        fine_paid_at: f.fine_paid_at ? f.fine_paid_at.slice(0, 10) : '-',
      });
    }

    const buf = Buffer.from(await workbook.xlsx.writeBuffer());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="laporan-denda-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(buf);
  }),
);
