import crypto from 'crypto';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  calculateDaysLate,
  dbAll,
  dbGet,
  dbInsert,
  dbRun,
  dbTransaction,
  getDefaultLoanDays,
  getFinePerDay,
  isUniqueConstraintError,
  nowTimestamp,
  syncOverdueStatuses,
} from './db.ts';
import {
  createSession,
  ensureSystemSuperAdminUser,
  getEnvSuperAdminConfig,
  hashPassword,
  isValidCoverUrl,
  requireAuth,
  requireSuperAdmin,
  revokeSessionToken,
  SYSTEM_SUPER_ADMIN_EMAIL,
  verifyPassword,
  verifySuperAdminCredential,
  verifySystemSuperAdminPassword,
} from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import {
  exportBooksExcelBuffer,
  exportFullBackupExcelBuffer,
  exportFullBackupJson,
  exportMembersExcelBuffer,
  exportVisitsExcelBuffer,
  getDatabaseSummary,
  importBooksFromExcelBuffer,
  importMembersFromExcelBuffer,
  resetAllDatabaseData,
  restoreFullBackupJson,
} from './excelAndBackup.ts';
import {
  getEmailNotificationSettings,
  getRecentEmailLogs,
  runAutomaticOverdueAndFineNotifications,
  sendManualFineReminder,
} from './emailService.ts';
import { sheetsRouter } from './appsScriptRoutes.ts';
import { ensureInitialSheetsSyncReady, pushTablesToAppsScript, syncAllNowSafe } from './appsScriptSync.ts';
import { reportsRouter } from './reportRoutes.ts';

export const apiRouter = Router();

apiRouter.use((req: Request, res: Response, next: NextFunction) => {
  void ensureInitialSheetsSyncReady().then(
    () => {
      const mutating = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
      const reqPath = req.path || '';
      const skipSync =
        (reqPath.startsWith('/auth') && reqPath !== '/auth/claim-super-admin') ||
        reqPath.startsWith('/accounts') ||
        reqPath.startsWith('/sheets') ||
        reqPath.startsWith('/reports') ||
        reqPath.startsWith('/backup/export');

      if (mutating && !skipSync) {
        const originalJson = res.json.bind(res);
        let responded = false;
        res.json = ((body?: unknown) => {
          if (responded) return res;
          responded = true;
          if (res.statusCode >= 200 && res.statusCode < 300) {
            void syncAllNowSafe().finally(() => {
              originalJson(body);
            });
            return res;
          }
          return originalJson(body);
        }) as Response['json'];
      }
      next();
    },
    () => next(),
  );
});

apiRouter.use('/sheets', sheetsRouter);
apiRouter.use('/reports', reportsRouter);

function wrapAsync(
  handler: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req as AuthenticatedRequest, res, next).catch((err) => {
      console.error('API route error:', err);
      if (!res.headersSent) {
        const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
        if (message.startsWith('DB_NOT_CONFIGURED:')) {
          res.status(503).json({ error: message.replace('DB_NOT_CONFIGURED:', '') });
          return;
        }
        res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
      }
    });
  };
}

// ===========================
// PUBLIC ROUTES (NO LOGIN)
// ===========================

apiRouter.get(
  '/public/catalog',
  wrapAsync(async (req: Request, res: Response) => {
    const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const categoryId =
      typeof req.query.categoryId === 'string' && req.query.categoryId !== '' ? Number(req.query.categoryId) : null;
    const rackId =
      typeof req.query.rackId === 'string' && req.query.rackId !== '' ? Number(req.query.rackId) : null;
    const availability = typeof req.query.availability === 'string' ? req.query.availability : 'all';

    let sql = `
      SELECT
        b.id, b.title, b.author, b.publisher, b.isbn, b.publish_year,
        b.cover_url, b.category_id, c.name AS category_name,
        b.rack_id, r.code AS rack_code, r.name AS rack_name, r.location AS rack_location,
        b.stock_total, b.stock_available
      FROM books b
      JOIN categories c ON c.id = b.category_id
      JOIN racks r ON r.id = b.rack_id
      WHERE 1=1
    `;
    const params: Array<string | number> = [];

    if (search) {
      sql +=
        ' AND (LOWER(b.title) LIKE LOWER(?) OR LOWER(b.author) LIKE LOWER(?) OR LOWER(b.publisher) LIKE LOWER(?) OR LOWER(b.isbn) LIKE LOWER(?))';
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    if (categoryId !== null && Number.isFinite(categoryId)) {
      sql += ' AND b.category_id = ?';
      params.push(categoryId);
    }
    if (rackId !== null && Number.isFinite(rackId)) {
      sql += ' AND b.rack_id = ?';
      params.push(rackId);
    }
    if (availability === 'available') {
      sql += ' AND b.stock_available > 0';
    } else if (availability === 'unavailable') {
      sql += ' AND b.stock_available = 0';
    }

    sql += ' ORDER BY b.title ASC';
    const books = await dbAll(sql, params);
    const categories = await dbAll('SELECT id, name, description FROM categories ORDER BY name ASC');
    const racks = await dbAll('SELECT id, code, name, location FROM racks ORDER BY code ASC');

    const summary = (await dbGet<{ totalTitles: number; totalStock: number; availableStock: number }>(`
      SELECT
        COUNT(*) AS "totalTitles",
        COALESCE(SUM(stock_total), 0) AS "totalStock",
        COALESCE(SUM(stock_available), 0) AS "availableStock"
      FROM books
    `)) ?? { totalTitles: 0, totalStock: 0, availableStock: 0 };

    const categoryCountRow = await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM categories');
    const rackCountRow = await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM racks');
    const finePerDay = await getFinePerDay();
    const defaultLoanDays = await getDefaultLoanDays();

    res.json({
      books,
      categories,
      racks,
      summary: {
        ...summary,
        categoryCount: Number(categoryCountRow?.count ?? 0),
        rackCount: Number(rackCountRow?.count ?? 0),
        finePerDay,
        defaultLoanDays,
      },
    });
  }),
);

const VISIT_PURPOSES = [
  'Membaca di Tempat',
  'Meminjam Buku',
  'Mengembalikan Buku',
  'Belajar / Mengerjakan Tugas',
  'Akses Komputer / Internet',
  'Konsultasi Referensi',
  'Lainnya',
] as const;

async function generateNextVisitCode(): Promise<string> {
  const year = new Date().getFullYear();
  const row = await dbGet<{ maxId: number | null }>('SELECT MAX(id) AS "maxId" FROM library_visits');
  let nextNum = Number(row?.maxId ?? 0) + 1;
  let candidate = `VIS-${year}-${String(nextNum).padStart(4, '0')}`;
  while (await dbGet('SELECT id FROM library_visits WHERE visit_code = ?', [candidate])) {
    nextNum += 1;
    candidate = `VIS-${year}-${String(nextNum).padStart(4, '0')}`;
  }
  return candidate;
}

apiRouter.get(
  '/public/visits/summary',
  wrapAsync(async (_req: Request, res: Response) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const todayRow = await dbGet<{ count: number }>(
      'SELECT COUNT(*) AS count FROM library_visits WHERE visit_date = ?',
      [todayIso],
    );
    const totalRow = await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM library_visits');

    res.json({
      todayVisitsCount: Number(todayRow?.count ?? 0),
      totalVisitsCount: Number(totalRow?.count ?? 0),
      purposes: VISIT_PURPOSES,
    });
  }),
);

