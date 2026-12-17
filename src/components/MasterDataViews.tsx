import { useEffect, useRef, useState } from 'react';
import {
  Barcode,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  apiRequest,
  downloadAuthenticatedFile,
  fileToBase64,
  formatDateId,
  formatRupiah,
} from '../lib/api';
import { exportLibraryReportPdf } from '../lib/pdfReports';
import {
  GENERATED_BOOK_COVERS,
  type Book,
  type Category,
  type Member,
  type Rack,
} from '../types';
import { BookCoverImage } from './BookCoverImage';
import { ConfirmDialog } from './ConfirmDialog';
import { MemberBarcodeCardModal } from './MemberBarcodeCardModal';

// ===========================
// MEMBERS MANAGEMENT + EXCEL IMPORT/EXPORT
// ===========================

export function MembersView({ token }: { token: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [excelFeedback, setExcelFeedback] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [barcodeMember, setBarcodeMember] = useState<Member | null>(null);

  const [memberCode, setMemberCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [birthDate, setBirthDate] = useState('2009-01-01');
  const [gender, setGender] = useState<'Laki-laki' | 'Perempuan'>('Laki-laki');
  const [submitting, setSubmitting] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    { type: 'update' } | { type: 'delete'; member: Member } | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadMembers = async (q = search) => {
    setLoading(true);
    try {
      const res = await apiRequest<{ members: Member[] }>(
        `/api/members${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`,
        { token },
      );
      setMembers(res.members);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data anggota.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => loadMembers(search), 150);
    return () => window.clearTimeout(timer);
  }, [token, search]);

  const openCreateForm = () => {
    setEditingMember(null);
    setMemberCode('');
    setName('');
    setEmail('');
    setPhone('');
    setAddress('');
    setBirthDate('2009-01-01');
    setGender('Laki-laki');
    setError(null);
    setFormOpen(true);
  };

  const openEditForm = (m: Member) => {
    setEditingMember(m);
    setMemberCode(m.member_code);
    setName(m.name);
    setEmail(m.email);
    setPhone(m.phone);
    setAddress(m.address);
    setBirthDate(m.birth_date);
    setGender(m.gender);
    setError(null);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (editingMember) {
      setConfirmAction({ type: 'update' });
      return;
    }
    setSubmitting(true);
    const cleanedCode = memberCode.trim().toUpperCase();
    try {
      await apiRequest('/api/members', {
        method: 'POST',
        token,
        body: {
          member_code: cleanedCode || undefined,
          name,
          email,
          phone,
          address,
          birth_date: birthDate,
          gender,
        },
      });
      setFormOpen(false);
      await loadMembers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data anggota.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (m: Member) => {
    setError(null);
    setConfirmAction({ type: 'delete', member: m });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    setError(null);
    try {
      if (confirmAction.type === 'update' && editingMember) {
        const cleanedCode = memberCode.trim().toUpperCase();
        await apiRequest(`/api/members/${editingMember.id}`, {
          method: 'PUT',
          token,
          body: {
            member_code: cleanedCode || editingMember.member_code,
            name,
            email,
            phone,
            address,
            birth_date: birthDate,
            gender,
          },
        });
        setFormOpen(false);
      } else if (confirmAction.type === 'delete') {
        await apiRequest(`/api/members/${confirmAction.member.id}`, { method: 'DELETE', token });
      }
      setConfirmAction(null);
      await loadMembers();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : confirmAction.type === 'delete'
            ? 'Gagal menghapus anggota.'
            : 'Gagal memperbarui data anggota.',
      );
      setConfirmAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleExportExcel = async () => {
    setError(null);
    try {
      await downloadAuthenticatedFile('/api/members/export-excel', token, 'data-anggota-perpustakaan.xlsx');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor Excel.');
    }
  };

  const handleExportPdf = async () => {
    setError(null);
    try {
      await exportLibraryReportPdf('members', token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor laporan PDF anggota.');
    }
  };

  const handleDownloadTemplate = async () => {
    setError(null);
    try {
      await downloadAuthenticatedFile('/api/members/template-excel', token, 'template-import-anggota.xlsx');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh template.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setExcelFeedback(null);
    setImporting(true);
    try {
      const fileBase64 = await fileToBase64(file);
      const res = await apiRequest<{ inserted: number; skipped: number; errors: string[] }>(
        '/api/members/import-excel',
        { method: 'POST', token, body: { fileBase64 } },
      );
      const summary = `Import selesai: ${res.inserted} anggota berhasil ditambahkan, ${res.skipped} baris dilewati.`;
      setExcelFeedback(
        res.errors.length > 0 ? `${summary} (${res.errors.slice(0, 3).join(' ')})` : summary,
      );
      await loadMembers();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor file Excel anggota.');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Data Anggota & Barcode Kartu</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Barcode anggota dapat dibuat otomatis atau diisi manual (mis. NIS/ID khusus). Mendukung import &amp; export Excel (.xlsx).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah Anggota
          </button>
        </div>
      </div>

      {/* Excel Import / Export Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Kelola data massal anggota melalui berkas Excel (.xlsx).</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
          >
            Template Excel
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {importing ? 'Mengimpor...' : 'Import Excel'}
          </button>
        </div>
      </div>

      {excelFeedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300">
          {excelFeedback}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama, kelas, telepon, atau kode barcode..."
          className="w-full pl-10 pr-4 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Memuat daftar anggota...</div>
        ) : members.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">Belum ada anggota terdaftar.</div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">Kode Barcode</th>
                <th className="py-3 px-4">Nama & Biodata</th>
                <th className="py-3 px-4">Kelas, Kontak & Alamat</th>
                <th className="py-3 px-4 text-right">Status Pinjaman</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {members.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                    {m.member_code}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{m.name}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {m.gender} · Lahir {formatDateId(m.birth_date)}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-300">
                    <div><span className="font-medium text-slate-800 dark:text-slate-200">{m.email}</span> · {m.phone}</div>
                    <div className="text-slate-500 dark:text-slate-400 truncate max-w-xs">{m.address}</div>
                  </td>
                  <td className="py-3 px-4 text-right text-xs tabular-nums">
                    <div className="text-slate-800 dark:text-slate-200">{m.active_loans_count ?? 0} aktif</div>
                    {(m.unpaid_fines_total ?? 0) > 0 && (
                      <div className="text-red-600 dark:text-red-400 font-mono">Denda {formatRupiah(m.unpaid_fines_total ?? 0)}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setBarcodeMember(m)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <Barcode className="w-3.5 h-3.5" />
                        Barcode
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditForm(m)}
                        className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                        aria-label="Edit anggota"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(m)}
                        className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                        aria-label="Hapus anggota"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Add/Edit Member Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingMember ? 'Ubah Data Anggota' : 'Tambah Anggota Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2 space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Kode Barcode Anggota (Manual / Opsional)
                    </label>
                    {!editingMember && memberCode && (
                      <button
                        type="button"
                        onClick={() => setMemberCode('')}
                        className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        Kosongkan (Otomatis)
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={memberCode}
                    onChange={(e) => setMemberCode(e.target.value.toUpperCase())}
                    placeholder={editingMember ? editingMember.member_code : 'Kosongkan untuk otomatis, atau ketik mis. NIS-2026-001'}
                    maxLength={40}
                    className="w-full px-3 py-2 text-sm font-mono uppercase bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Gunakan 3–40 karakter (huruf, angka, -, _, atau .). {editingMember ? 'Biarkan nilai lama jika tidak ingin mengubah barcode.' : 'Jika dikosongkan, sistem membuat kode LIB-YYYY-XXXX secara otomatis.'}
                  </p>
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Kelas</label>
                  <input
                    type="text"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Contoh: X IPA 1"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Nomor Telepon</label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Tanggal Lahir</label>
                  <input
                    type="date"
                    required
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Jenis Kelamin</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as 'Laki-laki' | 'Perempuan')}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="Laki-laki">Laki-laki</option>
                    <option value="Perempuan">Perempuan</option>
                  </select>
                </div>
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Alamat Lengkap</label>
                  <textarea
                    rows={2}
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Anggota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <MemberBarcodeCardModal member={barcodeMember} onClose={() => setBarcodeMember(null)} />

      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={confirmAction?.type === 'delete' ? 'Konfirmasi Hapus Anggota' : 'Konfirmasi Perubahan Data Anggota'}
        description={
          confirmAction?.type === 'delete'
            ? `Apakah Anda yakin ingin menghapus anggota "${confirmAction.member.name}" (${confirmAction.member.member_code})? Data akan dihapus dari database.`
            : `Simpan perubahan data untuk anggota "${name}" (${memberCode || editingMember?.member_code || ''})?`
        }
        confirmLabel={confirmAction?.type === 'delete' ? 'Ya, Hapus Anggota' : 'Ya, Perbarui Data'}
        variant={confirmAction?.type === 'delete' ? 'danger' : 'warning'}
        busy={confirmBusy}
        onConfirm={executeConfirmedAction}
        onCancel={() => !confirmBusy && setConfirmAction(null)}
      />
    </div>
  );
}

// ===========================
// BOOKS MANAGEMENT + EXCEL IMPORT/EXPORT
// ===========================

export function BooksView({ token }: { token: string }) {
  const [books, setBooks] = useState<Book[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [racks, setRacks] = useState<Rack[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [excelFeedback, setExcelFeedback] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [publisher, setPublisher] = useState('');
  const [isbn, setIsbn] = useState('');
  const [publishYear, setPublishYear] = useState(2025);
  const [coverUrl, setCoverUrl] = useState(GENERATED_BOOK_COVERS[0].url);
  const [categoryId, setCategoryId] = useState<number>(0);
  const [rackId, setRackId] = useState<number>(0);
  const [stockTotal, setStockTotal] = useState(5);
  const [submitting, setSubmitting] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    { type: 'update' } | { type: 'delete'; book: Book } | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [bRes, cRes, rRes] = await Promise.all([
        apiRequest<{ books: Book[] }>('/api/books', { token }),
        apiRequest<{ categories: Category[] }>('/api/categories', { token }),
        apiRequest<{ racks: Rack[] }>('/api/racks', { token }),
      ]);
      setBooks(bRes.books);
      setCategories(cRes.categories);
      setRacks(rRes.racks);
      if (cRes.categories[0] && categoryId === 0) setCategoryId(cRes.categories[0].id);
      if (rRes.racks[0] && rackId === 0) setRackId(rRes.racks[0].id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data buku.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [token]);

  const openCreate = () => {
    setEditingBook(null);
    setTitle('');
    setAuthor('');
    setPublisher('');
    setIsbn('');
    setPublishYear(2025);
    setCoverUrl(GENERATED_BOOK_COVERS[0].url);
    setCategoryId(categories[0]?.id ?? 0);
    setRackId(racks[0]?.id ?? 0);
    setStockTotal(5);
    setError(null);
    setFormOpen(true);
  };

  const openEdit = (b: Book) => {
    setEditingBook(b);
    setTitle(b.title);
    setAuthor(b.author);
    setPublisher(b.publisher);
    setIsbn(b.isbn);
    setPublishYear(b.publish_year);
    setCoverUrl(b.cover_url);
    setCategoryId(b.category_id);
    setRackId(b.rack_id);
    setStockTotal(b.stock_total);
    setError(null);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (editingBook) {
      setConfirmAction({ type: 'update' });
      return;
    }
    setSubmitting(true);
    try {
      const body = {
        title,
        author,
        publisher,
        isbn,
        publish_year: Number(publishYear),
        cover_url: coverUrl,
        category_id: Number(categoryId),
        rack_id: Number(rackId),
        stock_total: Number(stockTotal),
      };
      await apiRequest('/api/books', { method: 'POST', token, body });
      setFormOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan buku.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (b: Book) => {
    setError(null);
    setConfirmAction({ type: 'delete', book: b });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    setError(null);
    try {
      if (confirmAction.type === 'update' && editingBook) {
        const body = {
          title,
          author,
          publisher,
          isbn,
          publish_year: Number(publishYear),
          cover_url: coverUrl,
          category_id: Number(categoryId),
          rack_id: Number(rackId),
          stock_total: Number(stockTotal),
        };
        await apiRequest(`/api/books/${editingBook.id}`, { method: 'PUT', token, body });
        setFormOpen(false);
      } else if (confirmAction.type === 'delete') {
        await apiRequest(`/api/books/${confirmAction.book.id}`, { method: 'DELETE', token });
      }
      setConfirmAction(null);
      await loadAll();
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : confirmAction.type === 'delete'
            ? 'Gagal menghapus buku.'
            : 'Gagal memperbarui buku.',
      );
      setConfirmAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleExportExcel = async () => {
    setError(null);
    try {
      await downloadAuthenticatedFile('/api/books/export-excel', token, 'data-buku-perpustakaan.xlsx');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor Excel buku.');
    }
  };

  const handleExportPdf = async () => {
    setError(null);
    try {
      await exportLibraryReportPdf('books', token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor laporan PDF buku.');
    }
  };

  const handleDownloadTemplate = async () => {
    setError(null);
    try {
      await downloadAuthenticatedFile('/api/books/template-excel', token, 'template-import-buku.xlsx');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengunduh template buku.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setExcelFeedback(null);
    setImporting(true);
    try {
      const fileBase64 = await fileToBase64(file);
      const res = await apiRequest<{ inserted: number; skipped: number; errors: string[] }>(
        '/api/books/import-excel',
        { method: 'POST', token, body: { fileBase64 } },
      );
      const summary = `Import selesai: ${res.inserted} judul buku ditambahkan, ${res.skipped} baris dilewati.`;
      setExcelFeedback(
        res.errors.length > 0 ? `${summary} (${res.errors.slice(0, 3).join(' ')})` : summary,
      );
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor file Excel buku.');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const filteredBooks = search.trim()
    ? books.filter((b) => {
        const q = search.toLowerCase();
        return (
          b.title.toLowerCase().includes(q) ||
          b.author.toLowerCase().includes(q) ||
          b.isbn.toLowerCase().includes(q)
        );
      })
    : books;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Manajemen Koleksi Buku</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Kelola judul buku, sampul, ISBN, kategori, lokasi rak, stok, serta import & export Excel (.xlsx).
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Tambah Buku
        </button>
      </div>

      {/* Excel Import / Export Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <FileSpreadsheet className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>Import / Export katalog buku melalui berkas Excel (.xlsx). Kategori & rak baru otomatis dibuat jika belum ada.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
          >
            Template Excel
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            {importing ? 'Mengimpor...' : 'Import Excel'}
          </button>
        </div>
      </div>

      {excelFeedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300">
          {excelFeedback}
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari judul, pengarang, atau ISBN..."
          className="w-full pl-10 pr-4 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Memuat data buku...</div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">Buku</th>
                <th className="py-3 px-4">ISBN & Tahun</th>
                <th className="py-3 px-4">Kategori & Rak</th>
                <th className="py-3 px-4 text-right">Stok</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {filteredBooks.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-14 rounded overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                        <BookCoverImage src={b.cover_url} alt={b.title} title={b.title} className="w-full h-full" />
                      </div>
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{b.title}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {b.author} · {b.publisher}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <div className="font-mono text-slate-700 dark:text-slate-300">{b.isbn}</div>
                    <div className="text-slate-500 dark:text-slate-400 tabular-nums">Tahun {b.publish_year}</div>
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <div className="text-slate-900 dark:text-slate-100 font-medium">{b.category_name}</div>
                    <div className="font-mono text-slate-500 dark:text-slate-400">{b.rack_code} · {b.rack_name}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{b.stock_available}</span> / {b.stock_total}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(b)}
                        className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                        aria-label="Edit buku"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(b)}
                        className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                        aria-label="Hapus buku"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingBook ? 'Ubah Data Buku' : 'Tambah Buku Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Judul Buku</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Pengarang</label>
                  <input
                    type="text"
                    required
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Penerbit</label>
                  <input
                    type="text"
                    required
                    value={publisher}
                    onChange={(e) => setPublisher(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">ISBN</label>
                  <input
                    type="text"
                    required
                    value={isbn}
                    onChange={(e) => setIsbn(e.target.value)}
                    placeholder="978-602-..."
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Tahun Terbit</label>
                  <input
                    type="number"
                    required
                    min={1900}
                    max={2100}
                    value={publishYear}
                    onChange={(e) => setPublishYear(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Kategori</label>
                  <select
                    required
                    value={categoryId}
                    onChange={(e) => setCategoryId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Rak Buku</label>
                  <select
                    required
                    value={rackId}
                    onChange={(e) => setRackId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  >
                    {racks.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.code} — {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Jumlah Stok Total</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={stockTotal}
                    onChange={(e) => setStockTotal(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">URL Sampul Buku (Opsional)</label>
                  <input
                    type="text"
                    value={coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                    placeholder="https://... atau pilih preset di bawah"
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2 space-y-1.5">
                  <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">Pilih Sampul Cepat</span>
                  <div className="flex flex-wrap gap-2">
                    {GENERATED_BOOK_COVERS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => setCoverUrl(preset.url)}
                        className={`px-2.5 py-1.5 text-xs rounded-lg border transition-colors ${
                          coverUrl === preset.url
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  {submitting ? 'Menyimpan...' : 'Simpan Buku'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={confirmAction?.type === 'delete' ? 'Konfirmasi Hapus Buku' : 'Konfirmasi Perubahan Data Buku'}
        description={
          confirmAction?.type === 'delete'
            ? `Apakah Anda yakin ingin menghapus buku "${confirmAction.book.title}" (ISBN ${confirmAction.book.isbn})? Data akan dihapus dari database.`
            : `Simpan perubahan data untuk buku "${title}" (ISBN ${isbn})?`
        }
        confirmLabel={confirmAction?.type === 'delete' ? 'Ya, Hapus Buku' : 'Ya, Perbarui Buku'}
        variant={confirmAction?.type === 'delete' ? 'danger' : 'warning'}
        busy={confirmBusy}
        onConfirm={executeConfirmedAction}
        onCancel={() => !confirmBusy && setConfirmAction(null)}
      />
    </div>
  );
}

// ===========================
// CATEGORIES & RACKS CRUD
// ===========================

export function CategoriesAndRacksView({ token }: { token: string }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [racks, setRacks] = useState<Rack[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [editingCatId, setEditingCatId] = useState<number | null>(null);

  const [rackCode, setRackCode] = useState('');
  const [rackName, setRackName] = useState('');
  const [rackLoc, setRackLoc] = useState('');
  const [editingRackId, setEditingRackId] = useState<number | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'update_cat' }
    | { type: 'delete_cat'; cat: Category }
    | { type: 'update_rack' }
    | { type: 'delete_rack'; rack: Rack }
    | null
  >(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const loadData = async () => {
    try {
      const [cRes, rRes] = await Promise.all([
        apiRequest<{ categories: Category[] }>('/api/categories', { token }),
        apiRequest<{ racks: Rack[] }>('/api/racks', { token }),
      ]);
      setCategories(cRes.categories);
      setRacks(rRes.racks);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat kategori dan rak.');
    }
  };

  useEffect(() => {
    loadData();
  }, [token]);

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (editingCatId) {
      setConfirmAction({ type: 'update_cat' });
      return;
    }
    try {
      await apiRequest('/api/categories', {
        method: 'POST',
        token,
        body: { name: catName, description: catDesc },
      });
      setCatName('');
      setCatDesc('');
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kategori.');
    }
  };

  const handleDeleteCategory = (cat: Category) => {
    setError(null);
    setConfirmAction({ type: 'delete_cat', cat });
  };

  const handleSaveRack = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (editingRackId) {
      setConfirmAction({ type: 'update_rack' });
      return;
    }
    try {
      await apiRequest('/api/racks', {
        method: 'POST',
        token,
        body: { code: rackCode, name: rackName, location: rackLoc },
      });
      setRackCode('');
      setRackName('');
      setRackLoc('');
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan rak.');
    }
  };

  const handleDeleteRack = (rack: Rack) => {
    setError(null);
    setConfirmAction({ type: 'delete_rack', rack });
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    setError(null);
    try {
      if (confirmAction.type === 'update_cat' && editingCatId) {
        await apiRequest(`/api/categories/${editingCatId}`, {
          method: 'PUT',
          token,
          body: { name: catName, description: catDesc },
        });
        setCatName('');
        setCatDesc('');
        setEditingCatId(null);
      } else if (confirmAction.type === 'delete_cat') {
        await apiRequest(`/api/categories/${confirmAction.cat.id}`, { method: 'DELETE', token });
      } else if (confirmAction.type === 'update_rack' && editingRackId) {
        await apiRequest(`/api/racks/${editingRackId}`, {
          method: 'PUT',
          token,
          body: { code: rackCode, name: rackName, location: rackLoc },
        });
        setRackCode('');
        setRackName('');
        setRackLoc('');
        setEditingRackId(null);
      } else if (confirmAction.type === 'delete_rack') {
        await apiRequest(`/api/racks/${confirmAction.rack.id}`, { method: 'DELETE', token });
      }
      setConfirmAction(null);
      await loadData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memproses perubahan kategori/rak.');
      setConfirmAction(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Kategori & Rak Buku</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Pengelolaan terpisah untuk klasifikasi kategori buku dan kode lokasi rak penyimpanan.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Kategori Buku</h3>
          <form onSubmit={handleSaveCategory} className="space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <input
              type="text"
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nama kategori (misal: Sains & Matematika)"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                placeholder="Deskripsi singkat (opsional)"
                className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
              >
                {editingCatId ? 'Perbarui' : 'Tambah'}
              </button>
              {editingCatId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingCatId(null);
                    setCatName('');
                    setCatDesc('');
                  }}
                  className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg"
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {categories.map((cat) => (
              <div key={cat.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {cat.name}{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                      ({cat.book_count ?? 0} judul)
                    </span>
                  </p>
                  {cat.description && <p className="text-xs text-slate-500 dark:text-slate-400">{cat.description}</p>}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCatId(cat.id);
                      setCatName(cat.name);
                      setCatDesc(cat.description);
                    }}
                    className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                    aria-label="Edit kategori"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(cat)}
                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                    aria-label="Hapus kategori"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Rak Buku</h3>
          <form onSubmit={handleSaveRack} className="space-y-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={rackCode}
                onChange={(e) => setRackCode(e.target.value)}
                placeholder="Kode (R-D1)"
                className="px-3 py-2 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <input
                type="text"
                required
                value={rackName}
                onChange={(e) => setRackName(e.target.value)}
                placeholder="Nama rak"
                className="col-span-2 px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={rackLoc}
                onChange={(e) => setRackLoc(e.target.value)}
                placeholder="Lokasi ruangan (misal: Lantai 1 · Sayap Timur)"
                className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
              >
                {editingRackId ? 'Perbarui' : 'Tambah'}
              </button>
              {editingRackId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingRackId(null);
                    setRackCode('');
                    setRackName('');
                    setRackLoc('');
                  }}
                  className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg"
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {racks.map((rack) => (
              <div key={rack.id} className="py-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <span className="font-mono text-blue-700 dark:text-blue-400">{rack.code}</span> · {rack.name}{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                      ({rack.book_count ?? 0} judul)
                    </span>
                  </p>
                  {rack.location && <p className="text-xs text-slate-500 dark:text-slate-400">{rack.location}</p>}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRackId(rack.id);
                      setRackCode(rack.code);
                      setRackName(rack.name);
                      setRackLoc(rack.location);
                    }}
                    className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                    aria-label="Edit rak"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteRack(rack)}
                    className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg"
                    aria-label="Hapus rak"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        title={
          confirmAction?.type === 'delete_cat'
            ? 'Konfirmasi Hapus Kategori'
            : confirmAction?.type === 'delete_rack'
              ? 'Konfirmasi Hapus Rak'
              : confirmAction?.type === 'update_cat'
                ? 'Konfirmasi Perubahan Kategori'
                : 'Konfirmasi Perubahan Rak'
        }
        description={
          confirmAction?.type === 'delete_cat'
            ? `Apakah Anda yakin ingin menghapus kategori "${confirmAction.cat.name}"?`
            : confirmAction?.type === 'delete_rack'
              ? `Apakah Anda yakin ingin menghapus rak "${confirmAction.rack.code} — ${confirmAction.rack.name}"?`
              : confirmAction?.type === 'update_cat'
                ? `Simpan perubahan pada kategori "${catName}"?`
                : `Simpan perubahan pada rak "${rackCode} — ${rackName}"?`
        }
        confirmLabel={
          confirmAction?.type === 'delete_cat' || confirmAction?.type === 'delete_rack'
            ? 'Ya, Hapus'
            : 'Ya, Perbarui'
        }
        variant={
          confirmAction?.type === 'delete_cat' || confirmAction?.type === 'delete_rack'
            ? 'danger'
            : 'warning'
        }
        busy={confirmBusy}
        onConfirm={executeConfirmedAction}
        onCancel={() => !confirmBusy && setConfirmAction(null)}
      />
    </div>
  );
}
