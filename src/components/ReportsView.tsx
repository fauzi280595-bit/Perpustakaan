import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BookCopy,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile, formatDateId, formatRupiah } from '../lib/api';
import {
  generateBooksPdf,
  generateFinesPdf,
  generateLoansPeriodPdf,
  generateMembersPdf,
  generateVisitsPeriodPdf,
} from '../lib/pdfReports';
import type {
  Book,
  Category,
  FineReportData,
  LibrarySettings,
  LoanReportData,
  Member,
  Rack,
  VisitReportData,
} from '../types';

type ReportTab = 'loans' | 'fines' | 'members' | 'visits' | 'books';

const MONTH_OPTIONS = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
];

interface ReportsViewProps {
  token: string;
}

export function ReportsView({ token }: ReportsViewProps) {
  const currentNow = useMemo(() => new Date(), []);
  const [activeReport, setActiveReport] = useState<ReportTab>('loans');
  const [libraryName, setLibraryName] = useState('Perpustakaan Digital Sekolah');
  const [exporting, setExporting] = useState<'pdf' | 'excel' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Loans state
  const [loanMode, setLoanMode] = useState<'daily' | 'monthly'>('daily');
  const [loanYear, setLoanYear] = useState<number>(currentNow.getFullYear());
  const [loanMonth, setLoanMonth] = useState<number>(currentNow.getMonth() + 1);
  const [loanDateFilter, setLoanDateFilter] = useState<string>('');
  const [loanReport, setLoanReport] = useState<LoanReportData | null>(null);
  const [loanLoading, setLoanLoading] = useState(false);

  // Fines state
  const [fineStatus, setFineStatus] = useState<'all' | 'Di Denda' | 'Lunas'>('all');
  const [fineYear, setFineYear] = useState<string>('all');
  const [fineMonth, setFineMonth] = useState<string>('all');
  const [fineReport, setFineReport] = useState<FineReportData | null>(null);
  const [fineLoading, setFineLoading] = useState(false);

  // Members state
  const [members, setMembers] = useState<Member[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberGenderFilter, setMemberGenderFilter] = useState<'all' | 'Laki-laki' | 'Perempuan'>('all');
  const [memberStatusFilter, setMemberStatusFilter] = useState<'all' | 'borrowing' | 'fined'>('all');

  // Visits state
  const [visitMode, setVisitMode] = useState<'daily' | 'monthly'>('daily');
  const [visitYear, setVisitYear] = useState<number>(currentNow.getFullYear());
  const [visitMonth, setVisitMonth] = useState<number>(currentNow.getMonth() + 1);
  const [visitDateFilter, setVisitDateFilter] = useState<string>('');
  const [visitReport, setVisitReport] = useState<VisitReportData | null>(null);
  const [visitLoading, setVisitLoading] = useState(false);

  // Books state
  const [books, setBooks] = useState<Book[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [racks, setRacks] = useState<Rack[]>([]);
  const [booksLoading, setBooksLoading] = useState(false);
  const [bookSearch, setBookSearch] = useState('');
  const [bookCategoryFilter, setBookCategoryFilter] = useState<string>('all');
  const [bookRackFilter, setBookRackFilter] = useState<string>('all');
  const [bookAvailFilter, setBookAvailFilter] = useState<'all' | 'available' | 'empty'>('all');

  useEffect(() => {
    apiRequest<LibrarySettings>('/api/settings', { token })
      .then((res) => {
        if (res.library_name) setLibraryName(res.library_name);
      })
      .catch(() => {});
  }, [token]);

  const loadLoansReport = async () => {
    setLoanLoading(true);
    try {
      const qs = new URLSearchParams({
        mode: loanMode,
        year: String(loanYear),
        month: String(loanMonth),
      });
      if (loanMode === 'daily' && loanDateFilter) {
        qs.set('date', loanDateFilter);
      }
      const res = await apiRequest<LoanReportData>(`/api/reports/loans?${qs.toString()}`, { token });
      setLoanReport(res);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat laporan peminjaman.',
      });
    } finally {
      setLoanLoading(false);
    }
  };

  const loadFinesReport = async () => {
    setFineLoading(true);
    try {
      const qs = new URLSearchParams({
        status: fineStatus,
        year: fineYear,
        month: fineYear === 'all' ? 'all' : fineMonth,
      });
      const res = await apiRequest<FineReportData>(`/api/reports/fines?${qs.toString()}`, { token });
      setFineReport(res);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat laporan denda.',
      });
    } finally {
      setFineLoading(false);
    }
  };

  const loadMembersReport = async () => {
    setMembersLoading(true);
    try {
      const res = await apiRequest<{ members: Member[] }>('/api/members', { token });
      setMembers(res.members);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat laporan data anggota.',
      });
    } finally {
      setMembersLoading(false);
    }
  };

  const loadVisitsReport = async () => {
    setVisitLoading(true);
    try {
      const qs = new URLSearchParams({
        mode: visitMode,
        year: String(visitYear),
        month: String(visitMonth),
      });
      if (visitMode === 'daily' && visitDateFilter) {
        qs.set('date', visitDateFilter);
      }
      const res = await apiRequest<VisitReportData>(`/api/reports/visits?${qs.toString()}`, { token });
      setVisitReport(res);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat laporan kunjungan.',
      });
    } finally {
      setVisitLoading(false);
    }
  };

  const loadBooksReport = async () => {
    setBooksLoading(true);
    try {
      const [booksRes, catsRes, racksRes] = await Promise.all([
        apiRequest<{ books: Book[] }>('/api/books', { token }),
        apiRequest<{ categories: Category[] }>('/api/categories', { token }),
        apiRequest<{ racks: Rack[] }>('/api/racks', { token }),
      ]);
      setBooks(booksRes.books);
      setCategories(catsRes.categories);
      setRacks(racksRes.racks);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat laporan data buku.',
      });
    } finally {
      setBooksLoading(false);
    }
  };

  useEffect(() => {
    if (activeReport === 'loans') loadLoansReport();
  }, [activeReport, token, loanMode, loanYear, loanMonth, loanDateFilter]);

  useEffect(() => {
    if (activeReport === 'fines') loadFinesReport();
  }, [activeReport, token, fineStatus, fineYear, fineMonth]);

  useEffect(() => {
    if (activeReport === 'members') loadMembersReport();
  }, [activeReport, token]);

  useEffect(() => {
    if (activeReport === 'visits') loadVisitsReport();
  }, [activeReport, token, visitMode, visitYear, visitMonth, visitDateFilter]);

  useEffect(() => {
    if (activeReport === 'books') loadBooksReport();
  }, [activeReport, token]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      if (memberGenderFilter !== 'all' && m.gender !== memberGenderFilter) return false;
      if (memberStatusFilter === 'borrowing' && (m.active_loans_count ?? 0) <= 0) return false;
      if (memberStatusFilter === 'fined' && (m.unpaid_fines_total ?? 0) <= 0) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.member_code.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.phone.toLowerCase().includes(q)
      );
    });
  }, [members, memberSearch, memberGenderFilter, memberStatusFilter]);

  const memberSummary = useMemo(() => {
    return {
      total: filteredMembers.length,
      male: filteredMembers.filter((m) => m.gender === 'Laki-laki').length,
      female: filteredMembers.filter((m) => m.gender === 'Perempuan').length,
      activeBorrowers: filteredMembers.filter((m) => (m.active_loans_count ?? 0) > 0).length,
      totalUnpaidFines: filteredMembers.reduce((acc, m) => acc + (m.unpaid_fines_total ?? 0), 0),
    };
  }, [filteredMembers]);

  const filteredBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    return books.filter((b) => {
      if (bookCategoryFilter !== 'all' && String(b.category_id) !== bookCategoryFilter) return false;
      if (bookRackFilter !== 'all' && String(b.rack_id) !== bookRackFilter) return false;
      if (bookAvailFilter === 'available' && b.stock_available <= 0) return false;
      if (bookAvailFilter === 'empty' && b.stock_available > 0) return false;
      if (!q) return true;
      return (
        b.title.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.publisher.toLowerCase().includes(q) ||
        b.isbn.toLowerCase().includes(q)
      );
    });
  }, [books, bookSearch, bookCategoryFilter, bookRackFilter, bookAvailFilter]);

  const bookSummary = useMemo(() => {
    const totalStock = filteredBooks.reduce((acc, b) => acc + b.stock_total, 0);
    const availableStock = filteredBooks.reduce((acc, b) => acc + b.stock_available, 0);
    return {
      titles: filteredBooks.length,
      totalStock,
      availableStock,
      borrowedStock: Math.max(0, totalStock - availableStock),
    };
  }, [filteredBooks]);

  const loanPeriodLabel = useMemo(() => {
    if (loanMode === 'daily') {
      if (loanDateFilter) return formatDateId(loanDateFilter);
      const mName = MONTH_OPTIONS.find((m) => m.value === loanMonth)?.label ?? '';
      return `${mName} ${loanYear}`;
    }
    return `Tahun ${loanYear}`;
  }, [loanMode, loanYear, loanMonth, loanDateFilter]);

  const visitPeriodLabel = useMemo(() => {
    if (visitMode === 'daily') {
      if (visitDateFilter) return formatDateId(visitDateFilter);
      const mName = MONTH_OPTIONS.find((m) => m.value === visitMonth)?.label ?? '';
      return `${mName} ${visitYear}`;
    }
    return `Tahun ${visitYear}`;
  }, [visitMode, visitYear, visitMonth, visitDateFilter]);

  const finePeriodLabel = useMemo(() => {
    const statusText = fineStatus === 'all' ? 'Semua Status' : fineStatus === 'Di Denda' ? 'Belum Lunas' : 'Lunas';
    if (fineYear === 'all') return `${statusText} · Semua Periode`;
    if (fineMonth === 'all') return `${statusText} · Tahun ${fineYear}`;
    const mName = MONTH_OPTIONS.find((m) => String(m.value) === fineMonth)?.label ?? '';
    return `${statusText} · ${mName} ${fineYear}`;
  }, [fineStatus, fineYear, fineMonth]);

  const handleRefresh = () => {
    setFeedback(null);
    if (activeReport === 'loans') loadLoansReport();
    else if (activeReport === 'fines') loadFinesReport();
    else if (activeReport === 'members') loadMembersReport();
    else if (activeReport === 'visits') loadVisitsReport();
    else loadBooksReport();
  };

  const handleExportPdf = () => {
    setExporting('pdf');
    setFeedback(null);
    try {
      if (activeReport === 'loans' && loanReport) {
        generateLoansPeriodPdf(loanReport, loanPeriodLabel, libraryName);
      } else if (activeReport === 'fines' && fineReport) {
        generateFinesPdf(fineReport, finePeriodLabel, libraryName);
      } else if (activeReport === 'members') {
        generateMembersPdf(filteredMembers, libraryName);
      } else if (activeReport === 'visits' && visitReport) {
        generateVisitsPeriodPdf(visitReport, visitPeriodLabel, libraryName);
      } else if (activeReport === 'books') {
        generateBooksPdf(filteredBooks, libraryName);
      }
      setFeedback({ type: 'success', text: 'Laporan PDF berhasil dibuat dan diunduh.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat berkas PDF.',
      });
    } finally {
      setExporting(null);
    }
  };

  const handleExportExcel = async () => {
    setExporting('excel');
    setFeedback(null);
    try {
      if (activeReport === 'loans') {
        const qs = new URLSearchParams({
          mode: loanMode,
          year: String(loanYear),
          month: String(loanMonth),
        });
        if (loanMode === 'daily' && loanDateFilter) qs.set('date', loanDateFilter);
        await downloadAuthenticatedFile(
          `/api/reports/loans/export-excel?${qs.toString()}`,
          token,
          `laporan-peminjaman-${loanMode}-${loanYear}.xlsx`,
        );
      } else if (activeReport === 'fines') {
        const qs = new URLSearchParams({
          status: fineStatus,
          year: fineYear,
          month: fineYear === 'all' ? 'all' : fineMonth,
        });
        await downloadAuthenticatedFile(
          `/api/reports/fines/export-excel?${qs.toString()}`,
          token,
          `laporan-denda-${new Date().toISOString().slice(0, 10)}.xlsx`,
        );
      } else if (activeReport === 'members') {
        await downloadAuthenticatedFile(
          '/api/members/export-excel',
          token,
          `laporan-data-anggota-${new Date().toISOString().slice(0, 10)}.xlsx`,
        );
      } else if (activeReport === 'visits') {
        const qs = new URLSearchParams({
          mode: visitMode,
          year: String(visitYear),
          month: String(visitMonth),
        });
        if (visitMode === 'daily' && visitDateFilter) qs.set('date', visitDateFilter);
        await downloadAuthenticatedFile(
          `/api/reports/visits/export-excel?${qs.toString()}`,
          token,
          `laporan-kunjungan-${visitMode}-${visitYear}.xlsx`,
        );
      } else {
        await downloadAuthenticatedFile(
          '/api/books/export-excel',
          token,
          `laporan-data-buku-${new Date().toISOString().slice(0, 10)}.xlsx`,
        );
      }
      setFeedback({ type: 'success', text: 'Laporan Excel (.xlsx) berhasil diunduh.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengunduh berkas Excel.',
      });
    } finally {
      setExporting(null);
    }
  };

  const reportTabs: Array<{ id: ReportTab; label: string; icon: typeof ArrowLeftRight }> = [
    { id: 'loans', label: 'Peminjaman Buku', icon: ArrowLeftRight },
    { id: 'fines', label: 'Denda', icon: ReceiptText },
    { id: 'members', label: 'Data Anggota', icon: Users },
    { id: 'visits', label: 'Kunjungan', icon: ClipboardCheck },
    { id: 'books', label: 'Data Buku', icon: BookCopy },
  ];

  const isLoadingCurrent =
    (activeReport === 'loans' && loanLoading) ||
    (activeReport === 'fines' && fineLoading) ||
    (activeReport === 'members' && membersLoading) ||
    (activeReport === 'visits' && visitLoading) ||
    (activeReport === 'books' && booksLoading);

  return (
    <div className="space-y-6">
      {/* Header & Global Export Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Pusat Laporan Perpustakaan</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Rekapitulasi resmi peminjaman harian/bulanan, denda, data anggota, kunjungan, dan koleksi buku beserta ekspor PDF/Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoadingCurrent}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingCurrent ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {exporting === 'excel' ? 'Mengunduh...' : 'Unduh Excel'}
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exporting !== null}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            {exporting === 'pdf' ? 'Membuat PDF...' : 'Unduh PDF'}
          </button>
        </div>
      </div>

      {/* Report Tab Switcher */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 flex flex-wrap gap-1 no-print">
        {reportTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeReport === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveReport(tab.id);
                setFeedback(null);
              }}
              className={`flex-1 min-w-[140px] inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-blue-700 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 no-print ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 hover:opacity-75"
            aria-label="Tutup pesan"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ==================== 1. LAPORAN PEMINJAMAN BUKU (HARIAN & BULANAN) ==================== */}
      {activeReport === 'loans' && (
        <div className="space-y-6">
          {/* Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setLoanMode('daily')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  loanMode === 'daily'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Laporan Harian
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoanMode('monthly');
                  setLoanDateFilter('');
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  loanMode === 'monthly'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Laporan Bulanan
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {loanMode === 'daily' && (
                <div className="flex items-center gap-2">
                  <label htmlFor="loan-month-select" className="text-xs text-slate-500 dark:text-slate-400">
                    Bulan:
                  </label>
                  <select
                    id="loan-month-select"
                    value={loanMonth}
                    onChange={(e) => {
                      setLoanMonth(Number(e.target.value));
                      setLoanDateFilter('');
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {MONTH_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2">
                <label htmlFor="loan-year-select" className="text-xs text-slate-500 dark:text-slate-400">
                  Tahun:
                </label>
                <select
                  id="loan-year-select"
                  value={loanYear}
                  onChange={(e) => {
                    setLoanYear(Number(e.target.value));
                    setLoanDateFilter('');
                  }}
                  className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {(loanReport?.availableYears ?? [loanYear]).map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>

              {loanMode === 'daily' && (
                <div className="flex items-center gap-2">
                  <label htmlFor="loan-date-input" className="text-xs text-slate-500 dark:text-slate-400">
                    Tanggal Spesifik:
                  </label>
                  <input
                    id="loan-date-input"
                    type="date"
                    value={loanDateFilter}
                    onChange={(e) => setLoanDateFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {loanDateFilter && (
                    <button
                      type="button"
                      onClick={() => setLoanDateFilter('')}
                      className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {loanReport && (
            <>
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Transaksi Pinjam</p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                    {loanReport.summary.transactions}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{loanPeriodLabel}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Buku Dipinjam</p>
                  <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
                    {loanReport.summary.borrowedBooks}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Total eksemplar</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Sudah Dikembalikan</p>
                  <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                    {loanReport.summary.returnedBooks}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Selesai sirkulasi</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Masih Dipinjam</p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                    {loanReport.summary.activeBooks}
                  </p>
                  <p className="text-xs text-red-600 dark:text-red-400 mt-0.5 tabular-nums">
                    {loanReport.summary.overdueBooks} jatuh tempo
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 col-span-2 sm:col-span-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Akumulasi Denda</p>
                  <p className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                    {formatRupiah(loanReport.summary.fineTotal)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Periode terpilih</p>
                </div>
              </div>

              {/* Period Breakdown Chart + Table */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {loanMode === 'daily'
                        ? `Rekap Peminjaman Harian — ${MONTH_OPTIONS.find((m) => m.value === loanMonth)?.label} ${loanYear}`
                        : `Rekap Peminjaman Bulanan — Tahun ${loanYear}`}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {loanMode === 'daily'
                        ? 'Klik baris tanggal pada tabel untuk menyaring rincian buku di tanggal tertentu.'
                        : 'Ringkasan 12 bulan transaksi peminjaman dan pengembalian buku.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-blue-700" /> Dipinjam
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> Dikembalikan
                    </span>
                  </div>
                </div>

                {/* Bar Chart */}
                {loanMode === 'daily' ? (
                  <LoanDailyChart rows={loanReport.dailyRows} selectedDate={loanDateFilter} onSelectDate={setLoanDateFilter} />
                ) : (
                  <LoanMonthlyChart rows={loanReport.monthlyRows} />
                )}

                {/* Rekap Table */}
                <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                  {loanMode === 'daily' ? (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <th className="py-2.5 px-3">Tanggal</th>
                          <th className="py-2.5 px-3 text-right">Transaksi</th>
                          <th className="py-2.5 px-3 text-right">Buku Dipinjam</th>
                          <th className="py-2.5 px-3 text-right">Dikembalikan</th>
                          <th className="py-2.5 px-3 text-right">Masih Dipinjam</th>
                          <th className="py-2.5 px-3 text-right">Jatuh Tempo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                        {loanReport.dailyRows.filter((r) => r.transactions > 0 || r.borrowedBooks > 0 || r.returnedBooks > 0).length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-slate-500 dark:text-slate-400">
                              Belum ada aktivitas peminjaman pada bulan ini.
                            </td>
                          </tr>
                        ) : (
                          loanReport.dailyRows
                            .filter((r) => r.transactions > 0 || r.borrowedBooks > 0 || r.returnedBooks > 0)
                            .map((r) => {
                              const isSelected = loanDateFilter === r.date;
                              return (
                                <tr
                                  key={r.date}
                                  onClick={() => setLoanDateFilter(isSelected ? '' : r.date)}
                                  className={`cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-blue-50 dark:bg-blue-950/50'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                  }`}
                                >
                                  <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                                    {formatDateId(r.date)}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.transactions}</td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                                    {r.borrowedBooks}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                    {r.returnedBooks}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{r.activeBooks}</td>
                                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                                    {r.overdueBooks}
                                  </td>
                                </tr>
                              );
                            })
                        )}
                      </tbody>
                    </table>
                  ) : (
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <th className="py-2.5 px-3">Bulan</th>
                          <th className="py-2.5 px-3 text-right">Transaksi</th>
                          <th className="py-2.5 px-3 text-right">Buku Dipinjam</th>
                          <th className="py-2.5 px-3 text-right">Dikembalikan</th>
                          <th className="py-2.5 px-3 text-right">Masih Dipinjam</th>
                          <th className="py-2.5 px-3 text-right">Jatuh Tempo</th>
                          <th className="py-2.5 px-3 text-right">Total Denda</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                        {loanReport.monthlyRows.map((m) => (
                          <tr key={m.month} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                            <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                              {m.monthLabel} {loanYear}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">{m.transactions}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                              {m.borrowedBooks}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                              {m.returnedBooks}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">{m.activeBooks}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                              {m.overdueBooks}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {formatRupiah(m.fineTotal)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              {/* Detail Transactions Table */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Rincian Item Peminjaman ({loanPeriodLabel})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Menampilkan {loanReport.detailItems.length} item buku
                    </p>
                  </div>
                </div>

                {loanReport.detailItems.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Tidak ada transaksi peminjaman pada periode {loanPeriodLabel}.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <th className="py-3 px-4">Kode</th>
                          <th className="py-3 px-4">Tgl Pinjam</th>
                          <th className="py-3 px-4">Anggota</th>
                          <th className="py-3 px-4">Judul Buku</th>
                          <th className="py-3 px-4">Jatuh Tempo</th>
                          <th className="py-3 px-4">Tgl Kembali</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Denda</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                        {loanReport.detailItems.map((it) => (
                          <tr key={it.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                            <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{it.loan_code}</td>
                            <td className="py-3 px-4 tabular-nums text-slate-700 dark:text-slate-300">
                              {formatDateId(it.loan_date)}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-900 dark:text-slate-100">{it.member_name}</div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{it.member_code}</div>
                            </td>
                            <td className="py-3 px-4 text-slate-800 dark:text-slate-200">{it.book_title}</td>
                            <td className="py-3 px-4 tabular-nums text-slate-700 dark:text-slate-300">
                              {formatDateId(it.due_date)}
                            </td>
                            <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-400">
                              {it.returned_at ? formatDateId(it.returned_at) : '—'}
                            </td>
                            <td className="py-3 px-4 font-semibold">
                              <span
                                className={
                                  it.status === 'Dikembalikan'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : it.status === 'Jatuh Tempo'
                                      ? 'text-red-600 dark:text-red-400'
                                      : 'text-blue-700 dark:text-blue-400'
                                }
                              >
                                {it.status}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                              {it.fine_amount > 0 ? (
                                <span
                                  className={
                                    it.fine_status === 'Lunas'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400 font-semibold'
                                  }
                                >
                                  {formatRupiah(it.fine_amount)} ({it.fine_status})
                                </span>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== 2. LAPORAN DENDA ==================== */}
      {activeReport === 'fines' && (
        <div className="space-y-6">
          {/* Filter Bar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  { id: 'all', label: 'Semua Denda' },
                  { id: 'Di Denda', label: 'Belum Lunas' },
                  { id: 'Lunas', label: 'Sudah Lunas' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFineStatus(opt.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    fineStatus === opt.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="fine-year-select" className="text-xs text-slate-500 dark:text-slate-400">
                  Tahun:
                </label>
                <select
                  id="fine-year-select"
                  value={fineYear}
                  onChange={(e) => {
                    setFineYear(e.target.value);
                    if (e.target.value === 'all') setFineMonth('all');
                  }}
                  className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="all">Semua Tahun</option>
                  {(fineReport?.availableYears ?? [currentNow.getFullYear()]).map((yr) => (
                    <option key={yr} value={String(yr)}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>

              {fineYear !== 'all' && (
                <div className="flex items-center gap-2">
                  <label htmlFor="fine-month-select" className="text-xs text-slate-500 dark:text-slate-400">
                    Bulan:
                  </label>
                  <select
                    id="fine-month-select"
                    value={fineMonth}
                    onChange={(e) => setFineMonth(e.target.value)}
                    className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="all">Semua Bulan</option>
                    {MONTH_OPTIONS.map((m) => (
                      <option key={m.value} value={String(m.value)}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          {fineReport && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total Denda</p>
                  <p className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                    {formatRupiah(fineReport.summary.totalAmount)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {fineReport.summary.totalCount} kasus keterlambatan
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Denda Sudah Lunas</p>
                  <p className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                    {formatRupiah(fineReport.summary.paidAmount)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {fineReport.summary.paidCount} pembayaran lunas
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Tunggakan Belum Lunas</p>
                  <p className="text-xl font-bold font-mono text-red-600 dark:text-red-400 mt-1 tabular-nums">
                    {formatRupiah(fineReport.summary.unpaidAmount)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {fineReport.summary.unpaidCount} tunggakan aktif
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Tarif Denda Berlaku</p>
                  <p className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                    {formatRupiah(fineReport.finePerDay)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Per hari keterlambatan</p>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Daftar Denda Keterlambatan ({finePeriodLabel})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Menampilkan {fineReport.fines.length} catatan denda
                    </p>
                  </div>
                </div>

                {fineReport.fines.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Tidak ada data denda pada filter ini.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <th className="py-3 px-4">Kode</th>
                          <th className="py-3 px-4">Anggota</th>
                          <th className="py-3 px-4">Judul Buku</th>
                          <th className="py-3 px-4">Jatuh Tempo</th>
                          <th className="py-3 px-4">Tgl Kembali</th>
                          <th className="py-3 px-4 text-right">Terlambat</th>
                          <th className="py-3 px-4 text-right">Nominal Denda</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4">Tgl Bayar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                        {fineReport.fines.map((f) => (
                          <tr key={f.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                            <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{f.loan_code}</td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-900 dark:text-slate-100">{f.member_name}</div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{f.member_code}</div>
                            </td>
                            <td className="py-3 px-4 text-slate-800 dark:text-slate-200">{f.book_title}</td>
                            <td className="py-3 px-4 tabular-nums text-slate-700 dark:text-slate-300">
                              {formatDateId(f.due_date)}
                            </td>
                            <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-400">
                              {f.returned_at ? formatDateId(f.returned_at) : 'Belum Kembali'}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                              {f.days_late} hari
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                              {formatRupiah(f.fine_amount)}
                            </td>
                            <td className="py-3 px-4 font-semibold">
                              <span
                                className={
                                  f.fine_status === 'Lunas'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'
                                }
                              >
                                {f.fine_status === 'Di Denda' ? 'Belum Lunas' : f.fine_status}
                              </span>
                            </td>
                            <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-400">
                              {f.fine_paid_at ? formatDateId(f.fine_paid_at) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== 3. LAPORAN DATA ANGGOTA ==================== */}
      {activeReport === 'members' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Cari nama, kode anggota, kelas, atau telepon..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={memberGenderFilter}
                onChange={(e) => setMemberGenderFilter(e.target.value as 'all' | 'Laki-laki' | 'Perempuan')}
                className="px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">Semua Jenis Kelamin</option>
                <option value="Laki-laki">Laki-laki</option>
                <option value="Perempuan">Perempuan</option>
              </select>

              <select
                value={memberStatusFilter}
                onChange={(e) => setMemberStatusFilter(e.target.value as 'all' | 'borrowing' | 'fined')}
                className="px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">Semua Status</option>
                <option value="borrowing">Sedang Meminjam Buku</option>
                <option value="fined">Memiliki Tunggakan Denda</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Anggota (Sesuai Filter)</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                {memberSummary.total}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Dari {members.length} anggota terdaftar
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Anggota Laki-laki</p>
              <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
                {memberSummary.male}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {memberSummary.total > 0 ? Math.round((memberSummary.male / memberSummary.total) * 100) : 0}% proporsi
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Anggota Perempuan</p>
              <p className="text-2xl font-bold text-pink-600 dark:text-pink-400 mt-1 tabular-nums">
                {memberSummary.female}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {memberSummary.total > 0 ? Math.round((memberSummary.female / memberSummary.total) * 100) : 0}% proporsi
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Tunggakan Denda Anggota</p>
              <p className="text-xl font-bold font-mono text-red-600 dark:text-red-400 mt-1 tabular-nums">
                {formatRupiah(memberSummary.totalUnpaidFines)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {memberSummary.activeBorrowers} anggota sedang meminjam
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Laporan Data Anggota Perpustakaan
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {filteredMembers.length} anggota ditampilkan
                </p>
              </div>
            </div>

            {filteredMembers.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Tidak ada data anggota yang sesuai dengan pencarian atau filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4">No</th>
                      <th className="py-3 px-4">Kode Barcode</th>
                      <th className="py-3 px-4">Nama Lengkap</th>
                      <th className="py-3 px-4">Jenis Kelamin</th>
                      <th className="py-3 px-4">Kelas &amp; Kontak</th>
                      <th className="py-3 px-4">Alamat</th>
                      <th className="py-3 px-4 text-right">Pinjam Aktif</th>
                      <th className="py-3 px-4 text-right">Denda Aktif</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {filteredMembers.map((m, idx) => (
                      <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">{idx + 1}</td>
                        <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{m.member_code}</td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{m.name}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            Lahir: {formatDateId(m.birth_date)}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{m.gender}</td>
                        <td className="py-3 px-4">
                          <div className="text-slate-800 dark:text-slate-200">{m.email}</div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{m.phone}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-xs truncate">{m.address}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                          {m.active_loans_count ?? 0}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <span
                            className={
                              (m.unpaid_fines_total ?? 0) > 0
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : 'text-slate-500 dark:text-slate-400'
                            }
                          >
                            {formatRupiah(m.unpaid_fines_total ?? 0)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== 4. LAPORAN KUNJUNGAN (HARIAN & BULANAN) ==================== */}
      {activeReport === 'visits' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setVisitMode('daily')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  visitMode === 'daily'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Kunjungan Harian
              </button>
              <button
                type="button"
                onClick={() => {
                  setVisitMode('monthly');
                  setVisitDateFilter('');
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  visitMode === 'monthly'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Kunjungan Bulanan
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {visitMode === 'daily' && (
                <div className="flex items-center gap-2">
                  <label htmlFor="visit-month-select" className="text-xs text-slate-500 dark:text-slate-400">
                    Bulan:
                  </label>
                  <select
                    id="visit-month-select"
                    value={visitMonth}
                    onChange={(e) => {
                      setVisitMonth(Number(e.target.value));
                      setVisitDateFilter('');
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {MONTH_OPTIONS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2">
                <label htmlFor="visit-year-select" className="text-xs text-slate-500 dark:text-slate-400">
                  Tahun:
                </label>
                <select
                  id="visit-year-select"
                  value={visitYear}
                  onChange={(e) => {
                    setVisitYear(Number(e.target.value));
                    setVisitDateFilter('');
                  }}
                  className="px-3 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {(visitReport?.availableYears ?? [visitYear]).map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>

              {visitMode === 'daily' && (
                <div className="flex items-center gap-2">
                  <label htmlFor="visit-date-input" className="text-xs text-slate-500 dark:text-slate-400">
                    Tanggal Spesifik:
                  </label>
                  <input
                    id="visit-date-input"
                    type="date"
                    value={visitDateFilter}
                    onChange={(e) => setVisitDateFilter(e.target.value)}
                    className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  {visitDateFilter && (
                    <button
                      type="button"
                      onClick={() => setVisitDateFilter('')}
                      className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {visitReport && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total Kunjungan</p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                    {visitReport.summary.totalVisits}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{visitPeriodLabel}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Pengunjung Anggota</p>
                  <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
                    {visitReport.summary.memberVisits}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Terdaftar dengan barcode</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Tamu / Non-Anggota</p>
                  <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                    {visitReport.summary.guestVisits}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Pengunjung umum</p>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        {visitMode === 'daily'
                          ? `Grafik & Rekap Harian — ${MONTH_OPTIONS.find((m) => m.value === visitMonth)?.label} ${visitYear}`
                          : `Grafik & Rekap Bulanan — Tahun ${visitYear}`}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Jumlah kehadiran pengunjung anggota maupun tamu perpustakaan.
                      </p>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-blue-700" /> Anggota
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> Tamu
                      </span>
                    </div>
                  </div>

                  {visitMode === 'daily' ? (
                    <VisitDailyChart rows={visitReport.dailyRows} selectedDate={visitDateFilter} onSelectDate={setVisitDateFilter} />
                  ) : (
                    <VisitMonthlyChart rows={visitReport.monthlyRows} />
                  )}

                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
                    {visitMode === 'daily' ? (
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                            <th className="py-2.5 px-3">Tanggal</th>
                            <th className="py-2.5 px-3 text-right">Total Kunjungan</th>
                            <th className="py-2.5 px-3 text-right">Anggota</th>
                            <th className="py-2.5 px-3 text-right">Tamu / Non-Anggota</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {visitReport.dailyRows.filter((r) => r.totalVisits > 0).length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-6 text-center text-slate-500 dark:text-slate-400">
                                Belum ada catatan kunjungan pada bulan ini.
                              </td>
                            </tr>
                          ) : (
                            visitReport.dailyRows
                              .filter((r) => r.totalVisits > 0)
                              .map((r) => {
                                const isSelected = visitDateFilter === r.date;
                                return (
                                  <tr
                                    key={r.date}
                                    onClick={() => setVisitDateFilter(isSelected ? '' : r.date)}
                                    className={`cursor-pointer transition-colors ${
                                      isSelected
                                        ? 'bg-blue-50 dark:bg-blue-950/50'
                                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                    }`}
                                  >
                                    <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                                      {formatDateId(r.date)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                                      {r.totalVisits}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                                      {r.memberVisits}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                      {r.guestVisits}
                                    </td>
                                  </tr>
                                );
                              })
                          )}
                        </tbody>
                      </table>
                    ) : (
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                            <th className="py-2.5 px-3">Bulan</th>
                            <th className="py-2.5 px-3 text-right">Total Kunjungan</th>
                            <th className="py-2.5 px-3 text-right">Anggota</th>
                            <th className="py-2.5 px-3 text-right">Tamu / Non-Anggota</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                          {visitReport.monthlyRows.map((m) => (
                            <tr key={m.month} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                              <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                                {m.monthLabel} {visitYear}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                                {m.totalVisits}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                                {m.memberVisits}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                {m.guestVisits}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>

                {/* Purpose Breakdown */}
                <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Tujuan Kunjungan</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Distribusi keperluan pengunjung pada periode {visitPeriodLabel}.
                    </p>
                  </div>

                  {visitReport.purposeBreakdown.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                      Belum ada data tujuan kunjungan.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {visitReport.purposeBreakdown.map((p) => {
                        const pct =
                          visitReport.summary.totalVisits > 0
                            ? Math.round((p.count / visitReport.summary.totalVisits) * 100)
                            : 0;
                        return (
                          <div key={p.purpose} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-slate-700 dark:text-slate-300 font-medium truncate">{p.purpose}</span>
                              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                                {p.count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-blue-700 dark:bg-blue-500 rounded-full"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Detail Visit Log */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Rincian Kunjungan ({visitPeriodLabel})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      Menampilkan {visitReport.visits.length} kunjungan
                    </p>
                  </div>
                </div>

                {visitReport.visits.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Belum ada data kunjungan pada periode {visitPeriodLabel}.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <th className="py-3 px-4">Kode</th>
                          <th className="py-3 px-4">Tanggal & Jam</th>
                          <th className="py-3 px-4">Nama Pengunjung</th>
                          <th className="py-3 px-4">Tipe</th>
                          <th className="py-3 px-4">Identitas / Barcode</th>
                          <th className="py-3 px-4">Tujuan</th>
                          <th className="py-3 px-4">Catatan</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                        {visitReport.visits.map((v) => (
                          <tr key={v.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                            <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{v.visit_code}</td>
                            <td className="py-3 px-4 tabular-nums">
                              <div className="text-slate-900 dark:text-slate-100 font-medium">{formatDateId(v.visit_date)}</div>
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                Masuk {(v.check_in_at || '').slice(11, 16) || '—'}
                                {v.check_out_at ? ` · Keluar ${v.check_out_at.slice(11, 16)}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{v.visitor_name}</td>
                            <td className="py-3 px-4">
                              <span
                                className={
                                  v.visitor_type === 'Anggota'
                                    ? 'text-blue-700 dark:text-blue-400 font-semibold'
                                    : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                }
                              >
                                {v.visitor_type}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                              {v.visitor_identifier || '—'}
                            </td>
                            <td className="py-3 px-4 text-slate-800 dark:text-slate-200">{v.purpose}</td>
                            <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                              {v.notes || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ==================== 5. LAPORAN DATA BUKU ==================== */}
      {activeReport === 'books' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={bookSearch}
                onChange={(e) => setBookSearch(e.target.value)}
                placeholder="Cari judul buku, pengarang, penerbit, atau ISBN..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bookCategoryFilter}
                onChange={(e) => setBookCategoryFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">Semua Kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={bookRackFilter}
                onChange={(e) => setBookRackFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">Semua Rak</option>
                {racks.map((r) => (
                  <option key={r.id} value={String(r.id)}>
                    {r.code} · {r.name}
                  </option>
                ))}
              </select>

              <select
                value={bookAvailFilter}
                onChange={(e) => setBookAvailFilter(e.target.value as 'all' | 'available' | 'empty')}
                className="px-3 py-2 text-xs bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="all">Semua Ketersediaan</option>
                <option value="available">Tersedia di Rak</option>
                <option value="empty">Stok Kosong (Dipinjam Semua)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Judul (Sesuai Filter)</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                {bookSummary.titles}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Dari {books.length} judul katalog
              </p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Total Stok Eksemplar</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                {bookSummary.totalStock}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Jumlah keseluruhan buku</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Stok Tersedia di Rak</p>
              <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                {bookSummary.availableStock}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Siap dipinjam</p>
            </div>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">Sedang Dipinjam</p>
              <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
                {bookSummary.borrowedStock}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Eksemplar keluar</p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Laporan Data Koleksi Buku
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {filteredBooks.length} judul buku ditampilkan
                </p>
              </div>
            </div>

            {filteredBooks.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Tidak ada buku yang sesuai dengan kriteria pencarian atau filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="py-3 px-4">No</th>
                      <th className="py-3 px-4">Judul Buku</th>
                      <th className="py-3 px-4">Pengarang / Penerbit</th>
                      <th className="py-3 px-4">Tahun</th>
                      <th className="py-3 px-4">ISBN</th>
                      <th className="py-3 px-4">Kategori</th>
                      <th className="py-3 px-4">Lokasi Rak</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4 text-right">Tersedia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {filteredBooks.map((b, idx) => (
                      <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">{idx + 1}</td>
                        <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{b.title}</td>
                        <td className="py-3 px-4">
                          <div className="text-slate-800 dark:text-slate-200">{b.author}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{b.publisher}</div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {b.publish_year}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">{b.isbn}</td>
                        <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{b.category_name}</td>
                        <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                          {b.rack_code} · {b.rack_name}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {b.stock_total}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                          <span
                            className={
                              b.stock_available > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {b.stock_available}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function LoanDailyChart({
  rows,
  selectedDate,
  onSelectDate,
}: {
  rows: LoanReportData['dailyRows'];
  selectedDate: string;
  onSelectDate: (dt: string) => void;
}) {
  const maxVal = Math.max(1, ...rows.flatMap((r) => [r.borrowedBooks, r.returnedBooks]));
  const totalSlots = Math.max(1, rows.length);
  const slotW = (760 - 48) / totalSlots;

  return (
    <div className="pt-1 overflow-x-auto">
      <svg viewBox="0 0 780 185" className="w-full min-w-[540px] h-44 overflow-visible" role="img" aria-label="Grafik peminjaman harian">
        {[0, 0.5, 1].map((step) => {
          const y = 150 - step * 124;
          return (
            <g key={step}>
              <line x1="40" y1={y} x2="764" y2={y} className="stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
              <text x="32" y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                {Math.round(step * maxVal)}
              </text>
            </g>
          );
        })}

        {rows.map((r, idx) => {
          const x0 = 46 + idx * slotW;
          const barW = Math.max(3, Math.min(8, (slotW - 4) / 2));
          const hBorrow = (r.borrowedBooks / maxVal) * 124;
          const hReturn = (r.returnedBooks / maxVal) * 124;
          const isSelected = selectedDate === r.date;
          const dayNum = Number(r.date.slice(8, 10));
          const showLabel = dayNum === 1 || dayNum % 5 === 0 || dayNum === rows.length;

          return (
            <g
              key={r.date}
              onClick={() => onSelectDate(isSelected ? '' : r.date)}
              className="cursor-pointer"
            >
              <rect
                x={x0 - 1}
                y={18}
                width={slotW}
                height={134}
                className={isSelected ? 'fill-blue-100/70 dark:fill-blue-900/40' : 'fill-transparent hover:fill-slate-100/70 dark:hover:fill-slate-800/40'}
                rx="3"
              />
              <rect
                x={x0 + 1}
                y={150 - hBorrow}
                width={barW}
                height={Math.max(hBorrow, r.borrowedBooks > 0 ? 3 : 1)}
                rx="1.5"
                fill={r.borrowedBooks > 0 ? '#1d4ed8' : undefined}
                className={r.borrowedBooks > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
              />
              <rect
                x={x0 + barW + 2}
                y={150 - hReturn}
                width={barW}
                height={Math.max(hReturn, r.returnedBooks > 0 ? 3 : 1)}
                rx="1.5"
                fill={r.returnedBooks > 0 ? '#059669' : undefined}
                className={r.returnedBooks > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
              />
              {showLabel && (
                <text
                  x={x0 + barW}
                  y={168}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {dayNum}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function LoanMonthlyChart({ rows }: { rows: LoanReportData['monthlyRows'] }) {
  const maxVal = Math.max(1, ...rows.flatMap((r) => [r.borrowedBooks, r.returnedBooks]));
  const slotW = (760 - 52) / 12;

  return (
    <div className="pt-1 overflow-x-auto">
      <svg viewBox="0 0 780 185" className="w-full min-w-[540px] h-44 overflow-visible" role="img" aria-label="Grafik peminjaman bulanan">
        {[0, 0.5, 1].map((step) => {
          const y = 150 - step * 124;
          return (
            <g key={step}>
              <line x1="40" y1={y} x2="764" y2={y} className="stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
              <text x="32" y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                {Math.round(step * maxVal)}
              </text>
            </g>
          );
        })}

        {rows.map((m, idx) => {
          const x0 = 52 + idx * slotW + 8;
          const barW = 14;
          const hBorrow = (m.borrowedBooks / maxVal) * 124;
          const hReturn = (m.returnedBooks / maxVal) * 124;

          return (
            <g key={m.month}>
              <rect
                x={x0}
                y={150 - hBorrow}
                width={barW}
                height={Math.max(hBorrow, m.borrowedBooks > 0 ? 4 : 1)}
                rx="2"
                fill={m.borrowedBooks > 0 ? '#1d4ed8' : undefined}
                className={m.borrowedBooks > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
              />
              <rect
                x={x0 + barW + 4}
                y={150 - hReturn}
                width={barW}
                height={Math.max(hReturn, m.returnedBooks > 0 ? 4 : 1)}
                rx="2"
                fill={m.returnedBooks > 0 ? '#059669' : undefined}
                className={m.returnedBooks > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
              />
              <text
                x={x0 + barW + 2}
                y={168}
                textAnchor="middle"
                className="fill-slate-600 dark:fill-slate-400 text-[11px] font-medium"
              >
                {m.shortLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function VisitDailyChart({
  rows,
  selectedDate,
  onSelectDate,
}: {
  rows: VisitReportData['dailyRows'];
  selectedDate: string;
  onSelectDate: (dt: string) => void;
}) {
  const maxVal = Math.max(1, ...rows.flatMap((r) => [r.memberVisits, r.guestVisits]));
  const totalSlots = Math.max(1, rows.length);
  const slotW = (760 - 48) / totalSlots;

  return (
    <div className="pt-1 overflow-x-auto">
      <svg viewBox="0 0 780 185" className="w-full min-w-[540px] h-44 overflow-visible" role="img" aria-label="Grafik kunjungan harian">
        {[0, 0.5, 1].map((step) => {
          const y = 150 - step * 124;
          return (
            <g key={step}>
              <line x1="40" y1={y} x2="764" y2={y} className="stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
              <text x="32" y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                {Math.round(step * maxVal)}
              </text>
            </g>
          );
        })}

        {rows.map((r, idx) => {
          const x0 = 46 + idx * slotW;
          const barW = Math.max(3, Math.min(8, (slotW - 4) / 2));
          const hMem = (r.memberVisits / maxVal) * 124;
          const hGuest = (r.guestVisits / maxVal) * 124;
          const isSelected = selectedDate === r.date;
          const dayNum = Number(r.date.slice(8, 10));
          const showLabel = dayNum === 1 || dayNum % 5 === 0 || dayNum === rows.length;

          return (
            <g
              key={r.date}
              onClick={() => onSelectDate(isSelected ? '' : r.date)}
              className="cursor-pointer"
            >
              <rect
                x={x0 - 1}
                y={18}
                width={slotW}
                height={134}
                className={isSelected ? 'fill-blue-100/70 dark:fill-blue-900/40' : 'fill-transparent hover:fill-slate-100/70 dark:hover:fill-slate-800/40'}
                rx="3"
              />
              <rect
                x={x0 + 1}
                y={150 - hMem}
                width={barW}
                height={Math.max(hMem, r.memberVisits > 0 ? 3 : 1)}
                rx="1.5"
                fill={r.memberVisits > 0 ? '#1d4ed8' : undefined}
                className={r.memberVisits > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
              />
              <rect
                x={x0 + barW + 2}
                y={150 - hGuest}
                width={barW}
                height={Math.max(hGuest, r.guestVisits > 0 ? 3 : 1)}
                rx="1.5"
                fill={r.guestVisits > 0 ? '#059669' : undefined}
                className={r.guestVisits > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
              />
              {showLabel && (
                <text
                  x={x0 + barW}
                  y={168}
                  textAnchor="middle"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {dayNum}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function VisitMonthlyChart({ rows }: { rows: VisitReportData['monthlyRows'] }) {
  const maxVal = Math.max(1, ...rows.flatMap((r) => [r.memberVisits, r.guestVisits]));
  const slotW = (760 - 52) / 12;

  return (
    <div className="pt-1 overflow-x-auto">
      <svg viewBox="0 0 780 185" className="w-full min-w-[540px] h-44 overflow-visible" role="img" aria-label="Grafik kunjungan bulanan">
        {[0, 0.5, 1].map((step) => {
          const y = 150 - step * 124;
          return (
            <g key={step}>
              <line x1="40" y1={y} x2="764" y2={y} className="stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
              <text x="32" y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                {Math.round(step * maxVal)}
              </text>
            </g>
          );
        })}

        {rows.map((m, idx) => {
          const x0 = 52 + idx * slotW + 8;
          const barW = 14;
          const hMem = (m.memberVisits / maxVal) * 124;
          const hGuest = (m.guestVisits / maxVal) * 124;

          return (
            <g key={m.month}>
              <rect
                x={x0}
                y={150 - hMem}
                width={barW}
                height={Math.max(hMem, m.memberVisits > 0 ? 4 : 1)}
                rx="2"
                fill={m.memberVisits > 0 ? '#1d4ed8' : undefined}
                className={m.memberVisits > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
              />
              <rect
                x={x0 + barW + 4}
                y={150 - hGuest}
                width={barW}
                height={Math.max(hGuest, m.guestVisits > 0 ? 4 : 1)}
                rx="2"
                fill={m.guestVisits > 0 ? '#059669' : undefined}
                className={m.guestVisits > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
              />
              <text
                x={x0 + barW + 2}
                y={168}
                textAnchor="middle"
                className="fill-slate-600 dark:fill-slate-400 text-[11px] font-medium"
              >
                {m.shortLabel}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