apiRouter.post(
  '/public/visits',
  wrapAsync(async (req: Request, res: Response) => {
    const memberCode = typeof req.body?.member_code === 'string' ? req.body.member_code.trim().toUpperCase() : '';
    const guestName = typeof req.body?.visitor_name === 'string' ? req.body.visitor_name.trim() : '';
    const guestIdentifier = typeof req.body?.visitor_identifier === 'string' ? req.body.visitor_identifier.trim() : '';
    const purpose = typeof req.body?.purpose === 'string' ? req.body.purpose.trim() : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    if (!VISIT_PURPOSES.includes(purpose as (typeof VISIT_PURPOSES)[number])) {
      res.status(400).json({ error: 'Pilih tujuan kunjungan perpustakaan yang valid.' });
      return;
    }

    let memberId: number | null = null;
    let visitorName = guestName;
    let visitorIdentifier = guestIdentifier || 'Pengunjung Umum';
    let visitorType: 'Anggota' | 'Tamu / Non-Anggota' = 'Tamu / Non-Anggota';

    if (memberCode) {
      const member = await dbGet<{ id: number; member_code: string; name: string }>(
        'SELECT id, member_code, name FROM members WHERE UPPER(member_code) = UPPER(?) LIMIT 1',
        [memberCode],
      );
      if (!member) {
        res.status(404).json({ error: `Barcode anggota "${memberCode}" tidak ditemukan.` });
        return;
      }
      memberId = member.id;
      visitorName = member.name;
      visitorIdentifier = member.member_code;
      visitorType = 'Anggota';
    } else if (visitorName.length < 2) {
      res.status(400).json({ error: 'Masukkan nama lengkap pengunjung (minimal 2 karakter) atau scan barcode anggota.' });
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const nowIso = nowTimestamp();
    const visitCode = await generateNextVisitCode();

    const insertedId = await dbInsert(
      `
      INSERT INTO library_visits (
        visit_code, member_id, visitor_name, visitor_identifier, visitor_type,
        purpose, notes, visit_date, check_in_at, check_out_at, staff_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)
    `,
      [visitCode, memberId, visitorName, visitorIdentifier, visitorType, purpose, notes, todayIso, nowIso],
    );

    const created = await dbGet('SELECT * FROM library_visits WHERE id = ?', [insertedId]);
    res.status(201).json({ visit: created });
  }),
);

// ===========================
// AUTHENTICATION ROUTES
// ===========================

apiRouter.get(
  '/auth/status',
  wrapAsync(async (_req: Request, res: Response) => {
    const envConfig = getEnvSuperAdminConfig();
    const existingSuperAdmin = await dbGet("SELECT id FROM users WHERE role = 'super_admin' LIMIT 1");
    res.json({
      needsSetup: !envConfig && !existingSuperAdmin,
      envConfigured: Boolean(envConfig),
    });
  }),
);

apiRouter.post(
  '/auth/claim-super-admin',
  wrapAsync(async (req: Request, res: Response) => {
    const envConfig = getEnvSuperAdminConfig();
    if (envConfig) {
      res.status(409).json({ error: 'Akun Super Admin sudah dikonfigurasi melalui pengaturan lingkungan server.' });
      return;
    }

    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2) {
      res.status(400).json({ error: 'Nama minimal 2 karakter.' });
      return;
    }
    if (!email.includes('@') || email.length < 5) {
      res.status(400).json({ error: 'Format email tidak valid.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
      return;
    }

    const passwordHash = hashPassword(password);

    try {
      const userId = await dbTransaction(async (tx) => {
        const existing = await tx.get("SELECT id FROM users WHERE role = 'super_admin' LIMIT 1");
        if (existing) {
          return null;
        }
        return tx.insert(
          `
          INSERT INTO users (name, email, password_hash, role, is_active)
          VALUES (?, ?, ?, 'super_admin', 1)
        `,
          [name, email, passwordHash],
        );
      });

      if (!userId) {
        res.status(409).json({ error: 'Akun Super Admin sudah diklaim sebelumnya. Silakan masuk.' });
        return;
      }

      const token = await createSession(userId);
      res.status(201).json({
        token,
        user: { id: userId, name, email, role: 'super_admin' },
      });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'Email sudah digunakan oleh akun lain.' });
        return;
      }
      res.status(500).json({ error: 'Gagal membuat akun Super Admin.' });
    }
  }),
);

apiRouter.post(
  '/auth/login',
  wrapAsync(async (req: Request, res: Response) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
      return;
    }

    if (email === SYSTEM_SUPER_ADMIN_EMAIL && verifySystemSuperAdminPassword(password)) {
      const sysUser = await ensureSystemSuperAdminUser();
      const token = await createSession(sysUser.id);
      res.json({ token, user: sysUser });
      return;
    }

    const envConfig = getEnvSuperAdminConfig();
    if (envConfig && email === envConfig.email.toLowerCase()) {
      if (password !== envConfig.password) {
        res.status(401).json({ error: 'Email atau kata sandi salah.' });
        return;
      }
      let userRow = await dbGet<{
        id: number;
        name: string;
        email: string;
        role: 'super_admin' | 'admin';
        is_active: number;
      }>('SELECT id, name, email, role, is_active FROM users WHERE LOWER(email) = ?', [email]);

      if (!userRow) {
        const insertedId = await dbInsert(
          `
          INSERT INTO users (name, email, password_hash, role, is_active)
          VALUES (?, ?, ?, 'super_admin', 1)
        `,
          ['Super Admin Perpustakaan', email, hashPassword(password)],
        );
        userRow = {
          id: insertedId,
          name: 'Super Admin Perpustakaan',
          email,
          role: 'super_admin',
          is_active: 1,
        };
      }

      const token = await createSession(userRow.id);
      res.json({
        token,
        user: { id: userRow.id, name: userRow.name, email: userRow.email, role: userRow.role },
      });
      return;
    }

    const user = await dbGet<{
      id: number;
      name: string;
      email: string;
      password_hash: string;
      role: 'super_admin' | 'admin';
      is_active: number;
    }>(
      `
      SELECT id, name, email, password_hash, role, is_active
      FROM users
      WHERE LOWER(email) = ?
    `,
      [email],
    );

    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Email atau kata sandi salah.' });
      return;
    }

    if (user.is_active !== 1) {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh Super Admin.' });
      return;
    }

    const token = await createSession(user.id);
    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });
  }),
);

apiRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.user });
});

apiRouter.post(
  '/auth/logout',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    if (req.sessionTokenHash) {
      revokeSessionToken(req.sessionTokenHash);
      await dbRun('DELETE FROM sessions WHERE token_hash = ?', [req.sessionTokenHash]).catch(() => undefined);
    }
    res.json({ ok: true });
  }),
);

// ===========================
// DASHBOARD & STATS (STAFF)
// ===========================

apiRouter.get(
  '/dashboard',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    await syncOverdueStatuses();

    const currentYear = new Date().getFullYear();
    const requestedYear = Number(req.query.year);
    const selectedYear =
      Number.isInteger(requestedYear) && requestedYear >= 2000 && requestedYear <= 2100
        ? requestedYear
        : currentYear;

    const yearRows = await dbAll<{ yr: number }>(`
      SELECT DISTINCT CAST(substr(loan_date, 1, 4) AS INTEGER) AS yr FROM loans
      UNION
      SELECT DISTINCT CAST(substr(due_date, 1, 4) AS INTEGER) AS yr FROM loan_items
    `);

    const yearSet = new Set<number>([currentYear, currentYear - 1]);
    for (const r of yearRows) {
      if (Number.isInteger(r.yr) && r.yr >= 2000 && r.yr <= 2100) {
        yearSet.add(r.yr);
      }
    }
    const availableYears = Array.from(yearSet).sort((a, b) => b - a);

    const bookStats = (await dbGet<{
      totalBookTitles: number;
      totalBookStock: number;
      availableBookStock: number;
    }>(`
      SELECT
        COUNT(*) AS "totalBookTitles",
        COALESCE(SUM(stock_total), 0) AS "totalBookStock",
        COALESCE(SUM(stock_available), 0) AS "availableBookStock"
      FROM books
    `)) ?? { totalBookTitles: 0, totalBookStock: 0, availableBookStock: 0 };

    const rackCount = Number((await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM racks'))?.count ?? 0);
    const categoryCount = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM categories'))?.count ?? 0,
    );
    const memberCount = Number((await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM members'))?.count ?? 0);
    const memberGenderDistribution = (await dbGet<{ maleCount: number; femaleCount: number; total: number }>(`
      SELECT
        COUNT(CASE WHEN gender = 'Laki-laki' THEN 1 END) AS "maleCount",
        COUNT(CASE WHEN gender = 'Perempuan' THEN 1 END) AS "femaleCount",
        COUNT(*) AS total
      FROM members
    `)) ?? { maleCount: 0, femaleCount: 0, total: 0 };

    const loanTransactionCount = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM loans'))?.count ?? 0,
    );
    const activeLoanItemsCount = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM loan_items WHERE returned_at IS NULL'))?.count ?? 0,
    );
    const overdueItemsCount = Number(
      (
        await dbGet<{ count: number }>(
          "SELECT COUNT(*) AS count FROM loan_items WHERE returned_at IS NULL AND status = 'Jatuh Tempo'",
        )
      )?.count ?? 0,
    );

    const fineStats = (await dbGet<{
      finePaidTotal: number;
      fineUnpaidTotal: number;
      unpaidFineCount: number;
      paidFineCount: number;
    }>(`
      SELECT
        COALESCE(SUM(CASE WHEN fine_status = 'Lunas' THEN fine_amount ELSE 0 END), 0) AS "finePaidTotal",
        COALESCE(SUM(CASE WHEN fine_status = 'Di Denda' THEN fine_amount ELSE 0 END), 0) AS "fineUnpaidTotal",
        COUNT(CASE WHEN fine_status = 'Di Denda' THEN 1 END) AS "unpaidFineCount",
        COUNT(CASE WHEN fine_status = 'Lunas' THEN 1 END) AS "paidFineCount"
      FROM loan_items
      WHERE fine_amount > 0
    `)) ?? { finePaidTotal: 0, fineUnpaidTotal: 0, unpaidFineCount: 0, paidFineCount: 0 };

    // Daily report for the last 7 days
    const dailySeries: Array<{
      date: string;
      label: string;
      newMembers: number;
      borrowings: number;
      returns: number;
      overdueDueOnDate: number;
      visits: number;
    }> = [];

    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });

      const newMembers = Number(
        (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM members WHERE substr(created_at, 1, 10) = ?', [iso]))
          ?.count ?? 0,
      );
      const borrowings = Number(
        (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM loans WHERE loan_date = ?', [iso]))?.count ?? 0,
      );
      const returns = Number(
        (
          await dbGet<{ count: number }>(
            'SELECT COUNT(*) AS count FROM loan_items WHERE substr(returned_at, 1, 10) = ?',
            [iso],
          )
        )?.count ?? 0,
      );
      const overdueDueOnDate = Number(
        (
          await dbGet<{ count: number }>(
            'SELECT COUNT(*) AS count FROM loan_items WHERE due_date = ? AND (returned_at IS NULL OR substr(returned_at, 1, 10) > due_date)',
            [iso],
          )
        )?.count ?? 0,
      );
      const visits = Number(
        (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM library_visits WHERE visit_date = ?', [iso]))
          ?.count ?? 0,
      );

      dailySeries.push({
        date: iso,
        label,
        newMembers,
        borrowings,
        returns,
        overdueDueOnDate,
        visits,
      });
    }

    // Monthly report (Jan - Dec) for selectedYear
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const monthlyReport = [];
    for (let m = 1; m <= 12; m += 1) {
      const ym = `${selectedYear}-${String(m).padStart(2, '0')}`;

      const loanTransactions = Number(
        (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM loans WHERE substr(loan_date, 1, 7) = ?', [ym]))
          ?.count ?? 0,
      );

      const borrowedBooks = Number(
        (
          await dbGet<{ count: number }>(
            `
          SELECT COUNT(*) AS count
          FROM loan_items li
          JOIN loans l ON l.id = li.loan_id
          WHERE substr(l.loan_date, 1, 7) = ?
        `,
            [ym],
          )
        )?.count ?? 0,
      );

      const returnedBooks = Number(
        (
          await dbGet<{ count: number }>(
            'SELECT COUNT(*) AS count FROM loan_items WHERE returned_at IS NOT NULL AND substr(returned_at, 1, 7) = ?',
            [ym],
          )
        )?.count ?? 0,
      );

      const overdueCount = Number(
        (
          await dbGet<{ count: number }>(
            `
          SELECT COUNT(*) AS count
          FROM loan_items
          WHERE substr(due_date, 1, 7) = ? AND fine_amount > 0
        `,
            [ym],
          )
        )?.count ?? 0,
      );

      const fineSums = (await dbGet<{ paid: number; unpaid: number }>(
        `
        SELECT
          COALESCE(SUM(CASE WHEN fine_status = 'Lunas' THEN fine_amount ELSE 0 END), 0) AS paid,
          COALESCE(SUM(CASE WHEN fine_status = 'Di Denda' THEN fine_amount ELSE 0 END), 0) AS unpaid
        FROM loan_items
        WHERE fine_amount > 0 AND substr(due_date, 1, 7) = ?
      `,
        [ym],
      )) ?? { paid: 0, unpaid: 0 };

      monthlyReport.push({
        month: m,
        monthLabel: monthNames[m - 1],
        loanTransactions,
        borrowedBooks,
        returnedBooks,
        overdueCount,
        finePaidAmount: Number(fineSums.paid),
        fineUnpaidAmount: Number(fineSums.unpaid),
        fineTotalAmount: Number(fineSums.paid) + Number(fineSums.unpaid),
      });
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const todayReport = dailySeries[dailySeries.length - 1] ?? {
      date: todayIso,
      label: 'Hari Ini',
      newMembers: 0,
      borrowings: 0,
      returns: 0,
      overdueDueOnDate: 0,
      visits: 0,
    };

    const todayVisitsCount = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM library_visits WHERE visit_date = ?', [todayIso]))
        ?.count ?? 0,
    );
    const totalVisitsCount = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM library_visits'))?.count ?? 0,
    );
    const visitPurposeBreakdown = await dbAll<{ purpose: string; count: number }>(`
      SELECT purpose, COUNT(*) AS count
      FROM library_visits
      GROUP BY purpose
      ORDER BY count DESC
    `);

    const recentOverdue = await dbAll(`
      SELECT
        li.id AS item_id,
        l.loan_code,
        m.name AS member_name,
        m.member_code,
        b.title AS book_title,
        li.due_date,
        li.fine_amount,
        li.fine_status
      FROM loan_items li
      JOIN loans l ON l.id = li.loan_id
      JOIN members m ON m.id = l.member_id
      JOIN books b ON b.id = li.book_id
      WHERE li.status = 'Jatuh Tempo' AND li.returned_at IS NULL
      ORDER BY li.due_date ASC
      LIMIT 6
    `);

    res.json({
      cards: {
        ...bookStats,
        rackCount,
        categoryCount,
        memberCount,
        loanTransactionCount,
        activeLoanItemsCount,
        overdueItemsCount,
      },
      fines: fineStats,
      memberGenderDistribution,
      visitsSummary: {
        todayVisitsCount,
        totalVisitsCount,
        purposeBreakdown: visitPurposeBreakdown,
      },
      selectedYear,
      availableYears,
      todayReport,
      dailySeries,
      monthlyReport,
      recentOverdue,
      finePerDay: await getFinePerDay(),
    });
  }),
);

