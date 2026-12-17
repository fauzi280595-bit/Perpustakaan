import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  ScanBarcode,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile, formatDateId } from '../lib/api';
import { exportLibraryReportPdf } from '../lib/pdfReports';
import {
  VISIT_PURPOSES,
  type LibraryVisit,
  type Member,
  type VisitPurpose,
  type VisitsListResponse,
} from '../types';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { ConfirmDialog } from './ConfirmDialog';

interface VisitsViewProps {
  token: string;
}

export function VisitsView({ token }: VisitsViewProps) {
  const [visits, setVisits] = useState<LibraryVisit[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [summary, setSummary] = useState({
    todayVisitsCount: 0,
    totalAll: 0,
    purposeBreakdown: [] as Array<{ purpose: string; count: number }>,
  });
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<'today' | '7d' | '30d' | 'all'>('all');
  const [purposeFilter, setPurposeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Check-in Form state
  const [visitorMode, setVisitorMode] = useState<'member' | 'guest'>('member');
  const [selectedMemberId, setSelectedMemberId] = useState<number | null>(null);
  const [quickScanCode, setQuickScanCode] = useState('');
  const quickScanInputRef = useRef<HTMLInputElement | null>(null);
  const [memberSearch, setMemberSearch] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestIdentifier, setGuestIdentifier] = useState('');
  const [purpose, setPurpose] = useState<VisitPurpose>('Membaca di Tempat');
  const [notes, setNotes] = useState('');

  const [scannerOpen, setScannerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [pdfExporting, setPdfExporting] = useState(false);
  const [pendingDeleteVisit, setPendingDeleteVisit] = useState<LibraryVisit | null>(null);
  const [deletingVisit, setDeletingVisit] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadVisitsAndMembers = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('period', period);
      if (purposeFilter !== 'all') params.set('purpose', purposeFilter);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());

      const [visitsRes, membersRes] = await Promise.all([
        apiRequest<VisitsListResponse>(`/api/visits?${params.toString()}`, { token }),
        apiRequest<{ members: Member[] }>('/api/members', { token }),
      ]);
      setVisits(visitsRes.visits);
      setSummary(visitsRes.summary);
      setMembers(membersRes.members);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat data kunjungan perpustakaan.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(loadVisitsAndMembers, 140);
    return () => window.clearTimeout(timer);
  }, [token, period, purposeFilter, searchQuery]);

  const recordMemberVisitByCode = async (rawCode: string, refocusQuickScan = false) => {
    const cleanedCode = rawCode.trim().toUpperCase();
    if (!cleanedCode) return;

    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ visit: LibraryVisit }>('/api/visits', {
        method: 'POST',
        token,
        body: {
          member_code: cleanedCode,
          purpose,
          notes: notes.trim(),
        },
      });
      setVisitorMode('member');
      setSelectedMemberId(null);
      setQuickScanCode('');
      setNotes('');
      setFeedback({
        type: 'success',
        text: `Kunjungan ${res.visit.visit_code} (${res.visit.visitor_name} · ${res.visit.purpose}) berhasil dicatat otomatis.`,
      });
      await loadVisitsAndMembers();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : `Barcode "${cleanedCode}" tidak ditemukan atau gagal dicatat.`,
      });
    } finally {
      setSubmitting(false);
      if (refocusQuickScan) {
        window.setTimeout(() => quickScanInputRef.current?.focus(), 40);
      }
    }
  };

  const handleBarcodeDetected = async (code: string) => {
    await recordMemberVisitByCode(code, false);
  };

  const handleCheckInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (visitorMode === 'member' && quickScanCode.trim()) {
      await recordMemberVisitByCode(quickScanCode, true);
      return;
    }

    if (visitorMode === 'member' && !selectedMemberId) {
      setFeedback({ type: 'error', text: 'Pindai barcode anggota atau pilih anggota terdaftar terlebih dahulu.' });
      return;
    }
    if (visitorMode === 'guest' && guestName.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Masukkan nama lengkap pengunjung minimal 2 karakter.' });
      return;
    }

    setSubmitting(true);
    try {
      const payload =
        visitorMode === 'member'
          ? { member_id: selectedMemberId, purpose, notes }
          : { visitor_name: guestName.trim(), visitor_identifier: guestIdentifier.trim(), purpose, notes };

      const res = await apiRequest<{ visit: LibraryVisit }>('/api/visits', {
        method: 'POST',
        token,
        body: payload,
      });

      setFeedback({
        type: 'success',
        text: `Kunjungan ${res.visit.visit_code} (${res.visit.visitor_name} · ${res.visit.purpose}) berhasil dicatat.`,
      });
      setSelectedMemberId(null);
      setQuickScanCode('');
      setGuestName('');
      setGuestIdentifier('');
      setNotes('');
      await loadVisitsAndMembers();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat kunjungan.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteVisit = (visit: LibraryVisit) => {
    setFeedback(null);
    setPendingDeleteVisit(visit);
  };

  const confirmDeleteVisit = async () => {
    if (!pendingDeleteVisit) return;
    setDeletingVisit(true);
    setFeedback(null);
    try {
      await apiRequest(`/api/visits/${pendingDeleteVisit.id}`, { method: 'DELETE', token });
      setFeedback({ type: 'success', text: `Catatan kunjungan ${pendingDeleteVisit.visit_code} dihapus.` });
      setPendingDeleteVisit(null);
      await loadVisitsAndMembers();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus catatan kunjungan.',
      });
      setPendingDeleteVisit(null);
    } finally {
      setDeletingVisit(false);
    }
  };

  const handleExportPdf = async () => {
    setPdfExporting(true);
    setFeedback(null);
    try {
      await exportLibraryReportPdf('visits', token);
      setFeedback({ type: 'success', text: 'Laporan Kunjungan Perpustakaan (PDF) berhasil diunduh.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengekspor PDF kunjungan.',
      });
    } finally {
      setPdfExporting(false);
    }
  };

  const handleExportExcel = async () => {
    setFeedback(null);
    try {
      await downloadAuthenticatedFile('/api/visits/export-excel', token, 'data-kunjungan-perpustakaan.xlsx');
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengekspor Excel kunjungan.',
      });
    }
  };

  const filteredMembers = members.filter((m) => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.member_code.toLowerCase().includes(q) ||
      m.email.toLowerCase().includes(q)
    );
  });

  const selectedMember = members.find((m) => m.id === selectedMemberId) ?? null;
  const topPurpose = summary.purposeBreakdown[0];
  const maxPurposeCount = Math.max(1, ...summary.purposeBreakdown.map((p) => p.count));

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Buku Tamu &amp; Kunjungan Perpustakaan
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Catat kunjungan anggota maupun tamu umum beserta tujuan aktivitas (membaca, meminjam, mengembalikan, belajar, dan lainnya).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            disabled={pdfExporting}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            {pdfExporting ? 'Membuat PDF...' : 'Laporan Kunjungan (PDF)'}
          </button>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <ScanBarcode className="w-4 h-4" />
            Scan Barcode Anggota
          </button>
        </div>
      </div>

      {/* 3 Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Kunjungan Hari Ini</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
            {summary.todayVisitsCount}
          </p>
          <p className="text-xs text-blue-700 dark:text-blue-400 mt-1">Tercatat hari ini</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Riwayat Kunjungan</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
            {summary.totalAll}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Seluruh catatan kunjungan</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Tujuan Terbanyak</p>
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1.5 truncate">
            {topPurpose ? topPurpose.purpose : '-'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {topPurpose ? `${topPurpose.count} kunjungan` : 'Belum ada data'}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Check-In Form + Purpose Breakdown */}
        <div className="xl:col-span-4 space-y-6">
          <form
            onSubmit={handleCheckInSubmit}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Catat Kunjungan Perpustakaan
              </h3>
              <UserPlus className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setVisitorMode('member')}
                className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  visitorMode === 'member'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Anggota Terdaftar
              </button>
              <button
                type="button"
                onClick={() => setVisitorMode('guest')}
                className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  visitorMode === 'guest'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Tamu / Non-Anggota
              </button>
            </div>

            {visitorMode === 'member' ? (
              <div className="space-y-3">
                <div className="p-3 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/70 rounded-lg space-y-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-blue-900 dark:text-blue-200">
                    <ScanBarcode className="w-3.5 h-3.5" />
                    Scan Cepat Barcode (Otomatis Tercatat)
                  </label>
                  <input
                    ref={quickScanInputRef}
                    type="text"
                    value={quickScanCode}
                    onChange={(e) => setQuickScanCode(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        if (quickScanCode.trim() && !submitting) {
                          void recordMemberVisitByCode(quickScanCode, true);
                        }
                      }
                    }}
                    placeholder="Scan barcode atau ketik kode lalu Enter..."
                    className="w-full px-3 py-2 text-sm font-mono uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-blue-300 dark:border-blue-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Saat alat scanner membaca kartu atau menekan Enter, kunjungan langsung tersimpan sesuai tujuan terpilih.
                  </p>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Atau cari manual nama / kode anggota..."
                    className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <select
                  value={selectedMemberId ?? ''}
                  onChange={(e) => setSelectedMemberId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="">-- Pilih Anggota ({filteredMembers.length}) --</option>
                  {filteredMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.member_code} — {m.name}
                    </option>
                  ))}
                </select>
                {selectedMember && (
                  <div className="p-3 bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-lg text-xs">
                    <p className="font-semibold text-blue-900 dark:text-blue-200">{selectedMember.name}</p>
                    <p className="font-mono text-blue-700 dark:text-blue-400 mt-0.5">
                      {selectedMember.member_code} · {selectedMember.gender}
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Nama Lengkap Pengunjung
                  </label>
                  <input
                    type="text"
                    required
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Contoh: Rama Aditya"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                    Kelas / Jabatan / Asal Instansi
                  </label>
                  <input
                    type="text"
                    value={guestIdentifier}
                    onChange={(e) => setGuestIdentifier(e.target.value)}
                    placeholder="Contoh: Kelas XI IPA 2 / Guru / Tamu"
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
                Tujuan Kunjungan
              </label>
              <div className="grid grid-cols-1 gap-1.5">
                {VISIT_PURPOSES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPurpose(p)}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors ${
                      purpose === p
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                Catatan Tambahan (Opsional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Misal: Ruang baca lantai 1, tugas biologi..."
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors"
            >
              {submitting ? 'Menyimpan...' : 'Catat Kunjungan'}
            </button>
          </form>

          {/* Purpose Breakdown Card */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Rekap Berdasarkan Tujuan
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Distribusi aktivitas pengunjung perpustakaan.
              </p>
            </div>
            {summary.purposeBreakdown.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada data kunjungan.</p>
            ) : (
              <div className="space-y-2.5">
                {summary.purposeBreakdown.map((item) => {
                  const widthPct = Math.round((item.count / maxPurposeCount) * 100);
                  return (
                    <div key={item.purpose} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-700 dark:text-slate-300 truncate">{item.purpose}</span>
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {item.count}
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-700 rounded-full"
                          style={{ width: `${Math.max(widthPct, 6)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Visits Log Table */}
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(
                  [
                    { key: 'all', label: 'Semua' },
                    { key: 'today', label: 'Hari Ini' },
                    { key: '7d', label: '7 Hari' },
                    { key: '30d', label: '30 Hari' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setPeriod(tab.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      period === tab.key
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={purposeFilter}
                  onChange={(e) => setPurposeFilter(e.target.value)}
                  aria-label="Filter tujuan kunjungan"
                  className="px-3 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  <option value="all">Semua Tujuan</option>
                  {VISIT_PURPOSES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kode kunjungan, nama pengunjung, kode anggota, atau catatan..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">Kode &amp; Waktu</th>
                  <th className="py-3 px-4">Pengunjung</th>
                  <th className="py-3 px-4">Tujuan</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={4} className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      Memuat daftar kunjungan perpustakaan...
                    </td>
                  </tr>
                ) : visits.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                      Belum ada catatan kunjungan untuk filter yang dipilih.
                    </td>
                  </tr>
                ) : (
                  visits.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                          {v.visit_code}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {formatDateId(v.visit_date)} · {(v.check_in_at || '').slice(11, 16) || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{v.visitor_name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{v.visitor_identifier}</span> · {v.visitor_type}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100">{v.purpose}</div>
                        {v.notes && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-xs truncate">
                            {v.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleDeleteVisit(v)}
                          aria-label="Hapus catatan kunjungan"
                          className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
        sampleMembers={members}
        title="Scan Barcode Anggota — Alat Scanner (Kunjungan)"
        description="Arahkan alat barcode scanner ke kartu anggota atau ketik kode lalu tekan Enter. Data kunjungan akan otomatis langsung tercatat sesuai tujuan yang dipilih."
        submitLabel="Catat Otomatis"
      />

      <ConfirmDialog
        isOpen={Boolean(pendingDeleteVisit)}
        title="Konfirmasi Hapus Catatan Kunjungan"
        description={
          pendingDeleteVisit
            ? `Apakah Anda yakin ingin menghapus log kunjungan ${pendingDeleteVisit.visit_code} (${pendingDeleteVisit.visitor_name})?`
            : ''
        }
        confirmLabel="Ya, Hapus Kunjungan"
        variant="danger"
        busy={deletingVisit}
        onConfirm={confirmDeleteVisit}
        onCancel={() => !deletingVisit && setPendingDeleteVisit(null)}
      />
    </div>
  );
}
