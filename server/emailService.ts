import nodemailer from 'nodemailer';
import { calculateDaysLate, dbAll, dbGet, dbInsert, getFinePerDay, nowTimestamp, syncOverdueStatuses } from './db.ts';

export type EmailLogStatus = 'Terkirim' | 'Simulasi' | 'Gagal';
export type EmailTriggerType = 'Otomatis' | 'Manual';

export interface EmailLogRow {
  id: number;
  member_id: number | null;
  loan_item_id: number | null;
  recipient_email: string;
  recipient_name: string;
  trigger_type: EmailTriggerType;
  category: string;
  subject: string;
  body: string;
  status: EmailLogStatus;
  error_message: string;
  sent_by_user_id: number | null;
  sent_at: string;
}

export interface EmailNotificationSettings {
  autoEmailEnabled: boolean;
  emailReminderIntervalHours: number;
  libraryName: string;
  smtpConfigured: boolean;
}

function getSmtpConfig() {
  const host = (process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || '587');
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const from = (process.env.SMTP_FROM || user || 'noreply@perpustakaan.sch.id').trim();

  return { host, port, secure, user, pass, from };
}

export function isSmtpConfigured(): boolean {
  const cfg = getSmtpConfig();
  return Boolean(cfg.host && cfg.user && cfg.pass);
}

export async function getEmailNotificationSettings(): Promise<EmailNotificationSettings> {
  const rows = await dbAll<{ key: string; value: string }>('SELECT key, value FROM settings');
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }

  const rawInterval = Number.parseInt(map.email_reminder_interval_hours ?? '24', 10);
  const emailReminderIntervalHours =
    Number.isFinite(rawInterval) && rawInterval >= 1 && rawInterval <= 720 ? rawInterval : 24;

  return {
    autoEmailEnabled: (map.auto_email_enabled ?? '1') === '1',
    emailReminderIntervalHours,
    libraryName: map.library_name || 'Perpustakaan Digital Sekolah',
    smtpConfigured: isSmtpConfigured(),
  };
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function formatRupiahServer(amount: number): string {
  return `Rp${Math.round(amount).toLocaleString('id-ID')}`;
}