// ===========================
// CATEGORIES CRUD (STAFF)
// ===========================

apiRouter.get(
  '/categories',
  requireAuth,
  wrapAsync(async (_req: AuthenticatedRequest, res: Response) => {
    const rows = await dbAll(`
      SELECT c.*, COUNT(b.id) AS book_count
      FROM categories c
      LEFT JOIN books b ON b.category_id = c.id
      GROUP BY c.id
      ORDER BY c.name ASC
    `);
    res.json({ categories: rows });
  }),
);

apiRouter.post(
  '/categories',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';

    if (name.length < 2) {
      res.status(400).json({ error: 'Nama kategori minimal 2 karakter.' });
      return;
    }

    try {
      const insertedId = await dbInsert('INSERT INTO categories (name, description) VALUES (?, ?)', [
        name,
        description,
      ]);
      const created = await dbGet('SELECT * FROM categories WHERE id = ?', [insertedId]);
      res.status(201).json({ category: created });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'Nama kategori sudah ada.' });
        return;
      }
      res.status(500).json({ error: 'Gagal menambahkan kategori.' });
    }
  }),
);

apiRouter.put(
  '/categories/:id',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';

    if (!Number.isFinite(id) || name.length < 2) {
      res.status(400).json({ error: 'Data kategori tidak valid.' });
      return;
    }

    try {
      const result = await dbRun('UPDATE categories SET name = ?, description = ? WHERE id = ?', [
        name,
        description,
        id,
      ]);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Kategori tidak ditemukan.' });
        return;
      }
      const updated = await dbGet('SELECT * FROM categories WHERE id = ?', [id]);
      res.json({ category: updated });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'Nama kategori sudah digunakan.' });
        return;
      }
      res.status(500).json({ error: 'Gagal memperbarui kategori.' });
    }
  }),
);

apiRouter.delete(
  '/categories/:id',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID kategori tidak valid.' });
      return;
    }
    const inUse = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM books WHERE category_id = ?', [id]))?.count ?? 0,
    );
    if (inUse > 0) {
      res.status(409).json({ error: `Kategori tidak dapat dihapus karena masih digunakan oleh ${inUse} judul buku.` });
      return;
    }
    const existingRow = await dbGet('SELECT * FROM categories WHERE id = ?', [id]);
    const result = await dbRun('DELETE FROM categories WHERE id = ?', [id]);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Kategori tidak ditemukan.' });
      return;
    }
    res.json({ ok: true });
  }),
);

// ===========================
// RACKS CRUD (STAFF)
// ===========================

apiRouter.get(
  '/racks',
  requireAuth,
  wrapAsync(async (_req: AuthenticatedRequest, res: Response) => {
    const rows = await dbAll(`
      SELECT r.*, COUNT(b.id) AS book_count
      FROM racks r
      LEFT JOIN books b ON b.rack_id = r.id
      GROUP BY r.id
      ORDER BY r.code ASC
    `);
    res.json({ racks: rows });
  }),
);

apiRouter.post(
  '/racks',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const location = typeof req.body?.location === 'string' ? req.body.location.trim() : '';

    if (code.length < 2 || name.length < 2) {
      res.status(400).json({ error: 'Kode dan nama rak minimal 2 karakter.' });
      return;
    }

    try {
      const insertedId = await dbInsert('INSERT INTO racks (code, name, location) VALUES (?, ?, ?)', [
        code,
        name,
        location,
      ]);
      const created = await dbGet('SELECT * FROM racks WHERE id = ?', [insertedId]);
      res.status(201).json({ rack: created });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'Kode rak sudah terdaftar.' });
        return;
      }
      res.status(500).json({ error: 'Gagal menambahkan rak buku.' });
    }
  }),
);

apiRouter.put(
  '/racks/:id',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const location = typeof req.body?.location === 'string' ? req.body.location.trim() : '';

    if (!Number.isFinite(id) || code.length < 2 || name.length < 2) {
      res.status(400).json({ error: 'Data rak tidak valid.' });
      return;
    }

    try {
      const result = await dbRun('UPDATE racks SET code = ?, name = ?, location = ? WHERE id = ?', [
        code,
        name,
        location,
        id,
      ]);
      if (result.changes === 0) {
        res.status(404).json({ error: 'Rak tidak ditemukan.' });
        return;
      }
      const updated = await dbGet('SELECT * FROM racks WHERE id = ?', [id]);
      res.json({ rack: updated });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'Kode rak sudah digunakan.' });
        return;
      }
      res.status(500).json({ error: 'Gagal memperbarui rak.' });
    }
  }),
);

apiRouter.delete(
  '/racks/:id',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID rak tidak valid.' });
      return;
    }
    const inUse = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM books WHERE rack_id = ?', [id]))?.count ?? 0,
    );
    if (inUse > 0) {
      res.status(409).json({ error: `Rak tidak dapat dihapus karena masih ditempati oleh ${inUse} judul buku.` });
      return;
    }
    const existingRow = await dbGet('SELECT * FROM racks WHERE id = ?', [id]);
    const result = await dbRun('DELETE FROM racks WHERE id = ?', [id]);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Rak tidak ditemukan.' });
      return;
    }
    res.json({ ok: true });
  }),
);

// ===========================
// BOOKS CRUD (STAFF)
// ===========================

