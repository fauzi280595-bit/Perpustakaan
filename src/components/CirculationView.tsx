import { useEffect, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  FileText,
  Mail,
  Plus,
  ScanBarcode,
  Search,
  Send,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { addDaysIso, apiRequest, formatDateId, formatRupiah } from '../lib/api';
import { exportLibraryReportPdf } from '../lib/pdfReports';
import type {
  Book,
  EmailLogRecord,
  EmailNotificationSettings,
  FineRecord,
  Loan,
  Member,
} from '../types';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { BookCoverImage } from './BookCoverImage';

interface CartBookItem {
  book: Book;
  duration_days: number;
}

interface BorrowingViewProps {
  token: string;
}

export function BorrowingView({ token }: BorrowingViewProps) {
  const [members, setMembers] = useState<Member[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [defaultDuration, setDefaultDuration] = useState(7);

  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [bookSearch, setBookSearch] = useState('');
  const [cart, setCart] = useState<CartBookItem[]>([]);
  const [notes, setNotes] = useState('');

  const [scannerOpen, setScannerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [recentLoans, setRecentLoans] = useState<Loan[]>([]);

  const loadData = async () => {
    try {
      const [mRes, bRes, sRes, lRes] = await Promise.all([
        apiRequest<{ members: Member[] }>('/api/members', { token }),
        apiRequest<{ books: Book[] }>('/api/books', { token }),
        apiRequest<{ default_loan_days: number }>('/api/settings', { token }),
        apiRequest<{ loans: Loan[] }>('/api/loans?filter=active', { token }),
      ]);
      setMembers(mRes.members);
      setBooks(bRes.books);
      setDefaultDuration(sRes.default_loan_days || 7);
      setRecentLoans(lRes.loans.slice(0, 5));
    } catch {
      // Handled per interaction
    }
  };

  useEffect(() => {
    loadData();
  }, [token]);

  const handleBarcodeDetected = async (code: string) => {
    setFeedback(null);
    try {
      const res = await apiRequest<{ member: Member }>(
        `/api/members/lookup/${encodeURIComponent(code)}`,
        { token },
      );
      setSelectedMember(res.member);
      setMemberSearch(`${res.member.member_code} — ${res.member.name}`);
      setFeedback({
        type: 'success',
        text: `Anggota terdeteksi melalui barcode: ${res.member.name} (${res.member.member_code}).`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Barcode anggota tidak ditemukan.',
      });
    }
  };

  const filteredMembers = memberSearch.trim()
    ? members.filter((m) => {
        const q = memberSearch.toLowerCase();
        return (
          m.name.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q) ||
          m.member_code.toLowerCase().includes(q) ||
          String(m.id) === q
        );
      })
    : members.slice(0, 6);

  const availableBooks = books.filter((b) => {
    if (b.stock_available <= 0) return false;
    if (!bookSearch.trim()) return true;
    const q = bookSearch.toLowerCase();
    return (
      b.title.toLowerCase().includes(q) ||
      b.author.toLowerCase().includes(q) ||
      b.isbn.toLowerCase().includes(q)
    );
  });

  const addBookToCart = (book: Book) => {
    if (cart.some((c) => c.book.id === book.id)) return;
    setCart((prev) => [...prev, { book, duration_days: defaultDuration }]);
  };

  const updateCartDuration = (bookId: number, duration: number) => {
    const safeDuration = Math.max(1, Math.min(90, duration || 1));
    setCart((prev) =>
      prev.map((item) => (item.book.id === bookId ? { ...item, duration_days: safeDuration } : item)),
    );
  };

  const removeFromCart = (bookId: number) => {
    setCart((prev) => prev.filter((item) => item.book.id !== bookId));
  };

  const todayIso = new Date().toISOString().slice(0, 10);

  const handleSubmitLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) {
      setFeedback({ type: 'error', text: 'Pilih atau scan barcode anggota peminjam terlebih dahulu.' });
      return;
    }
    if (cart.length === 0) {
      setFeedback({ type: 'error', text: 'Tambahkan minimal satu buku ke daftar pinjaman.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ loan: Loan }>('/api/loans', {
        method: 'POST',
        token,
        body: {
          member_id: selectedMember.id,
          notes,
          items: cart.map((c) => ({
            book_id: c.book.id,
            duration_days: c.duration_days,
          })),
        },
      });
      setFeedback({
        type: 'success',
        text: `Transaksi ${res.loan.loan_code} berhasil dicatat (${res.loan.items.length} buku). Stok buku otomatis dikurangi.`,
      });
      setCart([]);
      setNotes('');
      setSelectedMember(null);
      setMemberSearch('');
      await loadData();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan transaksi peminjaman.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Transaksi Peminjaman Buku</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Scan barcode kartu anggota menggunakan alat scanner atau cari manual, lalu pilih satu atau lebih buku.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportLibraryReportPdf('loans', token)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            Laporan Peminjaman (PDF)
          </button>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ScanBarcode className="w-4 h-4" />
            Scan Barcode Anggota
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Member Picker & Available Books */}
        <div className="xl:col-span-7 space-y-6">
          {/* Step 1: Member Selection */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">1. Identifikasi Anggota Peminjam</h3>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Gunakan Alat Scanner
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Ketik Nama, Email, atau Kode Barcode Anggota (misal LIB-2026-0001)..."
                className="w-full pl-10 pr-4 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {selectedMember ? (
              <div className="p-3.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 rounded-lg flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <UserCheck className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{selectedMember.name}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 font-mono truncate">
                      {selectedMember.member_code} · {selectedMember.email}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMember(null);
                    setMemberSearch('');
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-md whitespace-nowrap shrink-0"
                >
                  Ganti
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-48 overflow-y-auto">
                {filteredMembers.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500 dark:text-slate-400 text-center">Anggota tidak ditemukan.</p>
                ) : (
                  filteredMembers.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedMember(m);
                        setMemberSearch(`${m.member_code} — ${m.name}`);
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{m.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{m.email}</p>
                      </div>
                      <span className="text-xs font-mono text-slate-700 dark:text-slate-300 shrink-0">{m.member_code}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Step 2: Select Multiple Books */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">2. Pilih Buku (Bisa Lebih dari Satu)</h3>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={bookSearch}
                  onChange={(e) => setBookSearch(e.target.value)}
                  placeholder="Cari judul / ISBN..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-80 overflow-y-auto">
              {availableBooks.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                  Tidak ada buku tersedia yang cocok dengan pencarian.
                </p>
              ) : (
                availableBooks.map((book) => {
                  const inCart = cart.some((c) => c.book.id === book.id);
                  return (
                    <div
                      key={book.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-12 rounded overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                          <BookCoverImage
                            src={book.cover_url}
                            alt={book.title}
                            title={book.title}
                            className="w-full h-full"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">{book.title}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {book.author} · Rak {book.rack_code} · Tersedia{' '}
                            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">{book.stock_available}</span>
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={inCart}
                        onClick={() => addBookToCart(book)}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                          inCart
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-default'
                            : 'bg-slate-900 dark:bg-blue-700 text-white hover:bg-slate-800 dark:hover:bg-blue-800'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {inCart ? 'Dipilih' : 'Tambah'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right: Loan Cart & Confirmation */}
        <div className="xl:col-span-5 space-y-6">
          <form onSubmit={handleSubmitLoan} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">3. Rincian & Lama Pinjam per Buku</h3>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">{cart.length} buku</span>
            </div>

            {cart.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                Belum ada buku dipilih. Klik tombol <strong>Tambah</strong> pada daftar buku di sebelah kiri.
              </div>
            ) : (
              <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                {cart.map((item) => {
                  const dueDate = addDaysIso(todayIso, item.duration_days);
                  return (
                    <div key={item.book.id} className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{item.book.title}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">Rak {item.book.rack_code}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFromCart(item.book.id)}
                          className="p-1 text-slate-400 dark:text-slate-500 hover:text-red-600 dark:hover:text-red-400 rounded"
                          aria-label="Hapus buku"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-600 dark:text-slate-400">Durasi:</span>
                          {[7, 14].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => updateCartDuration(item.book.id, preset)}
                              className={`px-2 py-1 rounded border font-mono ${
                                item.duration_days === preset
                                  ? 'bg-blue-700 text-white border-blue-700'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {preset}h
                            </button>
                          ))}
                          <input
                            type="number"
                            min={1}
                            max={90}
                            value={item.duration_days}
                            onChange={(e) => updateCartDuration(item.book.id, Number(e.target.value))}
                            className="w-14 px-2 py-1 text-center font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded"
                            aria-label="Lama pinjam hari"
                          />
                          <span className="text-slate-500 dark:text-slate-400">hari</span>
                        </div>
                        <span className="text-slate-700 dark:text-slate-300 tabular-nums">
                          Tempo: <strong>{formatDateId(dueDate)}</strong>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-1.5 pt-2">
              <label htmlFor="loan-notes" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Catatan Transaksi (Opsional)
              </label>
              <input
                id="loan-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Misal: Keperluan tugas akhir semester"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !selectedMember || cart.length === 0}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors"
            >
              {submitting ? 'Menyimpan Transaksi...' : 'Simpan Transaksi Peminjaman'}
            </button>
          </form>

          {/* Recent Active Loans */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Peminjaman Aktif Terbaru</h3>
            {recentLoans.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Belum ada peminjaman aktif.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {recentLoans.map((loan) => (
                  <div key={loan.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {loan.loan_code} · {loan.member_name}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400 truncate">
                        {loan.items.length} buku · Pinjam {formatDateId(loan.loan_date)}
                      </p>
                    </div>
                    <span className="font-mono text-slate-700 dark:text-slate-300 shrink-0">{loan.member_code}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={handleBarcodeDetected}
        sampleMembers={members}
        title="Scan Barcode Anggota — Alat Scanner (Peminjaman)"
      />
    </div>
  );
}

interface ReturnsViewProps {
  token: string;
}

export function ReturnsView({ token }: ReturnsViewProps) {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [finePerDay, setFinePerDay] = useState(10000);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<'active' | 'overdue' | 'returned' | 'all'>('active');
  const [loading, setLoading] = useState(true);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadLoans = async (q = searchQuery, currentFilter = filter) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ filter: currentFilter });
      if (q.trim()) params.set('q', q.trim());

      const [lRes, mRes, sRes] = await Promise.all([
        apiRequest<{ loans: Loan[] }>(`/api/loans?${params.toString()}`, { token }),
        apiRequest<{ members: Member[] }>('/api/members', { token }),
        apiRequest<{ fine_per_day: number }>('/api/settings', { token }),
      ]);
      setLoans(lRes.loans);
      setMembers(mRes.members);
      setFinePerDay(sRes.fine_per_day);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat daftar transaksi.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => loadLoans(searchQuery, filter), 150);
    return () => window.clearTimeout(timer);
  }, [token, searchQuery, filter]);

  const handleReturnItem = async (loanId: number, itemId?: number) => {
    const key = itemId ? `item-${itemId}` : `loan-${loanId}`;
    setProcessingId(key);
    setFeedback(null);
    try {
      await apiRequest(`/api/loans/${loanId}/return`, {
        method: 'POST',
        token,
        body: itemId ? { item_id: itemId } : {},
      });
      setFeedback({
        type: 'success',
        text: itemId
          ? 'Buku berhasil dikembalikan dan stok perpustakaan telah diperbarui.'
          : 'Semua buku dalam transaksi berhasil dikembalikan.',
      });
      await loadLoans();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses pengembalian.',
      });
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Pengembalian Buku</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Scan barcode anggota atau cari transaksi peminjaman untuk memproses pengembalian & menghitung denda otomatis ({formatRupiah(finePerDay)}/hari).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportLibraryReportPdf('returns', token)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            Laporan Pengembalian (PDF)
          </button>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ScanBarcode className="w-4 h-4" />
            Scan Barcode Anggota
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari kode transaksi, nama anggota, barcode, atau judul buku..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          {(
            [
              { key: 'active', label: 'Aktif Dipinjam' },
              { key: 'overdue', label: 'Jatuh Tempo' },
              { key: 'returned', label: 'Selesai' },
              { key: 'all', label: 'Semua' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.key
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-36 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : loans.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Tidak ditemukan transaksi peminjaman yang sesuai dengan filter.
        </div>
      ) : (
        <div className="space-y-4">
          {loans.map((loan) => {
            const activeItems = loan.items.filter((i) => i.returned_at === null);
            return (
              <div key={loan.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{loan.loan_code}</span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{loan.member_name}</span>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">({loan.member_code})</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Tanggal Pinjam: {formatDateId(loan.loan_date)}
                      {loan.notes ? ` · Catatan: ${loan.notes}` : ''}
                    </p>
                  </div>

                  {activeItems.length > 1 && (
                    <button
                      type="button"
                      disabled={processingId === `loan-${loan.id}`}
                      onClick={() => handleReturnItem(loan.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Kembalikan Semua ({activeItems.length})
                    </button>
                  )}
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {loan.items.map((item) => {
                    const isOverdue = item.status === 'Jatuh Tempo';
                    const isReturned = item.returned_at !== null;
                    return (
                      <div
                        key={item.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.book_title}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Rak <span className="font-mono">{item.rack_code}</span> · Durasi {item.duration_days} hari · Jatuh Tempo:{' '}
                            <span className={isOverdue ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-slate-700 dark:text-slate-300 font-medium'}>
                              {formatDateId(item.due_date)}
                            </span>
                            {isReturned && ` · Dikembalikan: ${formatDateId(item.returned_at)}`}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-4">
                          <div className="text-right">
                            <span
                              className={`text-xs font-semibold block ${
                                isReturned
                                  ? 'text-slate-600 dark:text-slate-400'
                                  : isOverdue
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {item.status}
                            </span>
                            {item.fine_amount > 0 && (
                              <span className="text-xs font-mono text-red-600 dark:text-red-400 tabular-nums">
                                Denda {formatRupiah(item.fine_amount)} ({item.fine_status})
                              </span>
                            )}
                          </div>

                          {!isReturned && (
                            <button
                              type="button"
                              disabled={processingId === `item-${item.id}`}
                              onClick={() => handleReturnItem(loan.id, item.id)}
                              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              {processingId === `item-${item.id}` ? 'Memproses...' : 'Konfirmasi Kembali'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => setSearchQuery(code)}
        sampleMembers={members}
        title="Scan Barcode Anggota — Alat Scanner (Pengembalian)"
      />
    </div>
  );
}

interface FinesViewProps {
  token: string;
}

export function FinesView({ token }: FinesViewProps) {
  const [fines, setFines] = useState<FineRecord[]>([]);
  const [totals, setTotals] = useState({ totalUnpaid: 0, totalPaid: 0 });
  const [finePerDay, setFinePerDay] = useState(10000);
  const [statusFilter, setStatusFilter] = useState<'all' | 'Di Denda' | 'Lunas'>('all');
  const [loading, setLoading] = useState(true);
  const [payingId, setPayingId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [notificationSettings, setNotificationSettings] = useState<EmailNotificationSettings>({
    autoEmailEnabled: true,
    emailReminderIntervalHours: 24,
    libraryName: 'Perpustakaan Digital Sekolah',
    smtpConfigured: false,
  });
  const [emailLogs, setEmailLogs] = useState<EmailLogRecord[]>([]);
  const [runningAuto, setRunningAuto] = useState(false);

  const [reminderTarget, setReminderTarget] = useState<FineRecord | null>(null);
  const [reminderSubject, setReminderSubject] = useState('');
  const [reminderMessage, setReminderMessage] = useState('');
  const [sendingReminder, setSendingReminder] = useState(false);

  const loadFinesAndLogs = async (filter = statusFilter) => {
    setLoading(true);
    try {
      const [finesRes, logsRes] = await Promise.all([
        apiRequest<{
          fines: FineRecord[];
          totals: { totalUnpaid: number; totalPaid: number };
          finePerDay: number;
          notificationSettings?: EmailNotificationSettings;
        }>(`/api/fines?status=${encodeURIComponent(filter)}`, { token }),
        apiRequest<{
          logs: EmailLogRecord[];
          settings: EmailNotificationSettings;
        }>('/api/notifications/logs', { token }),
      ]);
      setFines(finesRes.fines);
      setTotals(finesRes.totals);
      setFinePerDay(finesRes.finePerDay);
      if (finesRes.notificationSettings) {
        setNotificationSettings(finesRes.notificationSettings);
      } else if (logsRes.settings) {
        setNotificationSettings(logsRes.settings);
      }
      setEmailLogs(logsRes.logs);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat data denda dan riwayat email.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFinesAndLogs(statusFilter);
  }, [token, statusFilter]);

  const handleMarkPaid = async (itemId: number) => {
    setPayingId(itemId);
    setFeedback(null);
    try {
      await apiRequest(`/api/fines/${itemId}/pay`, { method: 'POST', token });
      setFeedback({ type: 'success', text: 'Pembayaran denda berhasil dicatat sebagai Lunas.' });
      await loadFinesAndLogs(statusFilter);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat pembayaran denda.',
      });
    } finally {
      setPayingId(null);
    }
  };

  const openReminderModal = (row: FineRecord) => {
    const isOverdueUnreturned = !row.returned_at && row.loan_status === 'Jatuh Tempo';
    const category =
      isOverdueUnreturned && row.fine_amount > 0
        ? 'Jatuh Tempo & Denda'
        : isOverdueUnreturned
          ? 'Jatuh Tempo'
          : 'Denda';

    setReminderTarget(row);
    setReminderSubject(`[${notificationSettings.libraryName}] Pengingat ${category} — ${row.book_title}`);
    setReminderMessage(
      [
        `Halo ${row.member_name} (${row.member_code}),`,
        '',
        `Kami mengingatkan terkait catatan peminjaman buku Anda di ${notificationSettings.libraryName}:`,
        `- Kode Transaksi : ${row.loan_code}`,
        `- Judul Buku     : ${row.book_title}`,
        `- Jatuh Tempo    : ${formatDateId(row.due_date)}`,
        `- Status Buku    : ${row.returned_at ? `Sudah dikembalikan (${formatDateId(row.returned_at)})` : 'Belum dikembalikan (Jatuh Tempo)'}`,
        `- Keterlambatan  : ${row.days_late} hari`,
        `- Nominal Denda  : ${formatRupiah(row.fine_amount)} (${row.fine_status})`,
        '',
        row.returned_at
          ? 'Mohon segera menyelesaikan pembayaran denda keterlambatan di meja petugas perpustakaan.'
          : 'Mohon segera mengembalikan buku ke perpustakaan dan menyelesaikan administrasi denda agar tidak terus bertambah.',
        '',
        `Terima kasih,`,
        `Petugas ${notificationSettings.libraryName}`,
      ].join('\n'),
    );
  };

  const handleSendManualReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reminderTarget) return;
    setSendingReminder(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ log: EmailLogRecord }>(`/api/fines/${reminderTarget.id}/remind`, {
        method: 'POST',
        token,
        body: {
          subject: reminderSubject,
          message: reminderMessage,
        },
      });
      setReminderTarget(null);
      if (res.log.status === 'Terkirim') {
        setFeedback({
          type: 'success',
          text: `Email pengingat berhasil dikirim ke ${res.log.recipient_email}.`,
        });
      } else if (res.log.status === 'Simulasi') {
        setFeedback({
          type: 'success',
          text: `Pengingat ke ${res.log.recipient_email} dicatat dalam mode simulasi (atur variabel SMTP_* di .env untuk pengiriman email langsung).`,
        });
      } else {
        setFeedback({
          type: 'error',
          text: `Pengiriman email ke ${res.log.recipient_email} gagal: ${res.log.error_message}`,
        });
      }
      await loadFinesAndLogs(statusFilter);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim email pengingat.',
      });
    } finally {
      setSendingReminder(false);
    }
  };

  const handleRunAutomaticNotifications = async () => {
    setRunningAuto(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        summary: {
          checkedMembers: number;
          sentCount: number;
          simulatedCount: number;
          skippedCooldownCount: number;
          failedCount: number;
          smtpConfigured: boolean;
        };
      }>('/api/notifications/run-auto', {
        method: 'POST',
        token,
        body: { force: true },
      });
      const s = res.summary;
      if (s.checkedMembers === 0) {
        setFeedback({
          type: 'success',
          text: 'Tidak ada anggota dengan buku jatuh tempo atau tunggakan denda aktif saat ini.',
        });
      } else {
        setFeedback({
          type: s.failedCount > 0 && s.sentCount === 0 && s.simulatedCount === 0 ? 'error' : 'success',
          text: `Pemeriksaan ${s.checkedMembers} anggota selesai: ${s.sentCount} terkirim via SMTP, ${s.simulatedCount} dicatat simulasi, ${s.failedCount} gagal.`,
        });
      }
      await loadFinesAndLogs(statusFilter);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menjalankan notifikasi email otomatis.',
      });
    } finally {
      setRunningAuto(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Daftar &amp; Status Denda</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Kalkulasi otomatis keterlambatan × tarif aktif <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{formatRupiah(finePerDay)}/hari</span> serta pengingat email anggota.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          {(
            [
              { key: 'all', label: 'Semua' },
              { key: 'Di Denda', label: 'Di Denda' },
              { key: 'Lunas', label: 'Lunas' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.key
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Automatic Email Notification Status & Trigger Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 shrink-0">
            <BellRing className="w-4 h-4" />
          </div>
          <div className="text-xs space-y-0.5">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Notifikasi Email Otomatis:{' '}
              <span className={notificationSettings.autoEmailEnabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}>
                {notificationSettings.autoEmailEnabled
                  ? `Aktif (jeda ${notificationSettings.emailReminderIntervalHours} jam per anggota)`
                  : 'Nonaktif'}
              </span>
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              {notificationSettings.smtpConfigured
                ? 'Server SMTP terhubung: pengingat dikirim langsung ke email anggota yang memiliki buku jatuh tempo atau denda.'
                : 'Mode Simulasi aktif (SMTP_HOST/SMTP_USER/SMTP_PASS belum dikonfigurasi di .env). Pengingat tetap dicatat di riwayat email.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={runningAuto}
          onClick={handleRunAutomaticNotifications}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          {runningAuto ? 'Mengirim...' : 'Jalankan Pengingat Otomatis'}
        </button>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Tunggakan Belum Dibayar (Di Denda)</p>
          <p className="text-2xl font-bold text-red-600 dark:text-red-400 font-mono tabular-nums mt-1">
            {formatRupiah(totals.totalUnpaid)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Pendapatan Denda Terbayar (Lunas)</p>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums mt-1">
            {formatRupiah(totals.totalPaid)}
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Memuat data denda...</div>
        ) : fines.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Tidak ada catatan denda atau buku jatuh tempo untuk filter yang dipilih.
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">Transaksi &amp; Anggota</th>
                <th className="py-3 px-4">Judul Buku</th>
                <th className="py-3 px-4">Jatuh Tempo</th>
                <th className="py-3 px-4 text-right">Keterlambatan</th>
                <th className="py-3 px-4 text-right">Nominal Denda</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {fines.map((row) => {
                const isActionable = row.fine_status !== 'Lunas';
                const statusLabel =
                  row.fine_status === 'Lunas'
                    ? 'Lunas'
                    : row.fine_status === 'Di Denda'
                      ? 'Di Denda'
                      : row.loan_status;
                return (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{row.member_name}</div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {row.member_code} · {row.loan_code}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{row.member_email}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{row.book_title}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      <div>Tempo: {formatDateId(row.due_date)}</div>
                      <div>{row.returned_at ? `Kembali: ${formatDateId(row.returned_at)}` : 'Belum kembali'}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {row.days_late} hari
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatRupiah(row.fine_amount)}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={
                          row.fine_status === 'Lunas'
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : 'font-semibold text-red-600 dark:text-red-400'
                        }
                      >
                        {statusLabel}
                      </span>
                      {row.fine_paid_at && (
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                          Lunas: {formatDateId(row.fine_paid_at)}
                        </div>
                      )}
                      {row.last_reminded_at && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Diingatkan: {formatDateId(row.last_reminded_at)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {isActionable && (
                          <button
                            type="button"
                            onClick={() => openReminderModal(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            Kirim Pengingat
                          </button>
                        )}
                        {row.fine_status === 'Di Denda' && row.fine_amount > 0 ? (
                          <button
                            type="button"
                            disabled={payingId === row.id}
                            onClick={() => handleMarkPaid(row.id)}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                          >
                            {payingId === row.id ? 'Menyimpan...' : 'Tandai Lunas'}
                          </button>
                        ) : !isActionable ? (
                          <span className="text-xs text-slate-400 dark:text-slate-500">Selesai</span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Email Notification History Log */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Riwayat Notifikasi Email (Otomatis &amp; Manual)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Catatan pengiriman email pengingat keterlambatan dan tagihan denda kepada anggota.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {emailLogs.length} catatan terbaru
          </span>
        </div>

        {emailLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada riwayat notifikasi email yang dikirim.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-4">Penerima</th>
                  <th className="py-2.5 px-4">Jenis &amp; Kategori</th>
                  <th className="py-2.5 px-4">Subjek &amp; Ringkasan</th>
                  <th className="py-2.5 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {emailLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {log.sent_at}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{log.recipient_name}</div>
                      <div className="text-slate-500 dark:text-slate-400">{log.recipient_email}</div>
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">{log.trigger_type}</div>
                      <div className="text-slate-500 dark:text-slate-400">{log.category}</div>
                    </td>
                    <td className="py-2.5 px-4 max-w-md">
                      <div className="font-medium text-slate-800 dark:text-slate-200 truncate">{log.subject}</div>
                      {log.error_message && (
                        <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">{log.error_message}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          log.status === 'Terkirim'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : log.status === 'Simulasi'
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Manual Email Reminder Compose Modal */}
      {reminderTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Kirim Pengingat Email ke Anggota
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Tujuan: <span className="font-medium text-slate-800 dark:text-slate-200">{reminderTarget.member_name}</span> ({reminderTarget.member_email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReminderTarget(null)}
                className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                aria-label="Tutup modal pengingat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSendManualReminder} className="p-6 space-y-4">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Subjek Email</label>
                <input
                  type="text"
                  required
                  value={reminderSubject}
                  onChange={(e) => setReminderSubject(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Isi Pesan Pengingat</label>
                <textarea
                  rows={10}
                  required
                  value={reminderMessage}
                  onChange={(e) => setReminderMessage(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono leading-relaxed bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReminderTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={sendingReminder}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingReminder ? 'Mengirim...' : 'Kirim Pengingat Email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