function formatDateIdServer(iso: string): string {
  const dateOnly = iso.slice(0, 10);
  const parsed = new Date(`${dateOnly}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

async function deliverAndLogEmail(params: {
  memberId: number | null;
  loanItemId: number | null;
  recipientEmail: string;
  recipientName: string;
  triggerType: EmailTriggerType;
  category: string;
  subject: string;
  body: string;
  sentByUserId: number | null;
}): Promise<EmailLogRow> {
  const safeEmail = sanitizeHeaderValue(params.recipientEmail).toLowerCase();
  const safeSubject = sanitizeHeaderValue(params.subject);
  const cfg = getSmtpConfig();

  let status: EmailLogStatus = 'Simulasi';
  let errorMessage = '';

  if (!safeEmail || !safeEmail.includes('@')) {
    status = 'Gagal';
    errorMessage = 'Alamat email anggota tidak valid.';
  } else if (isSmtpConfigured()) {
    try {
      const transporter = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: {
          user: cfg.user,
          pass: cfg.pass,
        },
      });
      await transporter.sendMail({
        from: cfg.from,
        to: safeEmail,
        subject: safeSubject,
        text: params.body,
      });
      status = 'Terkirim';
    } catch (err: unknown) {
      status = 'Gagal';
      errorMessage = err instanceof Error ? err.message : 'Gagal mengirim email melalui server SMTP.';
    }
  } else {
    status = 'Simulasi';
    errorMessage =
      'SMTP belum dikonfigurasi pada pengaturan server (.env). Pesan dicatat sebagai pratinjau simulasi.';
  }

  const insertedId = await dbInsert(
    `
    INSERT INTO email_logs (
      member_id, loan_item_id, recipient_email, recipient_name,
      trigger_type, category, subject, body, status, error_message, sent_by_user_id, sent_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    [
      params.memberId,
      params.loanItemId,
      safeEmail,
      params.recipientName,
      params.triggerType,
      params.category,
      safeSubject,
      params.body,
      status,
      errorMessage,
      params.sentByUserId,
      nowTimestamp(),
    ],
  );

  return (await dbGet<EmailLogRow>('SELECT * FROM email_logs WHERE id = ?', [insertedId])) as EmailLogRow;
}

export async function sendManualFineReminder(options: {
  itemId: number;
  customSubject?: string;
  customMessage?: string;
  staffUserId: number | null;
}): Promise<EmailLogRow> {
  await syncOverdueStatuses();
  const settings = await getEmailNotificationSettings();
  const finePerDay = await getFinePerDay();

  const row = await dbGet<{
    item_id: number;
    due_date: string;
    returned_at: string | null;
    loan_status: string;
    fine_amount: number;
    fine_status: string;
    loan_code: string;
    loan_date: string;
    book_title: string;
    member_id: number;
    member_code: string;
    member_name: string;
    member_email: string;
  }>(
    `
    SELECT
      li.id AS item_id,
      li.due_date,
      li.returned_at,
      li.status AS loan_status,
      li.fine_amount,
      li.fine_status,
      l.loan_code,
      l.loan_date,
      b.title AS book_title,
      m.id AS member_id,
      m.member_code,
      m.name AS member_name,
      m.email AS member_email
    FROM loan_items li
    JOIN loans l ON l.id = li.loan_id
    JOIN books b ON b.id = li.book_id
    JOIN members m ON m.id = l.member_id
    WHERE li.id = ?
  `,
    [options.itemId],
  );

  if (!row) {
    throw new Error('NOT_FOUND:Data peminjaman atau denda tidak ditemukan.');
  }

  const refDate = row.returned_at ? row.returned_at : undefined;
  const daysLate = calculateDaysLate(row.due_date, refDate);
  const isOverdueUnreturned = !row.returned_at && row.loan_status === 'Jatuh Tempo';
  const category =
    isOverdueUnreturned && row.fine_amount > 0
      ? 'Jatuh Tempo & Denda'
      : isOverdueUnreturned
        ? 'Jatuh Tempo'
        : 'Denda';

  const defaultSubject = `[${settings.libraryName}] Pengingat ${category} — ${row.book_title}`;
  const defaultBody = [
    `Halo ${row.member_name} (${row.member_code}),`,
    '',
    `Kami mengingatkan terkait catatan peminjaman buku Anda di ${settings.libraryName}:`,
    `- Kode Transaksi : ${row.loan_code}`,
    `- Judul Buku     : ${row.book_title}`,
    `- Jatuh Tempo    : ${formatDateIdServer(row.due_date)}`,
    `- Status Buku    : ${row.returned_at ? `Sudah dikembalikan (${formatDateIdServer(row.returned_at)})` : 'Belum dikembalikan (Jatuh Tempo)'}`,
    `- Keterlambatan  : ${daysLate} hari`,
    `- Nominal Denda  : ${formatRupiahServer(row.fine_amount)} (${row.fine_status}) — tarif ${formatRupiahServer(finePerDay)}/hari`,
    '',
    row.returned_at
      ? 'Mohon segera menyelesaikan pembayaran denda keterlambatan di meja petugas perpustakaan.'
      : 'Mohon segera mengembalikan buku ke perpustakaan dan menyelesaikan administrasi denda agar tidak terus bertambah.',
    '',
    `Terima kasih,`,
    `Petugas ${settings.libraryName}`,
  ].join('\n');

  const subject = options.customSubject?.trim() || defaultSubject;
  const body = options.customMessage?.trim() || defaultBody;

  return deliverAndLogEmail({
    memberId: row.member_id,
    loanItemId: row.item_id,
    recipientEmail: row.member_email,
    recipientName: row.member_name,
    triggerType: 'Manual',
    category,
    subject,
    body,
    sentByUserId: options.staffUserId,
  });
}

let schedulerRunning = false;

export async function runAutomaticOverdueAndFineNotifications(options?: {
  force?: boolean;
  triggeredByUserId?: number | null;
}): Promise<{
  checkedMembers: number;
  sentCount: number;
  simulatedCount: number;
  skippedCooldownCount: number;
  failedCount: number;
  smtpConfigured: boolean;
  autoEmailEnabled: boolean;
}> {
  const settings = await getEmailNotificationSettings();
  const force = Boolean(options?.force);

  if (!settings.autoEmailEnabled && !force) {
    return {
      checkedMembers: 0,
      sentCount: 0,
      simulatedCount: 0,
      skippedCooldownCount: 0,
      failedCount: 0,
      smtpConfigured: settings.smtpConfigured,
      autoEmailEnabled: settings.autoEmailEnabled,
    };
  }

  await syncOverdueStatuses();
  const finePerDay = await getFinePerDay();

  const dueOrFineRows = await dbAll<{
    item_id: number;
    due_date: string;
    returned_at: string | null;
    loan_status: string;
    fine_amount: number;
    fine_status: string;
    loan_code: string;
    book_title: string;
    member_id: number;
    member_code: string;
    member_name: string;
    member_email: string;
  }>(`
    SELECT
      li.id AS item_id,
      li.due_date,
      li.returned_at,
      li.status AS loan_status,
      li.fine_amount,
      li.fine_status,
      l.loan_code,
      b.title AS book_title,
      m.id AS member_id,
      m.member_code,
      m.name AS member_name,
      m.email AS member_email
    FROM loan_items li
    JOIN loans l ON l.id = li.loan_id
    JOIN books b ON b.id = li.book_id
    JOIN members m ON m.id = l.member_id
    WHERE (li.returned_at IS NULL AND li.status = 'Jatuh Tempo')
       OR (li.fine_status = 'Di Denda' AND li.fine_amount > 0)
    ORDER BY m.id ASC, li.due_date ASC
  `);

  const groupedByMember = new Map<
    number,
    {
      memberId: number;
      memberCode: string;
      memberName: string;
      memberEmail: string;
      items: typeof dueOrFineRows;
    }
  >();

  for (const row of dueOrFineRows) {
    let entry = groupedByMember.get(row.member_id);
    if (!entry) {
      entry = {
        memberId: row.member_id,
        memberCode: row.member_code,
        memberName: row.member_name,
        memberEmail: row.member_email,
        items: [],
      };
      groupedByMember.set(row.member_id, entry);
    }
    entry.items.push(row);
  }

  let sentCount = 0;
  let simulatedCount = 0;
  let skippedCooldownCount = 0;
  let failedCount = 0;

  const cooldownCutoff = new Date(Date.now() - settings.emailReminderIntervalHours * 3_600_000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');

  for (const memberGroup of groupedByMember.values()) {
    if (!force) {
      const recentlyNotified = await dbGet<{ id: number }>(
        `
        SELECT id FROM email_logs
        WHERE member_id = ?
          AND status IN ('Terkirim', 'Simulasi')
          AND sent_at >= ?
        LIMIT 1
      `,
        [memberGroup.memberId, cooldownCutoff],
      );
      if (recentlyNotified) {
        skippedCooldownCount++;
        continue;
      }
    }

    const totalUnpaidFine = memberGroup.items.reduce(
      (sum, item) => sum + (item.fine_status === 'Di Denda' ? item.fine_amount : 0),
      0,
    );
    const overdueCount = memberGroup.items.filter((it) => !it.returned_at).length;

    const category =
      overdueCount > 0 && totalUnpaidFine > 0
        ? 'Jatuh Tempo & Denda'
        : overdueCount > 0
          ? 'Jatuh Tempo'
          : 'Denda';

    const lines = memberGroup.items.map((it, idx) => {
      const daysLate = calculateDaysLate(it.due_date, it.returned_at ?? undefined);
      const returnInfo = it.returned_at
        ? `Dikembalikan ${formatDateIdServer(it.returned_at)}`
        : 'Belum dikembalikan';
      return `${idx + 1}. ${it.book_title} (${it.loan_code}) — Tempo ${formatDateIdServer(it.due_date)} · Telat ${daysLate} hari · ${returnInfo} · Denda ${formatRupiahServer(it.fine_amount)}`;
    });

    const subject = `[${settings.libraryName}] Notifikasi Otomatis ${category} (${memberGroup.memberCode})`;
    const body = [
      `Halo ${memberGroup.memberName} (${memberGroup.memberCode}),`,
      '',
      `Sistem ${settings.libraryName} mendeteksi adanya buku yang melewati tanggal jatuh tempo dan/atau tunggakan denda atas nama Anda:`,
      '',
      ...lines,
      '',
      `Total Tunggakan Denda Saat Ini: ${formatRupiahServer(totalUnpaidFine)} (Tarif denda aktif: ${formatRupiahServer(finePerDay)}/hari)`,
      '',
      'Mohon segera mengembalikan buku yang masih dipinjam dan menyelesaikan pembayaran denda di bagian sirkulasi perpustakaan.',
      '',
      'Pesan ini dikirim secara otomatis oleh sistem perpustakaan.',
    ].join('\n');

    const log = await deliverAndLogEmail({
      memberId: memberGroup.memberId,
      loanItemId: memberGroup.items[0]?.item_id ?? null,
      recipientEmail: memberGroup.memberEmail,
      recipientName: memberGroup.memberName,
      triggerType: 'Otomatis',
      category,
      subject,
      body,
      sentByUserId: options?.triggeredByUserId ?? null,
    });

    if (log.status === 'Terkirim') sentCount++;
    else if (log.status === 'Simulasi') simulatedCount++;
    else failedCount++;
  }

  return {
    checkedMembers: groupedByMember.size,
    sentCount,
    simulatedCount,
    skippedCooldownCount,
    failedCount,
    smtpConfigured: settings.smtpConfigured,
    autoEmailEnabled: settings.autoEmailEnabled,
  };
}

export async function getRecentEmailLogs(limit = 50): Promise<EmailLogRow[]> {
  const safeLimit = Math.max(1, Math.min(200, limit));
  return dbAll<EmailLogRow>('SELECT * FROM email_logs ORDER BY id DESC LIMIT ?', [safeLimit]);
}

export function startEmailNotificationScheduler(): void {
  const runSafe = async () => {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
      await runAutomaticOverdueAndFineNotifications({ force: false, triggeredByUserId: null });
    } catch (err) {
      console.error('Automatic email notification check failed:', err);
    } finally {
      schedulerRunning = false;
    }
  };

  setTimeout(() => {
    void runSafe();
  }, 15_000);

  setInterval(() => {
    void runSafe();
  }, 15 * 60 * 1000);
}