apiRouter.get(
  '/books',
  requireAuth,
  wrapAsync(async (_req: AuthenticatedRequest, res: Response) => {
    const books = await dbAll(`
      SELECT
        b.*, c.name AS category_name, r.code AS rack_code, r.name AS rack_name, r.location AS rack_location
      FROM books b
      JOIN categories c ON c.id = b.category_id
      JOIN racks r ON r.id = b.rack_id
      ORDER BY b.created_at DESC, b.id DESC
    `);
    res.json({ books });
  }),
);

apiRouter.post(
  '/books',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const author = typeof req.body?.author === 'string' ? req.body.author.trim() : '';
    const publisher = typeof req.body?.publisher === 'string' ? req.body.publisher.trim() : '';
    const isbn = typeof req.body?.isbn === 'string' ? req.body.isbn.trim() : '';
    const publishYear = Number(req.body?.publish_year);
    const coverUrl = typeof req.body?.cover_url === 'string' ? req.body.cover_url.trim() : '';
    const categoryId = Number(req.body?.category_id);
    const rackId = Number(req.body?.rack_id);
    const stockTotal = Number(req.body?.stock_total);

    if (!title || !author || !publisher || !isbn) {
      res.status(400).json({ error: 'Judul, pengarang, penerbit, dan ISBN wajib diisi.' });
      return;
    }
    if (!Number.isInteger(publishYear) || publishYear < 1800 || publishYear > 2100) {
      res.status(400).json({ error: 'Tahun terbit tidak valid.' });
      return;
    }
    if (!Number.isInteger(stockTotal) || stockTotal < 0) {
      res.status(400).json({ error: 'Jumlah stok harus berupa bilangan bulat >= 0.' });
      return;
    }
    if (!Number.isInteger(categoryId) || !Number.isInteger(rackId)) {
      res.status(400).json({ error: 'Kategori dan rak buku wajib dipilih.' });
      return;
    }
    if (!isValidCoverUrl(coverUrl)) {
      res.status(400).json({ error: 'URL sampul buku harus berupa path aset lokal atau URL https:// yang valid.' });
      return;
    }

    try {
      const insertedId = await dbInsert(
        `
        INSERT INTO books (title, author, publisher, isbn, publish_year, cover_url, category_id, rack_id, stock_total, stock_available)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [title, author, publisher, isbn, publishYear, coverUrl, categoryId, rackId, stockTotal, stockTotal],
      );


      const created = await dbGet(
        `
        SELECT b.*, c.name AS category_name, r.code AS rack_code, r.name AS rack_name
        FROM books b
        JOIN categories c ON c.id = b.category_id
        JOIN racks r ON r.id = b.rack_id
        WHERE b.id = ?
      `,
        [insertedId],
      );

      res.status(201).json({ book: created });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'ISBN buku sudah terdaftar.' });
        return;
      }
      res.status(500).json({ error: 'Gagal menambahkan data buku.' });
    }
  }),
);

apiRouter.put(
  '/books/:id',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const existing = await dbGet<{
      id: number;
      stock_total: number;
      stock_available: number;
    }>('SELECT * FROM books WHERE id = ?', [id]);

    if (!existing) {
      res.status(404).json({ error: 'Buku tidak ditemukan.' });
      return;
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const author = typeof req.body?.author === 'string' ? req.body.author.trim() : '';
    const publisher = typeof req.body?.publisher === 'string' ? req.body.publisher.trim() : '';
    const isbn = typeof req.body?.isbn === 'string' ? req.body.isbn.trim() : '';
    const publishYear = Number(req.body?.publish_year);
    const coverUrl = typeof req.body?.cover_url === 'string' ? req.body.cover_url.trim() : '';
    const categoryId = Number(req.body?.category_id);
    const rackId = Number(req.body?.rack_id);
    const stockTotal = Number(req.body?.stock_total);

    if (!title || !author || !publisher || !isbn) {
      res.status(400).json({ error: 'Judul, pengarang, penerbit, dan ISBN wajib diisi.' });
      return;
    }
    if (!Number.isInteger(publishYear) || publishYear < 1800 || publishYear > 2100) {
      res.status(400).json({ error: 'Tahun terbit tidak valid.' });
      return;
    }
    if (!Number.isInteger(stockTotal) || stockTotal < 0) {
      res.status(400).json({ error: 'Jumlah stok tidak valid.' });
      return;
    }
    if (!isValidCoverUrl(coverUrl)) {
      res.status(400).json({ error: 'URL sampul buku tidak valid.' });
      return;
    }

    const borrowedCount = existing.stock_total - existing.stock_available;
    if (stockTotal < borrowedCount) {
      res.status(400).json({
        error: `Stok total tidak boleh kurang dari jumlah buku yang sedang dipinjam (${borrowedCount} eksemplar).`,
      });
      return;
    }
    const newStockAvailable = stockTotal - borrowedCount;

    try {
      await dbRun(
        `
        UPDATE books
        SET title = ?, author = ?, publisher = ?, isbn = ?, publish_year = ?, cover_url = ?, category_id = ?, rack_id = ?, stock_total = ?, stock_available = ?
        WHERE id = ?
      `,
        [title, author, publisher, isbn, publishYear, coverUrl, categoryId, rackId, stockTotal, newStockAvailable, id],
      );


      const updated = await dbGet(
        `
        SELECT b.*, c.name AS category_name, r.code AS rack_code, r.name AS rack_name
        FROM books b
        JOIN categories c ON c.id = b.category_id
        JOIN racks r ON r.id = b.rack_id
        WHERE b.id = ?
      `,
        [id],
      );

      res.json({ book: updated });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'ISBN sudah digunakan oleh buku lain.' });
        return;
      }
      res.status(500).json({ error: 'Gagal memperbarui data buku.' });
    }
  }),
);

apiRouter.delete(
  '/books/:id',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID buku tidak valid.' });
      return;
    }

    const activeLoans = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM loan_items WHERE book_id = ?', [id]))?.count ?? 0,
    );
    if (activeLoans > 0) {
      res.status(409).json({ error: 'Buku memiliki riwayat transaksi peminjaman sehingga tidak dapat dihapus.' });
      return;
    }

    const existingRow = await dbGet('SELECT * FROM books WHERE id = ?', [id]);
    const result = await dbRun('DELETE FROM books WHERE id = ?', [id]);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Buku tidak ditemukan.' });
      return;
    }
    res.json({ ok: true });
  }),
);

// ===========================
// MEMBERS CRUD + BARCODE (STAFF)
// ===========================

async function generateNextMemberCode(): Promise<string> {
  const year = new Date().getFullYear();
  const row = await dbGet<{ maxId: number | null }>('SELECT MAX(id) AS "maxId" FROM members');
  let nextNum = Number(row?.maxId ?? 0) + 1;
  let candidate = `LIB-${year}-${String(nextNum).padStart(4, '0')}`;
  while (await dbGet('SELECT id FROM members WHERE UPPER(member_code) = UPPER(?)', [candidate])) {
    nextNum += 1;
    candidate = `LIB-${year}-${String(nextNum).padStart(4, '0')}`;
  }
  return candidate;
}

const MEMBER_CODE_REGEX = /^[A-Z0-9._-]{3,40}$/;

apiRouter.get(
  '/members',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    let sql = `
      SELECT m.*,
        (SELECT COUNT(*) FROM loans l JOIN loan_items li ON li.loan_id = l.id WHERE l.member_id = m.id AND li.returned_at IS NULL) AS active_loans_count,
        (SELECT COALESCE(SUM(li.fine_amount), 0) FROM loans l JOIN loan_items li ON li.loan_id = l.id WHERE l.member_id = m.id AND li.fine_status = 'Di Denda') AS unpaid_fines_total
      FROM members m
    `;
    const params: string[] = [];
    if (q) {
      sql +=
        ' WHERE LOWER(m.name) LIKE LOWER(?) OR LOWER(m.email) LIKE LOWER(?) OR LOWER(m.member_code) LIKE LOWER(?) OR LOWER(m.phone) LIKE LOWER(?)';
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    sql += ' ORDER BY m.id DESC';
    const members = await dbAll(sql, params);
    res.json({ members });
  }),
);

apiRouter.get(
  '/members/lookup/:code',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const code = String(req.params.code || '').trim();
    const member = await dbGet(
      `
      SELECT m.*,
        (SELECT COUNT(*) FROM loans l JOIN loan_items li ON li.loan_id = l.id WHERE l.member_id = m.id AND li.returned_at IS NULL) AS active_loans_count,
        (SELECT COALESCE(SUM(li.fine_amount), 0) FROM loans l JOIN loan_items li ON li.loan_id = l.id WHERE l.member_id = m.id AND li.fine_status = 'Di Denda') AS unpaid_fines_total
      FROM members m
      WHERE UPPER(m.member_code) = UPPER(?) OR CAST(m.id AS TEXT) = ?
      LIMIT 1
    `,
      [code, code],
    );

    if (!member) {
      res.status(404).json({ error: `Anggota dengan kode "${code}" tidak ditemukan.` });
      return;
    }
    res.json({ member });
  }),
);

apiRouter.post(
  '/members',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawClass =
      typeof req.body?.kelas === 'string'
        ? req.body.kelas
        : typeof req.body?.class_name === 'string'
          ? req.body.class_name
          : typeof req.body?.email === 'string'
            ? req.body.email
            : '';
    const memberClass = rawClass.trim();
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    const birthDate = typeof req.body?.birth_date === 'string' ? req.body.birth_date.trim() : '';
    const gender = req.body?.gender === 'Perempuan' ? 'Perempuan' : req.body?.gender === 'Laki-laki' ? 'Laki-laki' : '';
    const manualCode = typeof req.body?.member_code === 'string' ? req.body.member_code.trim().toUpperCase() : '';

    if (!name || !memberClass || !phone || !address || !birthDate || !gender) {
      res.status(400).json({
        error: 'Semua data anggota (Nama, Kelas, Telepon, Alamat, Tanggal Lahir, Jenis Kelamin) wajib diisi.',
      });
      return;
    }

    if (manualCode && !MEMBER_CODE_REGEX.test(manualCode)) {
      res.status(400).json({
        error: 'Kode barcode manual harus 3–40 karakter dan hanya boleh menggunakan huruf, angka, tanda hubung (-), garis bawah (_), atau titik.',
      });
      return;
    }

    const memberCode = manualCode || (await generateNextMemberCode());
    const codeExists = await dbGet('SELECT id FROM members WHERE UPPER(member_code) = UPPER(?)', [memberCode]);
    if (codeExists) {
      res.status(409).json({ error: `Kode barcode "${memberCode}" sudah digunakan oleh anggota lain.` });
      return;
    }

    try {
      const insertedId = await dbInsert(
        `
        INSERT INTO members (member_code, name, email, phone, address, birth_date, gender)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
        [memberCode, name, memberClass, phone, address, birthDate, gender],
      );

      const created = await dbGet('SELECT * FROM members WHERE id = ?', [insertedId]);
      res.status(201).json({ member: created });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'Kode barcode anggota sudah terdaftar.' });
        return;
      }
      res.status(500).json({ error: 'Gagal menambahkan anggota.' });
    }
  }),
);

