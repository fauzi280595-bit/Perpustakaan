import { useEffect, useState } from 'react';
import { FileText, RefreshCw } from 'lucide-react';
import { apiRequest, formatDateId, formatRupiah } from '../lib/api';
import { exportLibraryReportPdf, type LibraryPdfReportType } from '../lib/pdfReports';
import type { DashboardData } from '../types';

interface DashboardViewProps {
  token: string;
  onNavigate: (tab: string) => void;
}

export function DashboardView({ token, onNavigate }: DashboardViewProps) {
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);
  const [monthlyChartMode, setMonthlyChartMode] = useState<'circulation' | 'fines'>('circulation');
  const [pdfLoading, setPdfLoading] = useState<LibraryPdfReportType | null>(null);
  const [pdfFeedback, setPdfFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadDashboard = async (year = selectedYear) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DashboardData>(`/api/dashboard?year=${year}`, { token });
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat ringkasan dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard(selectedYear);
  }, [token, selectedYear]);

  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-24 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl" />
          ))}
        </div>
        <div className="h-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/50 rounded-xl text-sm text-red-700 dark:text-red-400 flex items-center justify-between">
        <span>{error ?? 'Data dashboard tidak tersedia.'}</span>
        <button
          type="button"
          onClick={() => loadDashboard(selectedYear)}
          className="px-3 py-1.5 text-xs font-medium bg-red-50 dark:bg-red-950/50 hover:bg-red-100 rounded-lg"
        >
          Coba Lagi
        </button>
      </div>
    );
  }

  const maxDailyValue = Math.max(
    1,
    ...data.dailySeries.flatMap((d) => [d.newMembers, d.borrowings, d.returns, d.overdueDueOnDate]),
  );

  const maxMonthlyCirculation = Math.max(
    1,
    ...data.monthlyReport.flatMap((m) => [m.loanTransactions, m.borrowedBooks, m.returnedBooks]),
  );
  const maxMonthlyFine = Math.max(
    10000,
    ...data.monthlyReport.map((m) => m.fineTotalAmount),
  );

  const totalFineOverall = data.fines.finePaidTotal + data.fines.fineUnpaidTotal;
  const paidPercent = totalFineOverall > 0 ? Math.round((data.fines.finePaidTotal / totalFineOverall) * 100) : 0;
  const unpaidPercent = totalFineOverall > 0 ? 100 - paidPercent : 0;

  const maleCount = data.memberGenderDistribution?.maleCount ?? 0;
  const femaleCount = data.memberGenderDistribution?.femaleCount ?? 0;
  const genderTotal = maleCount + femaleCount;
  const malePercent = genderTotal > 0 ? Math.round((maleCount / genderTotal) * 100) : 0;
  const femalePercent = genderTotal > 0 ? 100 - malePercent : 0;
  const maleFraction = genderTotal > 0 ? maleCount / genderTotal : 0;
  const maleEndAngle = -Math.PI / 2 + maleFraction * Math.PI * 2;
  const maleEndX = 60 + 48 * Math.cos(maleEndAngle);
  const maleEndY = 60 + 48 * Math.sin(maleEndAngle);
  const maleLargeArc = maleFraction > 0.5 ? 1 : 0;
  const femaleLargeArc = 1 - maleFraction > 0.5 ? 1 : 0;

  const handleDownloadPdf = async (reportType: LibraryPdfReportType, label: string) => {
    setPdfLoading(reportType);
    setPdfFeedback(null);
    try {
      await exportLibraryReportPdf(reportType, token);
      setPdfFeedback({ type: 'success', text: `${label} berhasil diunduh dalam format PDF.` });
    } catch (err: unknown) {
      setPdfFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : `Gagal membuat ${label}.`,
      });
    } finally {
      setPdfLoading(null);
    }
  };

  const annualTotals = data.monthlyReport.reduce(
    (acc, m) => ({
      loanTransactions: acc.loanTransactions + m.loanTransactions,
      borrowedBooks: acc.borrowedBooks + m.borrowedBooks,
      returnedBooks: acc.returnedBooks + m.returnedBooks,
      overdueCount: acc.overdueCount + m.overdueCount,
      finePaidAmount: acc.finePaidAmount + m.finePaidAmount,
      fineUnpaidAmount: acc.fineUnpaidAmount + m.fineUnpaidAmount,
      fineTotalAmount: acc.fineTotalAmount + m.fineTotalAmount,
    }),
    {
      loanTransactions: 0,
      borrowedBooks: 0,
      returnedBooks: 0,
      overdueCount: 0,
      finePaidAmount: 0,
      fineUnpaidAmount: 0,
      fineTotalAmount: 0,
    },
  );

  return (
    <div className="space-y-6">
      {/* Header action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Ringkasan Operasional Perpustakaan</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tarif denda aktif: <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{formatRupiah(data.finePerDay)}/hari</span> ·{' '}
            {data.cards.overdueItemsCount} item buku berstatus Jatuh Tempo
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadDashboard(selectedYear)}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Muat Ulang
        </button>
      </div>

      {/* 6 Primary Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Judul Buku</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5 tabular-nums">
            {data.cards.totalBookTitles}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Koleksi katalog</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Stok Buku</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5 tabular-nums">
            {data.cards.totalBookStock}
          </p>
          <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
            {data.cards.availableBookStock} tersedia
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Jumlah Rak</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5 tabular-nums">
            {data.cards.rackCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Titik lokasi rak</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Jumlah Kategori</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5 tabular-nums">
            {data.cards.categoryCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Klasifikasi buku</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Jumlah Anggota</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5 tabular-nums">
            {data.cards.memberCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Barcode aktif</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Transaksi Pinjam</p>
          <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1.5 tabular-nums">
            {data.cards.loanTransactionCount}
          </p>
          <p className="text-xs text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
            {data.cards.activeLoanItemsCount} buku dipinjam
          </p>
        </div>
      </div>

      {/* Main Analytics Row: Daily Report Chart + Fine Financial Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Daily Activity Report + SVG Bar Chart */}
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Laporan Harian & Grafik Sirkulasi (7 Hari)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Rekap anggota baru, transaksi peminjaman, pengembalian, dan jatuh tempo.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-700" /> Peminjaman
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" /> Pengembalian
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-500" /> Anggota Baru
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-red-600" /> Jatuh Tempo
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-1">
            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Kunjungan Hari Ini</span>
              <span className="text-lg font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                {data.visitsSummary?.todayVisitsCount ?? 0}
              </span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Anggota Baru Hari Ini</span>
              <span className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">{data.todayReport.newMembers}</span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Peminjaman Hari Ini</span>
              <span className="text-lg font-bold text-blue-700 dark:text-blue-400 tabular-nums">{data.todayReport.borrowings}</span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Pengembalian Hari Ini</span>
              <span className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{data.todayReport.returns}</span>
            </div>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg col-span-2 sm:col-span-1">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Jatuh Tempo Aktif</span>
              <span className="text-lg font-bold text-red-600 dark:text-red-400 tabular-nums">{data.cards.overdueItemsCount}</span>
            </div>
          </div>

          <div className="relative pt-2">
            <svg viewBox="0 0 700 220" className="w-full h-56 overflow-visible" role="img" aria-label="Grafik laporan harian 7 hari terakhir">
              {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                const y = 180 - step * 150;
                const val = Math.round(step * maxDailyValue);
                return (
                  <g key={step}>
                    <line x1="36" y1={y} x2="690" y2={y} className="stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
                    <text x="28" y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                      {val}
                    </text>
                  </g>
                );
              })}

              {data.dailySeries.map((day, idx) => {
                const groupWidth = (690 - 44) / data.dailySeries.length;
                const startX = 44 + idx * groupWidth + 10;
                const barW = 12;
                const gap = 4;

                const bars = [
                  { val: day.borrowings, color: '#1d4ed8' },
                  { val: day.returns, color: '#059669' },
                  { val: day.newMembers, color: '#64748b' },
                  { val: day.overdueDueOnDate, color: '#dc2626' },
                ];

                return (
                  <g
                    key={day.date}
                    onMouseEnter={() => setHoveredDay(idx)}
                    onMouseLeave={() => setHoveredDay(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={startX - 6}
                      y={20}
                      width={groupWidth - 10}
                      height={160}
                      className={hoveredDay === idx ? 'fill-slate-100 dark:fill-slate-800/60' : 'fill-transparent'}
                      rx="6"
                    />
                    {bars.map((b, bIdx) => {
                      const h = (b.val / maxDailyValue) * 150;
                      const x = startX + bIdx * (barW + gap);
                      const y = 180 - h;
                      return (
                        <rect
                          key={bIdx}
                          x={x}
                          y={y}
                          width={barW}
                          height={Math.max(h, b.val > 0 ? 4 : 1)}
                          rx="2"
                          fill={b.val > 0 ? b.color : undefined}
                          className={b.val > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
                        />
                      );
                    })}
                    <text
                      x={startX + 28}
                      y={202}
                      textAnchor="middle"
                      className="fill-slate-600 dark:fill-slate-400 text-[11px] font-medium"
                    >
                      {day.label}
                    </text>
                  </g>
                );
              })}
            </svg>

            {hoveredDay !== null && data.dailySeries[hoveredDay] && (
              <div className="mt-2 px-3 py-2 bg-slate-900 dark:bg-slate-800 text-white rounded-lg text-xs flex flex-wrap items-center justify-between gap-3">
                <span className="font-semibold">{formatDateId(data.dailySeries[hoveredDay].date)}</span>
                <div className="flex flex-wrap gap-4 tabular-nums">
                  <span>Pinjam: {data.dailySeries[hoveredDay].borrowings}</span>
                  <span>Kembali: {data.dailySeries[hoveredDay].returns}</span>
                  <span>Anggota Baru: {data.dailySeries[hoveredDay].newMembers}</span>
                  <span>Jatuh Tempo: {data.dailySeries[hoveredDay].overdueDueOnDate}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Fine Financial Summary & Chart */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Ringkasan Keuangan Denda</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Perbandingan pendapatan denda lunas dan tunggakan aktif.
            </p>
          </div>

          <div className="flex items-center justify-center py-2">
            <div className="relative w-44 h-44 flex items-center justify-center">
              <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
                <circle
                  cx="60"
                  cy="60"
                  r="46"
                  fill="none"
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="14"
                />
                {totalFineOverall > 0 && (
                  <>
                    <circle
                      cx="60"
                      cy="60"
                      r="46"
                      fill="none"
                      stroke="#dc2626"
                      strokeWidth="14"
                      strokeDasharray={`${(unpaidPercent / 100) * 289.02} 289.02`}
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r="46"
                      fill="none"
                      stroke="#16a34a"
                      strokeWidth="14"
                      strokeDasharray={`${(paidPercent / 100) * 289.02} 289.02`}
                      strokeDashoffset={-((unpaidPercent / 100) * 289.02)}
                    />
                  </>
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">Total Denda</span>
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                  {formatRupiah(totalFineOverall)}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 shrink-0" />
                <span className="text-slate-600 dark:text-slate-300">Pendapatan Lunas ({data.fines.paidFineCount})</span>
              </div>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {formatRupiah(data.fines.finePaidTotal)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-red-600 shrink-0" />
                <span className="text-slate-600 dark:text-slate-300">Tunggakan Aktif ({data.fines.unpaidFineCount})</span>
              </div>
              <span className="font-mono font-semibold text-red-600 dark:text-red-400 tabular-nums">
                {formatRupiah(data.fines.fineUnpaidTotal)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('fines')}
            className="w-full py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition-colors"
          >
            Kelola Daftar Denda
          </button>
        </div>
      </div>

      {/* Member Gender Pie Chart + PDF Reports Center */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Distribusi Jenis Kelamin Anggota
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Perbandingan jumlah anggota perpustakaan berdasarkan jenis kelamin.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-6 py-2">
            <div className="w-40 h-40 shrink-0">
              <svg viewBox="0 0 120 120" className="w-full h-full" role="img" aria-label="Grafik pie jenis kelamin anggota">
                {genderTotal === 0 ? (
                  <circle cx="60" cy="60" r="48" className="fill-slate-200 dark:fill-slate-800" />
                ) : maleCount === genderTotal ? (
                  <circle cx="60" cy="60" r="48" fill="#2563eb" />
                ) : femaleCount === genderTotal ? (
                  <circle cx="60" cy="60" r="48" fill="#db2777" />
                ) : (
                  <>
                    <path
                      d={`M 60 60 L 60 12 A 48 48 0 ${maleLargeArc} 1 ${maleEndX.toFixed(2)} ${maleEndY.toFixed(2)} Z`}
                      fill="#2563eb"
                      className="stroke-white dark:stroke-slate-900"
                      strokeWidth="1.5"
                    />
                    <path
                      d={`M 60 60 L ${maleEndX.toFixed(2)} ${maleEndY.toFixed(2)} A 48 48 0 ${femaleLargeArc} 1 60 12 Z`}
                      fill="#db2777"
                      className="stroke-white dark:stroke-slate-900"
                      strokeWidth="1.5"
                    />
                  </>
                )}
              </svg>
            </div>

            <div className="w-full space-y-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 shrink-0" />
                  <span className="text-slate-700 dark:text-slate-300">Laki-laki</span>
                </div>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {maleCount} ({malePercent}%)
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-sm bg-pink-600 shrink-0" />
                  <span className="text-slate-700 dark:text-slate-300">Perempuan</span>
                </div>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {femaleCount} ({femalePercent}%)
                </span>
              </div>
              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Total Anggota</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">{genderTotal}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('members')}
            className="w-full py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
          >
            Lihat Data Anggota
          </button>
        </div>

        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Pusat Laporan PDF Perpustakaan
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Cetak dan unduh rekap resmi data anggota, koleksi buku, transaksi peminjaman, dan pengembalian buku dalam format PDF.
            </p>
          </div>

          {pdfFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                pdfFeedback.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
              }`}
            >
              {pdfFeedback.text}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(
              [
                {
                  type: 'members',
                  title: 'Laporan Data Anggota',
                  desc: 'Biodata, barcode anggota, kontak, dan tunggakan aktif.',
                },
                {
                  type: 'books',
                  title: 'Laporan Data Buku',
                  desc: 'Judul, pengarang, ISBN, kategori, lokasi rak, dan stok.',
                },
                {
                  type: 'loans',
                  title: 'Laporan Peminjaman Buku',
                  desc: 'Rekap seluruh transaksi pinjam, durasi, dan jatuh tempo.',
                },
                {
                  type: 'returns',
                  title: 'Laporan Pengembalian Buku',
                  desc: 'Riwayat pengembalian buku beserta rincian denda.',
                },
                {
                  type: 'visits',
                  title: 'Laporan Kunjungan',
                  desc: 'Rekap buku tamu kunjungan (membaca, meminjam, belajar).',
                },
              ] as const
            ).map((rep) => (
              <div
                key={rep.type}
                className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg flex flex-col justify-between gap-3"
              >
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">{rep.title}</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{rep.desc}</p>
                </div>
                <button
                  type="button"
                  disabled={pdfLoading !== null}
                  onClick={() => handleDownloadPdf(rep.type, rep.title)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {pdfLoading === rep.type ? 'Membuat PDF...' : 'Unduh PDF'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* NEW: Monthly Loan & Fine Report Section with Year Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Laporan Peminjaman & Denda Bulanan (Januari–Desember {data.selectedYear})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Rekap bulanan transaksi peminjaman, buku dikembalikan, dan nominal denda berdasarkan filter tahun.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setMonthlyChartMode('circulation')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  monthlyChartMode === 'circulation'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Grafik Peminjaman
              </button>
              <button
                type="button"
                onClick={() => setMonthlyChartMode('fines')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  monthlyChartMode === 'fines'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Grafik Denda (Rp)
              </button>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="dashboard-year-select" className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Tahun:
              </label>
              <select
                id="dashboard-year-select"
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="px-3 py-1.5 text-sm font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {data.availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* 12-Month SVG Chart */}
        <div className="relative pt-2">
          <svg viewBox="0 0 780 210" className="w-full h-52 overflow-visible" role="img" aria-label={`Grafik bulanan tahun ${data.selectedYear}`}>
            {[0, 0.25, 0.5, 0.75, 1].map((step) => {
              const y = 172 - step * 144;
              const maxVal = monthlyChartMode === 'circulation' ? maxMonthlyCirculation : maxMonthlyFine;
              const val = Math.round(step * maxVal);
              const labelText =
                monthlyChartMode === 'circulation'
                  ? String(val)
                  : val >= 1000
                    ? `${Math.round(val / 1000)}rb`
                    : String(val);
              return (
                <g key={step}>
                  <line x1="48" y1={y} x2="768" y2={y} className="stroke-slate-200 dark:stroke-slate-700" strokeWidth="1" />
                  <text x="40" y={y + 4} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                    {labelText}
                  </text>
                </g>
              );
            })}

            {data.monthlyReport.map((m, idx) => {
              const slotW = (768 - 54) / 12;
              const startX = 54 + idx * slotW + 8;
              const barW = 14;
              const gap = 4;

              const bars =
                monthlyChartMode === 'circulation'
                  ? [
                      { val: m.borrowedBooks, color: '#1d4ed8', max: maxMonthlyCirculation },
                      { val: m.returnedBooks, color: '#059669', max: maxMonthlyCirculation },
                    ]
                  : [
                      { val: m.finePaidAmount, color: '#16a34a', max: maxMonthlyFine },
                      { val: m.fineUnpaidAmount, color: '#dc2626', max: maxMonthlyFine },
                    ];

              return (
                <g
                  key={m.month}
                  onMouseEnter={() => setHoveredMonth(idx)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={startX - 5}
                    y={20}
                    width={slotW - 6}
                    height={152}
                    className={hoveredMonth === idx ? 'fill-slate-100 dark:fill-slate-800/70' : 'fill-transparent'}
                    rx="5"
                  />
                  {bars.map((b, bIdx) => {
                    const h = (b.val / b.max) * 144;
                    const x = startX + bIdx * (barW + gap);
                    const y = 172 - h;
                    return (
                      <rect
                        key={bIdx}
                        x={x}
                        y={y}
                        width={barW}
                        height={Math.max(h, b.val > 0 ? 4 : 1)}
                        rx="2"
                        fill={b.val > 0 ? b.color : undefined}
                        className={b.val > 0 ? '' : 'fill-slate-200 dark:fill-slate-700'}
                      />
                    );
                  })}
                  <text
                    x={startX + 16}
                    y={194}
                    textAnchor="middle"
                    className="fill-slate-600 dark:fill-slate-400 text-[11px] font-medium"
                  >
                    {m.monthLabel}
                  </text>
                </g>
              );
            })}
          </svg>

          {hoveredMonth !== null && data.monthlyReport[hoveredMonth] && (
            <div className="mt-2 px-3 py-2 bg-slate-900 dark:bg-slate-800 text-white rounded-lg text-xs flex flex-wrap items-center justify-between gap-3">
              <span className="font-semibold">
                {data.monthlyReport[hoveredMonth].monthLabel} {data.selectedYear}
              </span>
              <div className="flex flex-wrap gap-4 tabular-nums">
                <span>Transaksi: {data.monthlyReport[hoveredMonth].loanTransactions}</span>
                <span>Buku Dipinjam: {data.monthlyReport[hoveredMonth].borrowedBooks}</span>
                <span>Dikembalikan: {data.monthlyReport[hoveredMonth].returnedBooks}</span>
                <span>Denda Lunas: {formatRupiah(data.monthlyReport[hoveredMonth].finePaidAmount)}</span>
                <span>Tunggakan: {formatRupiah(data.monthlyReport[hoveredMonth].fineUnpaidAmount)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Monthly Breakdown Table */}
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-2.5 px-3">Bulan</th>
                <th className="py-2.5 px-3 text-right">Transaksi Pinjam</th>
                <th className="py-2.5 px-3 text-right">Buku Dipinjam</th>
                <th className="py-2.5 px-3 text-right">Buku Kembali</th>
                <th className="py-2.5 px-3 text-right">Item Kena Denda</th>
                <th className="py-2.5 px-3 text-right">Denda Lunas</th>
                <th className="py-2.5 px-3 text-right">Tunggakan</th>
                <th className="py-2.5 px-3 text-right">Total Denda</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {data.monthlyReport.map((m) => (
                <tr key={m.month} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-slate-100">
                    {m.monthLabel} {data.selectedYear}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {m.loanTransactions}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                    {m.borrowedBooks}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {m.returnedBooks}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {m.overdueCount}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatRupiah(m.finePaidAmount)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                    {formatRupiah(m.fineUnpaidAmount)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatRupiah(m.fineTotalAmount)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-slate-100">
                <td className="py-3 px-3">Total Tahun {data.selectedYear}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{annualTotals.loanTransactions}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{annualTotals.borrowedBooks}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{annualTotals.returnedBooks}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">{annualTotals.overdueCount}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatRupiah(annualTotals.finePaidAmount)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                  {formatRupiah(annualTotals.fineUnpaidAmount)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatRupiah(annualTotals.fineTotalAmount)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Overdue Alert Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Buku Lewat Jatuh Tempo (Belum Kembali)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Daftar peminjaman aktif yang telah melewati batas tanggal pengembalian.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('returns')}
            className="px-3.5 py-1.5 text-xs font-medium text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Proses Pengembalian
          </button>
        </div>

        {data.recentOverdue.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Tidak ada buku yang melewati jatuh tempo saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">Kode Transaksi</th>
                  <th className="py-3 px-4">Anggota</th>
                  <th className="py-3 px-4">Judul Buku</th>
                  <th className="py-3 px-4">Jatuh Tempo</th>
                  <th className="py-3 px-4 text-right">Akumulasi Denda</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {data.recentOverdue.map((row) => (
                  <tr key={row.item_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">{row.loan_code}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{row.member_name}</div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">{row.member_code}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{row.book_title}</td>
                    <td className="py-3 px-4 text-xs text-red-600 dark:text-red-400 font-medium tabular-nums">
                      {formatDateId(row.due_date)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-red-600 dark:text-red-400 tabular-nums">
                      {formatRupiah(row.fine_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
