import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  FileSpreadsheet,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile, formatDateId, formatRupiah } from '../lib/api';
import type {
  AppsScriptStatusResponse,
  LibrarySettings,
  StaffAccount,
  UserRole,
} from '../types';
import { ConfirmDialog } from './ConfirmDialog';

export function AccountsView({ token, currentUserId }: { token: string; currentUserId: number }) {
  const [accounts, setAccounts] = useState<StaffAccount[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('admin');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    { type: 'toggle'; account: StaffAccount } | { type: 'delete'; account: StaffAccount } | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadAccounts = async () => {
    try {
      const res = await apiRequest<{ accounts: StaffAccount[] }>('/api/accounts', { token });
      setAccounts(res.accounts);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar akun.');
    }
  };

  useEffect(() => {
    loadAccounts();
  }, [token]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      await apiRequest<{ account: StaffAccount }>('/api/accounts', {
        method: 'POST',
        token,
        body: { name, email, password, role },
      });
      setName('');
      setEmail('');
      setPassword('');
      setRole('admin');
      setSuccess('Akun petugas baru berhasil dibuat.');
      await loadAccounts();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal membuat akun.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = (account: StaffAccount) => {
    setError(null);
    setConfirmAction({ type: 'toggle', account });
  };

  const handleDelete = (account: StaffAccount) => {
    setError(null);
    setConfirmAction({ type: 'delete', account });
  };

  const executeAccountAction = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    setError(null);
    try {
      if (confirmAction.type === 'toggle') {
        await apiRequest(`/api/accounts/${confirmAction.account.id}`, {
          method: 'PATCH',
          token,
          body: { is_active: confirmAction.account.is_active !== 1 },
        });
        setSuccess('Status akun berhasil diperbarui.');
      } else {
        await apiRequest(`/api/accounts/${confirmAction.account.id}`, {
          method: 'DELETE',
          token,
        });
        setSuccess('Akun berhasil dihapus.');
      }
      setConfirmAction(null);
      await loadAccounts();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : confirmAction.type === 'toggle'
            ? 'Gagal mengubah status akun.'
            : 'Gagal menghapus akun.',
      );
      setConfirmAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Manajemen Akun Petugas</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Menu khusus Super Admin untuk menambah dan mengelola akun petugas (Admin) perpustakaan.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-400">
          {error}
        </div>
      )}
      {success && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300">
          {success}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleCreate} className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 h-fit">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Tambah Akun Baru</h3>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Nama Petugas</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Siti Aminah, S.Pust"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Email Login</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="j3je.prolinx@gmail.com"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Kata Sandi (Min. 6 karakter)</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Peran (Role)</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            >
              <option value="admin">Admin (Petugas Perpustakaan)</option>
              <option value="super_admin">Super Admin</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
          >
            <Plus className="w-4 h-4" />
            {submitting ? 'Menyimpan...' : 'Buat Akun Petugas'}
          </button>
        </form>

        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">Petugas</th>
                <th className="py-3 px-4">Peran</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Terdaftar</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {accounts.map((acc) => {
                const isSelf = acc.id === currentUserId;
                return (
                  <tr key={acc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {acc.name} {isSelf && <span className="text-xs font-normal text-blue-700 dark:text-blue-400">(Anda)</span>}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{acc.email}</div>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {acc.role === 'super_admin' ? 'Super Admin' : 'Admin'}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span className={acc.is_active === 1 ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-slate-400'}>
                        {acc.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatDateId(acc.created_at)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        {!isSelf && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(acc)}
                              className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md whitespace-nowrap"
                            >
                              {acc.is_active === 1 ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(acc)}
                              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                              aria-label="Hapus akun"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'delete'
            ? 'Konfirmasi Hapus Akun Petugas'
            : 'Konfirmasi Ubah Status Akun'
        }
        description={
          confirmAction?.type === 'delete'
            ? `Apakah Anda yakin ingin menghapus akun petugas "${confirmAction.account.name}" (${confirmAction.account.email})?`
            : confirmAction?.type === 'toggle'
              ? `Ubah status akun "${confirmAction.account.name}" menjadi ${confirmAction.account.is_active === 1 ? 'Nonaktif' : 'Aktif'}?`
              : ''
        }
        confirmLabel={confirmAction?.type === 'delete' ? 'Ya, Hapus Akun' : 'Ya, Ubah Status'}
        variant={confirmAction?.type === 'delete' ? 'danger' : 'warning'}
        busy={confirmBusy}
        onConfirm={executeAccountAction}
        onCancel={() => !confirmBusy && setConfirmAction(null)}
      />
    </div>
  );
}

export function FineSettingsView({ token }: { token: string }) {
  const [finePerDay, setFinePerDay] = useState(10000);
  const [defaultLoanDays, setDefaultLoanDays] = useState(7);
  const [libraryName, setLibraryName] = useState('Perpustakaan Digital Sekolah');
  const [autoEmailEnabled, setAutoEmailEnabled] = useState(true);
  const [emailReminderIntervalHours, setEmailReminderIntervalHours] = useState(24);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    apiRequest<LibrarySettings>('/api/settings', { token }).then((res) => {
      setFinePerDay(res.fine_per_day);
      setDefaultLoanDays(res.default_loan_days);
      setLibraryName(res.library_name);
      setAutoEmailEnabled(res.auto_email_enabled ?? true);
      setEmailReminderIntervalHours(res.email_reminder_interval_hours ?? 24);
      setSmtpConfigured(Boolean(res.smtp_configured));
    });
  }, [token]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setConfirmSaveOpen(true);
  };

  const executeSaveSettings = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await apiRequest('/api/settings/fine', {
        method: 'PUT',
        token,
        body: {
          fine_per_day: Number(finePerDay),
          default_loan_days: Number(defaultLoanDays),
          library_name: libraryName,
          auto_email_enabled: autoEmailEnabled,
          email_reminder_interval_hours: Number(emailReminderIntervalHours),
        },
      });
      setConfirmSaveOpen(false);
      setFeedback({
        type: 'success',
        text: `Pengaturan disimpan. Tarif denda aktif: ${formatRupiah(finePerDay)}/hari · Notifikasi email otomatis: ${autoEmailEnabled ? `Aktif (${emailReminderIntervalHours} jam)` : 'Nonaktif'}.`,
      });
    } catch (err: unknown) {
      setConfirmSaveOpen(false);
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Pengaturan Tarif Denda &amp; Kebijakan</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Menu khusus Super Admin untuk menetapkan tarif denda keterlambatan, lama pinjam standar, dan jadwal notifikasi email otomatis.
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Nama Perpustakaan</label>
          <input
            type="text"
            required
            value={libraryName}
            onChange={(e) => setLibraryName(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
        </div>

        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Tarif Denda Keterlambatan per Hari (Rupiah)
          </label>
          <div className="flex flex-wrap gap-2 mb-2">
            {[5000, 10000, 15000, 20000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setFinePerDay(preset)}
                className={`px-3 py-1.5 text-xs font-mono rounded-lg border transition-colors ${
                  finePerDay === preset
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {formatRupiah(preset)}
              </button>
            ))}
          </div>
          <input
            type="number"
            required
            min={0}
            max={1000000}
            step={500}
            value={finePerDay}
            onChange={(e) => setFinePerDay(Number(e.target.value))}
            className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Contoh perhitungan: keterlambatan 3 hari akan dikenakan denda otomatis sebesar{' '}
            <strong className="font-mono text-slate-800 dark:text-slate-200">{formatRupiah(finePerDay * 3)}</strong>.
          </p>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Durasi Pinjam Standar (Hari)</label>
          <input
            type="number"
            required
            min={1}
            max={90}
            value={defaultLoanDays}
            onChange={(e) => setDefaultLoanDays(Number(e.target.value))}
            className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
          />
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Notifikasi Email Otomatis</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Status SMTP server:{' '}
              <span className={smtpConfigured ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold text-amber-700 dark:text-amber-400'}>
                {smtpConfigured ? 'Terkonfigurasi' : 'Mode Simulasi (atur SMTP_HOST, SMTP_USER, SMTP_PASS di Secrets / .env)'}
              </span>
            </p>
          </div>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={autoEmailEnabled}
              onChange={(e) => setAutoEmailEnabled(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span className="text-xs text-slate-700 dark:text-slate-300">
              Aktifkan pengiriman notifikasi email otomatis kepada anggota yang memiliki buku jatuh tempo atau tunggakan denda.
            </span>
          </label>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Jeda Minimal Pengingat Otomatis per Anggota (Jam)
            </label>
            <input
              type="number"
              required
              min={1}
              max={720}
              value={emailReminderIntervalHours}
              onChange={(e) => setEmailReminderIntervalHours(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Mencegah spam email berulang dengan jeda minimal antar notifikasi otomatis (1–720 jam).
            </p>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
        >
          {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
        </button>
      </form>

      <ConfirmDialog
        isOpen={confirmSaveOpen}
        title="Konfirmasi Simpan Pengaturan Perpustakaan"
        description={`Perbarui kebijakan tarif denda menjadi ${formatRupiah(finePerDay)}/hari dan durasi pinjam standar ${defaultLoanDays} hari?`}
        confirmLabel="Ya, Simpan Pengaturan"
        variant="warning"
        busy={saving}
        onConfirm={executeSaveSettings}
        onCancel={() => !saving && setConfirmSaveOpen(false)}
      />
    </div>
  );
}

// ===========================
// FULL DATABASE BACKUP & RESTORE (SUPER ADMIN)
// ===========================

export function BackupRestoreView({ token }: { token: string }) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingBackup, setPendingBackup] = useState<{ filename: string; payload: unknown } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleDownloadJson = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      await downloadAuthenticatedFile(
        '/api/backup/export-json',
        token,
        `pustakasekolah-backup-${new Date().toISOString().slice(0, 10)}.json`,
      );
      setFeedback({ type: 'success', text: 'File backup lengkap (JSON) berhasil diunduh.' });
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengunduh backup JSON.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadExcel = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      await downloadAuthenticatedFile(
        '/api/backup/export-excel',
        token,
        `pustakasekolah-backup-${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      setFeedback({ type: 'success', text: 'Workbook backup multi-sheet (Excel) berhasil diunduh.' });
    } catch (err: unknown) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Gagal mengunduh backup Excel.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSelectBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setPendingBackup({ filename: file.name, payload: parsed });
    } catch {
      setFeedback({ type: 'error', text: 'File tidak dapat dibaca sebagai JSON backup yang valid.' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingBackup) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; counts: Record<string, number> }>('/api/backup/import-json', {
        method: 'POST',
        token,
        body: { backup: pendingBackup.payload },
      });
      setPendingBackup(null);
      setFeedback({
        type: 'success',
        text: `Pemulihan selesai: ${res.counts.books} buku, ${res.counts.members} anggota, ${res.counts.categories} kategori, ${res.counts.racks} rak, ${res.counts.loans} transaksi peminjaman dipulihkan.`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memulihkan data backup.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Backup &amp; Import Semua Data</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Menu khusus Super Admin untuk mencadangkan seluruh data perpustakaan dan memulihkannya kembali.
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Export Backup Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Unduh Backup Lengkap</h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Mencadangkan seluruh data operasional: Kategori, Rak, Koleksi Buku, Data Anggota, Transaksi Peminjaman, Pengembalian, Denda, dan Pengaturan Tarif.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Backup Lengkap (.JSON)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleDownloadExcel}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              Backup Multi-Sheet (.XLSX)
            </button>
          </div>
        </div>

        {/* Restore Backup Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Upload className="w-5 h-5 text-amber-600" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Restore / Import Semua Data</h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Unggah berkas <span className="font-mono">.json</span> hasil backup PustakaSekolah untuk memulihkan seluruh koleksi, anggota, dan transaksi. Akun petugas yang sedang login tetap dipertahankan.
          </p>

          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            onChange={handleSelectBackupFile}
            className="hidden"
          />

          {!pendingBackup ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 rounded-lg"
            >
              <Upload className="w-4 h-4" />
              Pilih Berkas Backup (.JSON)
            </button>
          ) : (
            <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg space-y-3">
              <p className="text-xs text-amber-900 dark:text-amber-200">
                Berkas siap dipulihkan: <strong className="font-mono">{pendingBackup.filename}</strong>. Proses ini akan menggantikan data katalog, anggota, dan transaksi saat ini dengan data dari backup.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleConfirmRestore}
                  className="px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg"
                >
                  {busy ? 'Memulihkan...' : 'Konfirmasi Pulihkan Data'}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingBackup(null)}
                  className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  Batal
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <AppsScriptSyncCard token={token} />
    </div>
  );
}

function AppsScriptSyncCard({ token }: { token: string }) {
  const [status, setStatus] = useState<AppsScriptStatusResponse | null>(null);
  const [busyAction, setBusyAction] = useState<'ping' | 'push' | 'pull' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadStatus = async () => {
    try {
      const res = await apiRequest<AppsScriptStatusResponse>('/api/sheets/status', { token });
      setStatus(res);
    } catch {
      // ignore initial status fetch error
    }
  };

  useEffect(() => {
    loadStatus();
  }, [token]);

  const handleAction = async (action: 'ping' | 'push' | 'pull') => {
    setBusyAction(action);
    setFeedback(null);
    try {
      if (action === 'ping') {
        const res = await apiRequest<AppsScriptStatusResponse>('/api/sheets/ping', { method: 'POST', token });
        setStatus(res);
        setFeedback({
          type: 'success',
          text: `Terhubung ke Google Spreadsheet "${res.spreadsheetName || 'dbperpus'}".`,
        });
      } else if (action === 'push') {
        const res = await apiRequest<{ updated: Record<string, number>; status: AppsScriptStatusResponse }>(
          '/api/sheets/push',
          { method: 'POST', token },
        );
        setStatus(res.status);
        const total = Object.values(res.updated || {}).reduce((a, b) => a + Number(b || 0), 0);
        setFeedback({
          type: 'success',
          text: `Sinkronisasi kirim (Push) selesai. Total ${total} baris berhasil dikirim ke Spreadsheet.`,
        });
      } else {
        const res = await apiRequest<{ pulled: Record<string, number>; status: AppsScriptStatusResponse }>(
          '/api/sheets/pull',
          { method: 'POST', token },
        );
        setStatus(res.status);
        const total = Object.values(res.pulled || {}).reduce((a, b) => a + Number(b || 0), 0);
        setFeedback({
          type: 'success',
          text: `Sinkronisasi tarik (Pull) selesai. Total ${total} baris berhasil dimuat dari Spreadsheet.`,
        });
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyinkronkan dengan Google Spreadsheet.',
      });
      await loadStatus();
    } finally {
      setBusyAction(null);
    }
  };

  const countEntries = status?.remoteCounts ? Object.entries(status.remoteCounts) : [];
  const totalRemote = countEntries.reduce((sum, [, v]) => sum + Number(v || 0), 0);

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FileSpreadsheet className="w-5 h-5 text-emerald-600" />
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Sinkronisasi Database Google Spreadsheet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Perubahan data aplikasi otomatis dikirim ke Google Spreadsheet{status?.spreadsheetName ? ` (${status.spreadsheetName})` : ''}.
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md w-fit ${
            status?.connected
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {status?.connected ? 'Terhubung' : 'Belum Terverifikasi'}
        </span>
      </div>

      {status?.url && (
        <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 break-all">
          {status.url}
        </div>
      )}

      {status?.lastError && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-400">
          Kendala terakhir: {status.lastError}
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
        <span>
          Total baris di Spreadsheet: <strong className="text-slate-900 dark:text-slate-100 tabular-nums">{totalRemote}</strong>
        </span>
        {status?.lastSyncAt && (
          <span>
            Sinkron terakhir ({status.lastSyncDirection || 'sync'}):{' '}
            <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
              {new Date(status.lastSyncAt).toLocaleString('id-ID')}
            </strong>
          </span>
        )}
      </div>

      {countEntries.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
          {countEntries.map(([table, count]) => (
            <div
              key={table}
              className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800"
            >
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">{table}</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">{count}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap gap-2.5 pt-1">
        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={() => handleAction('ping')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 disabled:opacity-50 rounded-lg"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'ping' ? 'animate-spin' : ''}`} />
          {busyAction === 'ping' ? 'Memeriksa...' : 'Cek Koneksi'}
        </button>
        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={() => handleAction('push')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg"
        >
          <CloudUpload className="w-3.5 h-3.5" />
          {busyAction === 'push' ? 'Mengirim...' : 'Kirim ke Spreadsheet'}
        </button>
        <button
          type="button"
          disabled={Boolean(busyAction)}
          onClick={() => handleAction('pull')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
        >
          <CloudDownload className="w-3.5 h-3.5" />
          {busyAction === 'pull' ? 'Menarik...' : 'Tarik dari Spreadsheet'}
        </button>
      </div>
    </div>
  );
}

// ===========================
// DELETE / RESET ALL DATA (SUPER ADMIN)
// ===========================

interface DataSummary {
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

export function ResetDataView({ token }: { token: string }) {
  const [summary, setSummary] = useState<DataSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'empty' | 'demo'>('empty');
  const [includeAdminAccounts, setIncludeAdminAccounts] = useState(false);
  const [resetSettings, setResetSettings] = useState(false);
  const [confirmationText, setConfirmationText] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadSummary = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ summary: DataSummary }>('/api/admin/data-summary', { token });
      setSummary(res.summary);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat ringkasan data.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSummary();
  }, [token]);

  const handleDownloadQuickBackup = async () => {
    setBackingUp(true);
    setFeedback(null);
    try {
      await downloadAuthenticatedFile(
        '/api/backup/export-json',
        token,
        `pustakasekolah-backup-sebelum-reset-${new Date().toISOString().slice(0, 10)}.json`,
      );
      setFeedback({
        type: 'success',
        text: 'File cadangan (.JSON) berhasil diunduh. Anda dapat melanjutkan proses reset jika sudah siap.',
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunduh backup JSON.',
      });
    } finally {
      setBackingUp(false);
    }
  };

  const handleSubmitReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (confirmationText.trim() !== 'HAPUS SEMUA DATA') {
      setFeedback({ type: 'error', text: 'Ketik teks konfirmasi persis "HAPUS SEMUA DATA".' });
      return;
    }
    if (!password) {
      setFeedback({ type: 'error', text: 'Masukkan kata sandi Super Admin untuk melanjutkan.' });
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        mode: 'empty' | 'demo';
        summary: DataSummary;
      }>('/api/admin/reset-data', {
        method: 'POST',
        token,
        body: {
          mode,
          confirmationText: confirmationText.trim(),
          password,
          includeAdminAccounts,
          resetSettings,
        },
      });
      setSummary(res.summary);
      setConfirmationText('');
      setPassword('');
      setIncludeAdminAccounts(false);
      setResetSettings(false);
      setFeedback({
        type: 'success',
        text:
          res.mode === 'demo'
            ? `Database berhasil direset ke data contoh awal (${res.summary.books} buku, ${res.summary.members} anggota, ${res.summary.loans} transaksi).`
            : 'Seluruh data operasional perpustakaan telah dihapus dan dikosongkan. Akun Super Admin Anda tetap aktif.',
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus / mereset data.',
      });
    } finally {
      setBusy(false);
    }
  };

  const summaryItems = summary
    ? [
        { label: 'Judul Buku', value: summary.books },
        { label: 'Kategori', value: summary.categories },
        { label: 'Rak Buku', value: summary.racks },
        { label: 'Anggota', value: summary.members },
        { label: 'Transaksi Pinjam', value: summary.loans },
        { label: 'Item Peminjaman', value: summary.loan_items },
        { label: 'Log Kunjungan', value: summary.library_visits },
        { label: 'Log Email', value: summary.email_logs },
        { label: 'Akun Admin', value: summary.admin_accounts },
      ]
    : [];

  const isConfirmed = confirmationText.trim() === 'HAPUS SEMUA DATA' && password.length > 0;

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Hapus / Reset Semua Data</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Menu eksklusif Super Admin untuk mengosongkan seluruh database atau mereset ulang ke data contoh awal.
          </p>
        </div>

        <button
          type="button"
          disabled={backingUp}
          onClick={handleDownloadQuickBackup}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4 text-blue-700 dark:text-blue-400" />
          {backingUp ? 'Mengunduh Backup...' : 'Unduh Backup JSON Dulu'}
        </button>
      </div>

      {/* Danger Notice Banner */}
      <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
        <div className="text-xs text-red-900 dark:text-red-200 space-y-1 leading-relaxed">
          <p className="font-semibold">Peringatan: Tindakan Permanen &amp; Tidak Dapat Dibatalkan</p>
          <p>
            Menghapus atau mereset data akan menimpa seluruh buku, kategori, rak, anggota, peminjaman, pengembalian, denda, log notifikasi email, dan riwayat kunjungan. Disarankan mengunduh backup JSON terlebih dahulu sebelum melanjutkan.
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Live Database Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Ringkasan Data Tersimpan Saat Ini
        </h3>
        {loading ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">Memuat jumlah data...</p>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2.5">
            {summaryItems.map((item) => (
              <div
                key={item.label}
                className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 text-center"
              >
                <p className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">{item.value}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">{item.label}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Reset Form */}
      <form
        onSubmit={handleSubmitReset}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="space-y-2.5">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
            1. Pilih Mode Penghapusan / Reset
          </label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setMode('empty')}
              className={`p-4 rounded-xl border text-left transition-colors space-y-1.5 ${
                mode === 'empty'
                  ? 'border-red-600 bg-red-50/70 dark:bg-red-950/30'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400" />
                Kosongkan Semua Data (Mulai dari Nol)
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Menghapus bersih semua buku, kategori, rak, anggota, transaksi, denda, dan kunjungan menjadi 0 data agar siap diisi data sekolah asli.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode('demo')}
              className={`p-4 rounded-xl border text-left transition-colors space-y-1.5 ${
                mode === 'demo'
                  ? 'border-amber-600 bg-amber-50/70 dark:bg-amber-950/30'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                <RotateCcw className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                Reset ke Data Contoh Awal (Demo)
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Menghapus seluruh data saat ini lalu mengisi ulang koleksi buku, anggota, peminjaman, dan kunjungan contoh bawaan untuk simulasi.
              </p>
            </button>
          </div>
        </div>

        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
          <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
            2. Opsi Tambahan
          </label>
          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeAdminAccounts}
              onChange={(e) => setIncludeAdminAccounts(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-600"
            />
            <span>
              Hapus juga semua akun Admin petugas (akun Super Admin yang sedang login tetap dipertahankan agar tidak terkunci keluar).
            </span>
          </label>
          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={resetSettings}
              onChange={(e) => setResetSettings(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-600"
            />
            <span>
              Kembalikan pengaturan tarif denda &amp; durasi pinjam ke bawaan awal (Rp10.000/hari, 7 hari, notifikasi aktif).
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
              Ketik <span className="font-mono font-bold text-red-700 dark:text-red-400">HAPUS SEMUA DATA</span>
            </label>
            <input
              type="text"
              required
              value={confirmationText}
              onChange={(e) => setConfirmationText(e.target.value)}
              placeholder="HAPUS SEMUA DATA"
              className="w-full px-3 py-2 text-sm font-mono uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600"
            />
          </div>

          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              Kata Sandi Super Admin Anda
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan kata sandi saat ini"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Akun Super Admin Anda saat ini tetap aktif setelah proses selesai.
          </p>
          <button
            type="submit"
            disabled={busy || !isConfirmed}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
          >
            {mode === 'demo' ? <RotateCcw className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}
            {busy
              ? 'Memproses Reset...'
              : mode === 'demo'
                ? 'Hapus & Reset ke Data Contoh Awal'
                : 'Hapus & Kosongkan Semua Data'}
          </button>
        </div>
      </form>
    </div>
  );
}