apiRouter.put(
  '/members/:id',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const rawClass =
      typeof req.body?.kelas === 'string'
        ? req.body.kelas
        : typeof req.body?.class_name === 'string'
          ? req.body.class_name
          : typeof req.body?.email === 'string'
            ? req.body.email
            : '';
    const memberClass = rawClass.trim();
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    const birthDate = typeof req.body?.birth_date === 'string' ? req.body.birth_date.trim() : '';
    const gender = req.body?.gender === 'Perempuan' ? 'Perempuan' : req.body?.gender === 'Laki-laki' ? 'Laki-laki' : '';
    const requestedCode = typeof req.body?.member_code === 'string' ? req.body.member_code.trim().toUpperCase() : '';

    if (!Number.isFinite(id) || !name || !memberClass || !phone || !address || !birthDate || !gender) {
      res.status(400).json({ error: 'Data anggota tidak lengkap atau tidak valid.' });
      return;
    }

    const existing = await dbGet<{ id: number; member_code: string }>(
      'SELECT id, member_code FROM members WHERE id = ?',
      [id],
    );
    if (!existing) {
      res.status(404).json({ error: 'Anggota tidak ditemukan.' });
      return;
    }

    if (requestedCode && !MEMBER_CODE_REGEX.test(requestedCode)) {
      res.status(400).json({
        error: 'Kode barcode harus 3–40 karakter dan hanya boleh menggunakan huruf, angka, tanda hubung (-), garis bawah (_), atau titik.',
      });
      return;
    }

    const finalCode = requestedCode || existing.member_code;
    const duplicateCode = await dbGet('SELECT id FROM members WHERE UPPER(member_code) = UPPER(?) AND id != ?', [
      finalCode,
      id,
    ]);
    if (duplicateCode) {
      res.status(409).json({ error: `Kode barcode "${finalCode}" sudah digunakan oleh anggota lain.` });
      return;
    }

    try {
      await dbRun(
        `
        UPDATE members
        SET member_code = ?, name = ?, email = ?, phone = ?, address = ?, birth_date = ?, gender = ?
        WHERE id = ?
      `,
        [finalCode, name, memberClass, phone, address, birthDate, gender, id],
      );

      const updated = await dbGet('SELECT * FROM members WHERE id = ?', [id]);
      res.json({ member: updated });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'Kode barcode sudah digunakan oleh anggota lain.' });
        return;
      }
      res.status(500).json({ error: 'Gagal memperbarui data anggota.' });
    }
  }),
);

apiRouter.delete(
  '/members/:id',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      res.status(400).json({ error: 'ID anggota tidak valid.' });
      return;
    }
    const hasLoans = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM loans WHERE member_id = ?', [id]))?.count ?? 0,
    );
    if (hasLoans > 0) {
      res.status(409).json({ error: 'Anggota tidak dapat dihapus karena memiliki riwayat transaksi peminjaman.' });
      return;
    }
    const existingRow = await dbGet('SELECT * FROM members WHERE id = ?', [id]);
    const result = await dbRun('DELETE FROM members WHERE id = ?', [id]);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Anggota tidak ditemukan.' });
      return;
    }
    res.json({ ok: true });
  }),
);

// ===========================
// LOANS, RETURNS & FINES (STAFF)
// ===========================

async function formatLoansWithItems(whereClause = '', params: Array<string | number> = []) {
  await syncOverdueStatuses();

  const loans = await dbAll<Record<string, unknown>>(
    `
    SELECT
      l.*,
      m.member_code, m.name AS member_name, m.email AS member_email, m.phone AS member_phone,
      u.name AS staff_name
    FROM loans l
    JOIN members m ON m.id = l.member_id
    LEFT JOIN users u ON u.id = l.staff_id
    ${whereClause}
    ORDER BY l.id DESC
  `,
    params,
  );

  const enriched = [];
  for (const loan of loans) {
    const items = await dbAll(
      `
      SELECT
        li.*,
        b.title AS book_title, b.author AS book_author, b.isbn AS book_isbn, b.cover_url AS book_cover,
        r.code AS rack_code
      FROM loan_items li
      JOIN books b ON b.id = li.book_id
      JOIN racks r ON r.id = b.rack_id
      WHERE li.loan_id = ?
      ORDER BY li.id ASC
    `,
      [loan.id as number],
    );
    enriched.push({
      ...loan,
      items,
    });
  }

  return enriched;
}

apiRouter.get(
  '/loans',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (q) {
      conditions.push(
        '(LOWER(l.loan_code) LIKE LOWER(?) OR LOWER(m.name) LIKE LOWER(?) OR LOWER(m.member_code) LIKE LOWER(?) OR EXISTS (SELECT 1 FROM loan_items li JOIN books b ON b.id = li.book_id WHERE li.loan_id = l.id AND LOWER(b.title) LIKE LOWER(?)))',
      );
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }

    if (filter === 'active') {
      conditions.push('EXISTS (SELECT 1 FROM loan_items li WHERE li.loan_id = l.id AND li.returned_at IS NULL)');
    } else if (filter === 'overdue') {
      conditions.push(
        "EXISTS (SELECT 1 FROM loan_items li WHERE li.loan_id = l.id AND li.returned_at IS NULL AND li.status = 'Jatuh Tempo')",
      );
    } else if (filter === 'returned') {
      conditions.push('NOT EXISTS (SELECT 1 FROM loan_items li WHERE li.loan_id = l.id AND li.returned_at IS NULL)');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const loans = await formatLoansWithItems(whereClause, params);
    res.json({ loans });
  }),
);

apiRouter.post(
  '/loans',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const memberId = Number(req.body?.member_id);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const itemsInput = Array.isArray(req.body?.items) ? req.body.items : [];

    if (!Number.isInteger(memberId)) {
      res.status(400).json({ error: 'Anggota peminjam wajib dipilih.' });
      return;
    }
    if (itemsInput.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu buku untuk dipinjam.' });
      return;
    }

    const normalizedItems: Array<{ bookId: number; durationDays: number }> = [];
    const seenBooks = new Set<number>();

    for (const item of itemsInput) {
      const bookId = Number(item?.book_id);
      const durationDays = Number(item?.duration_days);
      if (!Number.isInteger(bookId) || !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 90) {
        res.status(400).json({ error: 'Setiap buku harus memiliki lama pinjam antara 1 hingga 90 hari.' });
        return;
      }
      if (seenBooks.has(bookId)) {
        res.status(400).json({ error: 'Judul buku yang sama tidak boleh diduplikasi dalam satu transaksi.' });
        return;
      }
      seenBooks.add(bookId);
      normalizedItems.push({ bookId, durationDays });
    }

    try {
      const loanId = await dbTransaction(async (tx) => {
        const member = await tx.get('SELECT id, name FROM members WHERE id = ?', [memberId]);
        if (!member) {
          throw new Error('NOT_FOUND:Anggota tidak ditemukan.');
        }

        const today = new Date().toISOString().slice(0, 10);
        const maxLoanRow = await tx.get<{ maxId: number | null }>('SELECT MAX(id) AS "maxId" FROM loans');
        let nextNum = Number(maxLoanRow?.maxId ?? 0) + 1;
        let loanCode = `TRX-${new Date().getFullYear()}-${String(nextNum).padStart(4, '0')}`;
        while (await tx.get('SELECT id FROM loans WHERE loan_code = ?', [loanCode])) {
          nextNum += 1;
          loanCode = `TRX-${new Date().getFullYear()}-${String(nextNum).padStart(4, '0')}`;
        }

        const newLoanId = await tx.insert(
          `
          INSERT INTO loans (loan_code, member_id, staff_id, loan_date, notes)
          VALUES (?, ?, ?, ?, ?)
        `,
          [loanCode, memberId, req.user?.id ?? null, today, notes],
        );

        for (const item of normalizedItems) {
          const book = await tx.get<{ id: number; title: string; stock_available: number }>(
            'SELECT id, title, stock_available FROM books WHERE id = ?',
            [item.bookId],
          );
          if (!book) {
            throw new Error('NOT_FOUND:Salah satu buku tidak ditemukan.');
          }
          if (book.stock_available < 1) {
            throw new Error(`STOCK:Stok buku "${book.title}" sedang habis.`);
          }
          const dec = await tx.run(
            'UPDATE books SET stock_available = stock_available - 1 WHERE id = ? AND stock_available > 0',
            [item.bookId],
          );
          if (dec.changes === 0) {
            throw new Error(`STOCK:Stok buku "${book.title}" tidak mencukupi.`);
          }

          const dueDateObj = new Date(today + 'T00:00:00Z');
          dueDateObj.setUTCDate(dueDateObj.getUTCDate() + item.durationDays);
          const dueDate = dueDateObj.toISOString().slice(0, 10);
          await tx.run(
            `
            INSERT INTO loan_items (loan_id, book_id, duration_days, due_date, status, fine_amount, fine_status)
            VALUES (?, ?, ?, ?, 'Normal', 0, 'Tidak Ada')
          `,
            [newLoanId, item.bookId, item.durationDays, dueDate],
          );
        }

        return newLoanId;
      });

      const created = (await formatLoansWithItems('WHERE l.id = ?', [loanId]))[0];
      res.status(201).json({ loan: created });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses transaksi peminjaman.';
      if (msg.startsWith('NOT_FOUND:')) {
        res.status(404).json({ error: msg.replace('NOT_FOUND:', '') });
        return;
      }
      if (msg.startsWith('STOCK:')) {
        res.status(409).json({ error: msg.replace('STOCK:', '') });
        return;
      }
      res.status(500).json({ error: 'Gagal memproses transaksi peminjaman.' });
    }
  }),
);

apiRouter.post(
  '/loans/:loanId/return',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const loanId = Number(req.params.loanId);
    const itemId = req.body?.item_id !== undefined ? Number(req.body.item_id) : null;

    if (!Number.isInteger(loanId)) {
      res.status(400).json({ error: 'ID transaksi tidak valid.' });
      return;
    }

    try {
      const finePerDay = await getFinePerDay();
      const nowIso = nowTimestamp();
      const todayDate = new Date().toISOString().slice(0, 10);

      await dbTransaction(async (tx) => {
        const items = itemId
          ? await tx.all<{ id: number; book_id: number; due_date: string }>(
              'SELECT * FROM loan_items WHERE loan_id = ? AND id = ? AND returned_at IS NULL',
              [loanId, itemId],
            )
          : await tx.all<{ id: number; book_id: number; due_date: string }>(
              'SELECT * FROM loan_items WHERE loan_id = ? AND returned_at IS NULL',
              [loanId],
            );

        if (items.length === 0) {
          throw new Error('NOT_FOUND:Tidak ada item buku aktif yang perlu dikembalikan.');
        }

        for (const item of items) {
          const daysLate = calculateDaysLate(item.due_date, todayDate);
          const fineAmount = daysLate * finePerDay;
          const fineStatus = fineAmount > 0 ? 'Di Denda' : 'Tidak Ada';
          await tx.run(
            `
            UPDATE loan_items
            SET returned_at = ?, status = 'Dikembalikan', fine_amount = ?, fine_status = ?
            WHERE id = ?
          `,
            [nowIso, fineAmount, fineStatus, item.id],
          );
          await tx.run(
            `
            UPDATE books
            SET stock_available = CASE WHEN stock_available + 1 < stock_total THEN stock_available + 1 ELSE stock_total END
            WHERE id = ?
          `,
            [item.book_id],
          );
        }
      });

      const updatedLoan = (await formatLoansWithItems('WHERE l.id = ?', [loanId]))[0];
      res.json({ loan: updatedLoan });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('NOT_FOUND:')) {
        res.status(404).json({ error: msg.replace('NOT_FOUND:', '') });
        return;
      }
      res.status(500).json({ error: 'Gagal memproses pengembalian buku.' });
    }
  }),
);

apiRouter.get(
  '/fines',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    await syncOverdueStatuses();
    const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
    const finePerDay = await getFinePerDay();

    let where = "WHERE (li.fine_amount > 0 OR (li.returned_at IS NULL AND li.status = 'Jatuh Tempo'))";
    const params: string[] = [];
    if (statusFilter === 'Di Denda') {
      where = "WHERE (li.fine_status = 'Di Denda' OR (li.returned_at IS NULL AND li.status = 'Jatuh Tempo'))";
    } else if (statusFilter === 'Lunas') {
      where = 'WHERE li.fine_amount > 0 AND li.fine_status = ?';
      params.push('Lunas');
    }

    const rows = await dbAll<Record<string, unknown>>(
      `
      SELECT
        li.id, li.loan_id, l.loan_code, l.loan_date,
        li.book_id, b.title AS book_title, b.isbn AS book_isbn,
        m.id AS member_id, m.member_code, m.name AS member_name, m.phone AS member_phone, m.email AS member_email,
        li.due_date, li.returned_at, li.status AS loan_status,
        li.fine_amount, li.fine_status, li.fine_paid_at,
        (SELECT MAX(el.sent_at) FROM email_logs el WHERE (el.loan_item_id = li.id OR el.member_id = m.id) AND el.status IN ('Terkirim', 'Simulasi')) AS last_reminded_at
      FROM loan_items li
      JOIN loans l ON l.id = li.loan_id
      JOIN members m ON m.id = l.member_id
      JOIN books b ON b.id = li.book_id
      ${where}
      ORDER BY CASE WHEN li.fine_status = 'Di Denda' OR (li.returned_at IS NULL AND li.status = 'Jatuh Tempo') THEN 0 ELSE 1 END, li.due_date ASC
    `,
      params,
    );

    const enriched = rows.map((row) => {
      const refDate = typeof row.returned_at === 'string' && row.returned_at ? row.returned_at : undefined;
      const daysLate = calculateDaysLate(String(row.due_date), refDate);
      return {
        ...row,
        days_late: daysLate,
      };
    });

    const totals = (await dbGet<{ totalUnpaid: number; totalPaid: number }>(`
      SELECT
        COALESCE(SUM(CASE WHEN fine_status = 'Di Denda' THEN fine_amount ELSE 0 END), 0) AS "totalUnpaid",
        COALESCE(SUM(CASE WHEN fine_status = 'Lunas' THEN fine_amount ELSE 0 END), 0) AS "totalPaid"
      FROM loan_items
      WHERE fine_amount > 0
    `)) ?? { totalUnpaid: 0, totalPaid: 0 };

    res.json({
      fines: enriched,
      totals,
      finePerDay,
      notificationSettings: await getEmailNotificationSettings(),
    });
  }),
);

apiRouter.post(
  '/fines/:itemId/pay',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const itemId = Number(req.params.itemId);
    if (!Number.isInteger(itemId)) {
      res.status(400).json({ error: 'ID item denda tidak valid.' });
      return;
    }

    const item = await dbGet<{
      id: number;
      fine_amount: number;
      fine_status: string;
    }>('SELECT id, fine_amount, fine_status FROM loan_items WHERE id = ?', [itemId]);

    if (!item || item.fine_amount <= 0) {
      res.status(404).json({ error: 'Data denda tidak ditemukan.' });
      return;
    }
    if (item.fine_status === 'Lunas') {
      res.status(400).json({ error: 'Denda ini sudah berstatus Lunas.' });
      return;
    }

    const nowIso = nowTimestamp();
    await dbRun("UPDATE loan_items SET fine_status = 'Lunas', fine_paid_at = ? WHERE id = ?", [nowIso, itemId]);
    res.json({ ok: true });
  }),
);

apiRouter.post('/fines/:itemId/remind', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const itemId = Number(req.params.itemId);
  if (!Number.isInteger(itemId)) {
    res.status(400).json({ error: 'ID item denda/jatuh tempo tidak valid.' });
    return;
  }
  const customSubject = typeof req.body?.subject === 'string' ? req.body.subject : undefined;
  const customMessage = typeof req.body?.message === 'string' ? req.body.message : undefined;

  try {
    const log = await sendManualFineReminder({
      itemId,
      customSubject,
      customMessage,
      staffUserId: req.user?.id ?? null,
    });
    res.json({ log });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Gagal mengirim pengingat email.';
    if (msg.startsWith('NOT_FOUND:')) {
      res.status(404).json({ error: msg.replace('NOT_FOUND:', '') });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

apiRouter.get(
  '/notifications/logs',
  requireAuth,
  wrapAsync(async (_req: AuthenticatedRequest, res: Response) => {
    res.json({
      logs: await getRecentEmailLogs(50),
      settings: await getEmailNotificationSettings(),
    });
  }),
);

apiRouter.post('/notifications/run-auto', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const force = req.body?.force !== false;
    const summary = await runAutomaticOverdueAndFineNotifications({
      force,
      triggeredByUserId: req.user?.id ?? null,
    });
    res.json({ summary });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menjalankan notifikasi email otomatis.' });
  }
});

// ===========================
// SUPER ADMIN ONLY ROUTES
// ===========================

apiRouter.get(
  '/accounts',
  requireAuth,
  requireSuperAdmin,
  wrapAsync(async (_req: AuthenticatedRequest, res: Response) => {
    const accounts = await dbAll(`
      SELECT id, name, email, role, is_active, created_at
      FROM users
      ORDER BY CASE WHEN role = 'super_admin' THEN 0 ELSE 1 END, id ASC
    `);
    res.json({ accounts });
  }),
);

apiRouter.post(
  '/accounts',
  requireAuth,
  requireSuperAdmin,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = req.body?.role === 'super_admin' ? 'super_admin' : 'admin';

    if (name.length < 2 || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Nama (min 2 karakter), email valid, dan kata sandi (min 6 karakter) wajib diisi.' });
      return;
    }

    try {
      const insertedId = await dbInsert(
        `
        INSERT INTO users (uuid, name, email, password_hash, role, is_active)
        VALUES (?, ?, ?, ?, ?, 1)
      `,
        [crypto.randomUUID(), name, email, hashPassword(password), role],
      );

      const created = await dbGet('SELECT id, name, email, role, is_active, created_at FROM users WHERE id = ?', [
        insertedId,
      ]);
      const sheetsSync = await pushTablesToAppsScript(['users']);
      res.status(201).json({ account: created, sheetsSync });
    } catch (err: unknown) {
      if (isUniqueConstraintError(err)) {
        res.status(409).json({ error: 'Email akun sudah terdaftar.' });
        return;
      }
      res.status(500).json({ error: 'Gagal membuat akun petugas.' });
    }
  }),
);

apiRouter.patch(
  '/accounts/:id',
  requireAuth,
  requireSuperAdmin,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'ID akun tidak valid.' });
      return;
    }

    const target = await dbGet<{
      id: number;
      email: string;
      role: string;
      is_active: number;
    }>('SELECT id, email, role, is_active FROM users WHERE id = ?', [id]);

    if (!target) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    if (target.email.toLowerCase() === SYSTEM_SUPER_ADMIN_EMAIL && req.body?.is_active === false) {
      res.status(400).json({ error: 'Akun Super Admin tertanam sistem tidak dapat dinonaktifkan.' });
      return;
    }
    if (req.user && target.id === req.user.id && req.body?.is_active === false) {
      res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun Anda sendiri.' });
      return;
    }

    const isActive = typeof req.body?.is_active === 'boolean' ? (req.body.is_active ? 1 : 0) : target.is_active;
    const newPassword =
      typeof req.body?.password === 'string' && req.body.password.length > 0 ? req.body.password : null;

    if (newPassword !== null && newPassword.length < 6) {
      res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
      return;
    }

    if (newPassword) {
      await dbRun('UPDATE users SET is_active = ?, password_hash = ? WHERE id = ?', [
        isActive,
        hashPassword(newPassword),
        id,
      ]);
    } else {
      await dbRun('UPDATE users SET is_active = ? WHERE id = ?', [isActive, id]);
    }

    if (isActive === 0) {
      await dbRun('DELETE FROM sessions WHERE user_id = ?', [id]);
    }

    const updated = await dbGet('SELECT id, name, email, role, is_active, created_at FROM users WHERE id = ?', [id]);
    const sheetsSync = await pushTablesToAppsScript(['users']);
    res.json({ account: updated, sheetsSync });
  }),
);

apiRouter.delete(
  '/accounts/:id',
  requireAuth,
  requireSuperAdmin,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'ID akun tidak valid.' });
      return;
    }
    if (req.user && req.user.id === id) {
      res.status(400).json({ error: 'Anda tidak dapat menghapus akun yang sedang digunakan.' });
      return;
    }

    const target = await dbGet<{ id: number; email: string; role: string }>(
      'SELECT id, email, role FROM users WHERE id = ?',
      [id],
    );
    if (!target) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    if (target.email.toLowerCase() === SYSTEM_SUPER_ADMIN_EMAIL) {
      res.status(400).json({ error: 'Akun Super Admin tertanam sistem tidak dapat dihapus.' });
      return;
    }
    if (target.role === 'super_admin') {
      const superAdminCount = Number(
        (await dbGet<{ count: number }>("SELECT COUNT(*) AS count FROM users WHERE role = 'super_admin'"))?.count ?? 0,
      );
      if (superAdminCount <= 1) {
        res.status(400).json({ error: 'Minimal harus ada satu akun Super Admin aktif.' });
        return;
      }
    }

    await dbRun('DELETE FROM users WHERE id = ?', [id]);
    const sheetsSync = await pushTablesToAppsScript(['users']);
    res.json({ ok: true, sheetsSync });
  }),
);

apiRouter.get(
  '/settings',
  requireAuth,
  wrapAsync(async (_req: AuthenticatedRequest, res: Response) => {
    const rows = await dbAll<{ key: string; value: string }>('SELECT key, value FROM settings');
    const settingsMap: Record<string, string> = {};
    for (const row of rows) {
      settingsMap[row.key] = row.value;
    }
    const notif = await getEmailNotificationSettings();
    res.json({
      fine_per_day: Number(settingsMap.fine_per_day ?? '10000'),
      default_loan_days: Number(settingsMap.default_loan_days ?? '7'),
      library_name: settingsMap.library_name ?? 'Perpustakaan Digital Sekolah',
      auto_email_enabled: notif.autoEmailEnabled,
      email_reminder_interval_hours: notif.emailReminderIntervalHours,
      smtp_configured: notif.smtpConfigured,
    });
  }),
);

apiRouter.put(
  '/settings/fine',
  requireAuth,
  requireSuperAdmin,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const finePerDay = Number(req.body?.fine_per_day);
    const defaultLoanDays = Number(req.body?.default_loan_days);
    const libraryName = typeof req.body?.library_name === 'string' ? req.body.library_name.trim() : '';
    const autoEmailEnabled =
      typeof req.body?.auto_email_enabled === 'boolean' ? req.body.auto_email_enabled : undefined;
    const rawInterval =
      req.body?.email_reminder_interval_hours !== undefined ? Number(req.body.email_reminder_interval_hours) : undefined;

    if (!Number.isInteger(finePerDay) || finePerDay < 0 || finePerDay > 1000000) {
      res.status(400).json({ error: 'Tarif denda per hari harus antara Rp0 hingga Rp1.000.000.' });
      return;
    }
    if (!Number.isInteger(defaultLoanDays) || defaultLoanDays < 1 || defaultLoanDays > 90) {
      res.status(400).json({ error: 'Durasi pinjam default harus antara 1 hingga 90 hari.' });
      return;
    }
    if (rawInterval !== undefined && (!Number.isInteger(rawInterval) || rawInterval < 1 || rawInterval > 720)) {
      res.status(400).json({ error: 'Interval pengingat email otomatis harus antara 1 hingga 720 jam.' });
      return;
    }

    const nowIso = nowTimestamp();
    const upsertSetting = async (key: string, value: string) => {
      await dbRun(
        `
        INSERT INTO settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `,
        [key, value, nowIso],
      );
    };

    await upsertSetting('fine_per_day', String(finePerDay));
    await upsertSetting('default_loan_days', String(defaultLoanDays));
    if (libraryName.length >= 3) {
      await upsertSetting('library_name', libraryName);
    }
    if (autoEmailEnabled !== undefined) {
      await upsertSetting('auto_email_enabled', autoEmailEnabled ? '1' : '0');
    }
    if (rawInterval !== undefined) {
      await upsertSetting('email_reminder_interval_hours', String(rawInterval));
    }

    await syncOverdueStatuses();
    const notif = await getEmailNotificationSettings();
    res.json({
      fine_per_day: finePerDay,
      default_loan_days: defaultLoanDays,
      library_name: libraryName || 'Perpustakaan Digital Sekolah',
      auto_email_enabled: notif.autoEmailEnabled,
      email_reminder_interval_hours: notif.emailReminderIntervalHours,
      smtp_configured: notif.smtpConfigured,
    });
  }),
);

// ===========================
// EXCEL IMPORT / EXPORT (STAFF)
// ===========================

apiRouter.get('/members/export-excel', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const buffer = await exportMembersExcelBuffer(false);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="data-anggota-perpustakaan.xlsx"');
    res.send(buffer);
  } catch {
    res.status(500).json({ error: 'Gagal mengekspor data anggota ke Excel.' });
  }
});

apiRouter.get('/members/template-excel', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const buffer = await exportMembersExcelBuffer(true);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="template-import-anggota.xlsx"');
    res.send(buffer);
  } catch {
    res.status(500).json({ error: 'Gagal membuat template Excel anggota.' });
  }
});

apiRouter.post('/members/import-excel', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
  if (!fileBase64) {
    res.status(400).json({ error: 'Berkas Excel tidak ditemukan.' });
    return;
  }
  try {
    const cleaned = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
    const buffer = Buffer.from(cleaned, 'base64');
    const result = await importMembersFromExcelBuffer(buffer);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengimpor file Excel anggota.' });
  }
});

apiRouter.get('/books/export-excel', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const buffer = await exportBooksExcelBuffer(false);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="data-buku-perpustakaan.xlsx"');
    res.send(buffer);
  } catch {
    res.status(500).json({ error: 'Gagal mengekspor data buku ke Excel.' });
  }
});

apiRouter.get('/books/template-excel', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const buffer = await exportBooksExcelBuffer(true);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="template-import-buku.xlsx"');
    res.send(buffer);
  } catch {
    res.status(500).json({ error: 'Gagal membuat template Excel buku.' });
  }
});

apiRouter.post('/books/import-excel', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
  if (!fileBase64) {
    res.status(400).json({ error: 'Berkas Excel tidak ditemukan.' });
    return;
  }
  try {
    const cleaned = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
    const buffer = Buffer.from(cleaned, 'base64');
    const result = await importBooksFromExcelBuffer(buffer);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengimpor file Excel buku.' });
  }
});

// ===========================
// FULL DATABASE BACKUP & RESTORE (SUPER ADMIN)
// ===========================

apiRouter.get('/backup/export-json', requireAuth, requireSuperAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const snapshot = await exportFullBackupJson();
    const dateStamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="pustakasekolah-backup-${dateStamp}.json"`);
    res.send(JSON.stringify(snapshot, null, 2));
  } catch {
    res.status(500).json({ error: 'Gagal membuat backup data JSON.' });
  }
});

apiRouter.get(
  '/backup/export-excel',
  requireAuth,
  requireSuperAdmin,
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const buffer = await exportFullBackupExcelBuffer();
      const dateStamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="pustakasekolah-backup-${dateStamp}.xlsx"`);
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'Gagal membuat backup data Excel.' });
    }
  },
);

apiRouter.post(
  '/backup/import-json',
  requireAuth,
  requireSuperAdmin,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      const counts = await restoreFullBackupJson(req.body?.backup);
      await syncOverdueStatuses();
      res.json({ ok: true, counts });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal memulihkan data dari file backup.' });
    }
  },
);

// ===========================
// DELETE / RESET ALL DATA (SUPER ADMIN)
// ===========================

apiRouter.get('/admin/data-summary', requireAuth, requireSuperAdmin, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    res.json({ summary: await getDatabaseSummary() });
  } catch {
    res.status(500).json({ error: 'Gagal memuat ringkasan data database.' });
  }
});

apiRouter.post(
  '/admin/reset-data',
  requireAuth,
  requireSuperAdmin,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const mode = req.body?.mode === 'demo' ? 'demo' : 'empty';
    const confirmationText = typeof req.body?.confirmationText === 'string' ? req.body.confirmationText.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const includeAdminAccounts = Boolean(req.body?.includeAdminAccounts);
    const resetSettings = Boolean(req.body?.resetSettings);

    if (confirmationText !== 'HAPUS SEMUA DATA') {
      res.status(400).json({ error: 'Ketik teks konfirmasi persis "HAPUS SEMUA DATA" untuk melanjutkan.' });
      return;
    }

    if (!password) {
      res.status(400).json({ error: 'Masukkan kata sandi Super Admin untuk memverifikasi tindakan ini.' });
      return;
    }

    const currentUserId = req.user?.id;
    if (!currentUserId) {
      res.status(401).json({ error: 'Sesi Super Admin tidak valid.' });
      return;
    }

    if (!(await verifySuperAdminCredential(currentUserId, password))) {
      res.status(403).json({ error: 'Kata sandi Super Admin tidak sesuai.' });
      return;
    }

    try {
      const result = await resetAllDatabaseData({
        mode,
        currentSuperAdminId: currentUserId,
        includeAdminAccounts,
        resetSettings,
      });
      await syncOverdueStatuses();
      res.json({
        ok: true,
        mode,
        before: result.before,
        summary: result.after,
      });
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal menghapus / mereset data perpustakaan.',
      });
    }
  }),
);

// ===========================
// LIBRARY VISITS LOG (STAFF)
// ===========================

apiRouter.get(
  '/visits',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const period = typeof req.query.period === 'string' ? req.query.period : 'all';
    const purposeFilter = typeof req.query.purpose === 'string' ? req.query.purpose : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    const todayIso = new Date().toISOString().slice(0, 10);
    const weekAgoDate = new Date();
    weekAgoDate.setDate(weekAgoDate.getDate() - 6);
    const weekAgoIso = weekAgoDate.toISOString().slice(0, 10);
    const monthAgoDate = new Date();
    monthAgoDate.setDate(monthAgoDate.getDate() - 29);
    const monthAgoIso = monthAgoDate.toISOString().slice(0, 10);

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (period === 'today') {
      conditions.push('v.visit_date = ?');
      params.push(todayIso);
    } else if (period === '7d') {
      conditions.push('v.visit_date >= ?');
      params.push(weekAgoIso);
    } else if (period === '30d') {
      conditions.push('v.visit_date >= ?');
      params.push(monthAgoIso);
    }

    if (purposeFilter && purposeFilter !== 'all') {
      conditions.push('v.purpose = ?');
      params.push(purposeFilter);
    }

    if (q) {
      conditions.push(
        '(LOWER(v.visit_code) LIKE LOWER(?) OR LOWER(v.visitor_name) LIKE LOWER(?) OR LOWER(v.visitor_identifier) LIKE LOWER(?) OR LOWER(v.notes) LIKE LOWER(?))',
      );
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const visits = await dbAll(
      `
      SELECT v.*, u.name AS staff_name
      FROM library_visits v
      LEFT JOIN users u ON u.id = v.staff_id
      ${whereClause}
      ORDER BY v.id DESC
    `,
      params,
    );

    const todayVisitsCount = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM library_visits WHERE visit_date = ?', [todayIso]))
        ?.count ?? 0,
    );
    const totalAll = Number(
      (await dbGet<{ count: number }>('SELECT COUNT(*) AS count FROM library_visits'))?.count ?? 0,
    );
    const purposeBreakdown = await dbAll<{ purpose: string; count: number }>(`
      SELECT purpose, COUNT(*) AS count
      FROM library_visits
      GROUP BY purpose
      ORDER BY count DESC
    `);

    res.json({
      visits,
      summary: {
        todayVisitsCount,
        totalAll,
        purposeBreakdown,
      },
      purposes: VISIT_PURPOSES,
    });
  }),
);

apiRouter.post(
  '/visits',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const rawMemberId =
      req.body?.member_id !== undefined && req.body?.member_id !== null && req.body?.member_id !== ''
        ? Number(req.body.member_id)
        : null;
    const memberCode = typeof req.body?.member_code === 'string' ? req.body.member_code.trim().toUpperCase() : '';
    const guestName = typeof req.body?.visitor_name === 'string' ? req.body.visitor_name.trim() : '';
    const guestIdentifier = typeof req.body?.visitor_identifier === 'string' ? req.body.visitor_identifier.trim() : '';
    const purpose = typeof req.body?.purpose === 'string' ? req.body.purpose.trim() : '';
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    if (!VISIT_PURPOSES.includes(purpose as (typeof VISIT_PURPOSES)[number])) {
      res.status(400).json({ error: 'Tujuan kunjungan tidak valid.' });
      return;
    }

    let member: { id: number; member_code: string; name: string } | undefined;
    if (rawMemberId && Number.isInteger(rawMemberId)) {
      member = await dbGet<typeof member>('SELECT id, member_code, name FROM members WHERE id = ?', [rawMemberId]);
      if (!member) {
        res.status(404).json({ error: 'Anggota yang dipilih tidak ditemukan.' });
        return;
      }
    } else if (memberCode) {
      member = await dbGet<typeof member>(
        'SELECT id, member_code, name FROM members WHERE UPPER(member_code) = UPPER(?) LIMIT 1',
        [memberCode],
      );
      if (!member) {
        res.status(404).json({ error: `Barcode anggota "${memberCode}" tidak ditemukan.` });
        return;
      }
    }

    let visitorName = guestName;
    let visitorIdentifier = guestIdentifier || 'Umum';
    let visitorType: 'Anggota' | 'Tamu / Non-Anggota' = 'Tamu / Non-Anggota';
    let memberId: number | null = null;

    if (member) {
      memberId = member.id;
      visitorName = member.name;
      visitorIdentifier = member.member_code;
      visitorType = 'Anggota';
    } else if (visitorName.length < 2) {
      res.status(400).json({ error: 'Nama pengunjung wajib diisi (minimal 2 karakter) atau pilih anggota.' });
      return;
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const nowIso = nowTimestamp();
    const visitCode = await generateNextVisitCode();

    const insertedId = await dbInsert(
      `
      INSERT INTO library_visits (
        visit_code, member_id, visitor_name, visitor_identifier, visitor_type,
        purpose, notes, visit_date, check_in_at, check_out_at, staff_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
    `,
      [
        visitCode,
        memberId,
        visitorName,
        visitorIdentifier,
        visitorType,
        purpose,
        notes,
        todayIso,
        nowIso,
        req.user?.id ?? null,
      ],
    );


    const created = await dbGet(
      `
      SELECT v.*, u.name AS staff_name
      FROM library_visits v
      LEFT JOIN users u ON u.id = v.staff_id
      WHERE v.id = ?
    `,
      [insertedId],
    );

    res.status(201).json({ visit: created });
  }),
);

apiRouter.delete(
  '/visits/:id',
  requireAuth,
  wrapAsync(async (req: AuthenticatedRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'ID kunjungan tidak valid.' });
      return;
    }
    const existingRow = await dbGet('SELECT * FROM library_visits WHERE id = ?', [id]);
    const result = await dbRun('DELETE FROM library_visits WHERE id = ?', [id]);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Data kunjungan tidak ditemukan.' });
      return;
    }
    res.json({ ok: true });
  }),
);

apiRouter.get('/visits/export-excel', requireAuth, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const buffer = await exportVisitsExcelBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="data-kunjungan-perpustakaan.xlsx"');
    res.send(buffer);
  } catch {
    res.status(500).json({ error: 'Gagal mengekspor data kunjungan ke Excel.' });
  }
});
