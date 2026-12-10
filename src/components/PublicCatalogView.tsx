import { useEffect, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, LayoutGrid, List, ScanBarcode, Search, UserCheck, X } from 'lucide-react';
import { apiRequest, formatRupiah } from '../lib/api';
import { VISIT_PURPOSES, type Book, type Category, type LibraryVisit, type Rack, type SkinId, type VisitPurpose } from '../types';
import { BookCoverImage } from './BookCoverImage';
import { ThemeSkinPicker } from './ThemeSkinPicker';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface PublicCatalogResponse {
  books: Book[];
  categories: Category[];
  racks: Rack[];
  summary: {
    totalTitles: number;
    totalStock: number;
    availableStock: number;
    categoryCount: number;
    rackCount: number;
    finePerDay: number;
    defaultLoanDays: number;
  };
}

interface PublicCatalogViewProps {
  onOpenLogin: () => void;
  isAuthenticated: boolean;
  onEnterWorkspace: () => void;
  skin: SkinId;
  onSelectSkin: (skin: SkinId) => void;
}

export function PublicCatalogView({
  onOpenLogin,
  isAuthenticated,
  onEnterWorkspace,
  skin,
  onSelectSkin,
}: PublicCatalogViewProps) {
  const [books, setBooks] = useState<Book[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [racks, setRacks] = useState<Rack[]>([]);
  const [summary, setSummary] = useState({
    totalTitles: 0,
    totalStock: 0,
    availableStock: 0,
    categoryCount: 0,
    rackCount: 0,
    finePerDay: 10000,
    defaultLoanDays: 7,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedRack, setSelectedRack] = useState('');
  const [availability, setAvailability] = useState<'all' | 'available' | 'unavailable'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);

  // Public Self Visit Kiosk State
  const [visitSummary, setVisitSummary] = useState({ todayVisitsCount: 0, totalVisitsCount: 0 });
  const [visitMode, setVisitMode] = useState<'member' | 'guest'>('member');
  const [visitMemberCode, setVisitMemberCode] = useState('');
  const [visitGuestName, setVisitGuestName] = useState('');
  const [visitGuestIdentifier, setVisitGuestIdentifier] = useState('');
  const [visitPurpose, setVisitPurpose] = useState<VisitPurpose>('Membaca di Tempat');
  const [visitNotes, setVisitNotes] = useState('');
  const [visitSubmitting, setVisitSubmitting] = useState(false);
  const [visitFeedback, setVisitFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [visitScannerOpen, setVisitScannerOpen] = useState(false);
  const publicBarcodeInputRef = useRef<HTMLInputElement | null>(null);

  const loadVisitSummary = async () => {
    try {
      const res = await apiRequest<{ todayVisitsCount: number; totalVisitsCount: number }>(
        '/api/public/visits/summary',
      );
      setVisitSummary(res);
    } catch {
      // Ignore silent visit summary error
    }
  };

  useEffect(() => {
    loadVisitSummary();
  }, []);

  const recordPublicMemberVisit = async (rawCode: string, refocusInput = false) => {
    const cleanedCode = rawCode.trim().toUpperCase();
    if (!cleanedCode) {
      setVisitFeedback({ type: 'error', text: 'Masukkan atau scan kode barcode anggota perpustakaan.' });
      return;
    }
    setVisitFeedback(null);
    setVisitSubmitting(true);
    try {
      const res = await apiRequest<{ visit: LibraryVisit }>('/api/public/visits', {
        method: 'POST',
        body: {
          member_code: cleanedCode,
          purpose: visitPurpose,
          notes: visitNotes.trim(),
        },
      });
      setVisitMode('member');
      setVisitFeedback({
        type: 'success',
        text: `Selamat datang, ${res.visit.visitor_name}! Kunjungan (${res.visit.visit_code}) untuk "${res.visit.purpose}" otomatis tercatat.`,
      });
      setVisitMemberCode('');
      setVisitNotes('');
      loadVisitSummary();
    } catch (err: unknown) {
      setVisitFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat kunjungan.',
      });
    } finally {
      setVisitSubmitting(false);
      if (refocusInput) {
        window.setTimeout(() => publicBarcodeInputRef.current?.focus(), 40);
      }
    }
  };

  const handlePublicVisitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setVisitFeedback(null);
    if (visitMode === 'member') {
      await recordPublicMemberVisit(visitMemberCode, true);
      return;
    }
    if (visitGuestName.trim().length < 2) {
      setVisitFeedback({ type: 'error', text: 'Masukkan nama lengkap pengunjung minimal 2 karakter.' });
      return;
    }
    setVisitSubmitting(true);
    try {
      const res = await apiRequest<{ visit: LibraryVisit }>('/api/public/visits', {
        method: 'POST',
        body: {
          visitor_name: visitGuestName.trim(),
          visitor_identifier: visitGuestIdentifier.trim(),
          purpose: visitPurpose,
          notes: visitNotes.trim(),
        },
      });
      setVisitFeedback({
        type: 'success',
        text: `Selamat datang, ${res.visit.visitor_name}! Kunjungan (${res.visit.visit_code}) untuk "${res.visit.purpose}" berhasil dicatat.`,
      });
      setVisitGuestName('');
      setVisitGuestIdentifier('');
      setVisitNotes('');
      loadVisitSummary();
    } catch (err: unknown) {
      setVisitFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mencatat kunjungan.',
      });
    } finally {
      setVisitSubmitting(false);
    }
  };

  useEffect(() => {
    let active = true;
    async function loadCatalog() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (selectedCategory) params.set('categoryId', selectedCategory);
        if (selectedRack) params.set('rackId', selectedRack);
        if (availability !== 'all') params.set('availability', availability);

        const data = await apiRequest<PublicCatalogResponse>(
          `/api/public/catalog?${params.toString()}`,
        );
        if (!active) return;
        setBooks(data.books);
        setCategories(data.categories);
        setRacks(data.racks);
        setSummary(data.summary);
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Gagal memuat katalog perpustakaan.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    const timer = window.setTimeout(loadCatalog, 160);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchQuery, selectedCategory, selectedRack, availability]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar Contract: [Brand title, 1 line] - [4 nav links] - [1 primary CTA] */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#beranda"
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            PustakaSekolah
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#katalog"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Katalog Buku
            </a>
            <a
              href="#kunjungan"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Buku Tamu
            </a>
            <a
              href="#rak"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Lokasi Rak
            </a>
            <a
              href="#panduan"
              className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Tata Tertib
            </a>
          </nav>

          <div className="shrink-0">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={onEnterWorkspace}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Buka Panel Petugas
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenLogin}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Masuk Petugas
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Split */}
        <section id="beranda" className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                <p className="text-xs font-medium text-blue-700 dark:text-blue-400 tracking-wide">
                  Perpustakaan Digital Sekolah · Katalog Publik Terpadu
                </p>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.12] [text-wrap:balance]">
                  Temukan buku pelajaran, referensi, dan literasi sekolah dengan cepat.
                </h1>
                <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                  Telusuri ketersediaan stok buku secara langsung, ketahui nomor rak penyimpanan, dan lakukan peminjaman cepat menggunakan kartu barcode anggota di meja layanan petugas.
                </p>

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari judul buku, pengarang, atau ISBN..."
                      className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white dark:focus:bg-slate-800"
                    />
                  </div>
                  <a
                    href="#katalog"
                    className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Jelajahi Katalog
                  </a>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="h-full min-h-[260px] lg:min-h-[340px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800">
                  <img
                    src="/src/assets/images/library_hero_reading_1795318476014.jpg"
                    alt="Ruang baca perpustakaan sekolah modern dengan rak kayu dan meja belajar"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>

            {/* 4-column collection KPI strip below hero */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-10 pt-8 border-t border-slate-200 dark:border-slate-800">
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg">
                <p className="text-xs text-slate-500 dark:text-slate-400">Total Judul Koleksi</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                  {summary.totalTitles}
                </p>
              </div>
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg">
                <p className="text-xs text-slate-500 dark:text-slate-400">Eksemplar Tersedia</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                  {summary.availableStock} <span className="text-sm font-normal text-slate-500 dark:text-slate-400">/ {summary.totalStock}</span>
                </p>
              </div>
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg">
                <p className="text-xs text-slate-500 dark:text-slate-400">Kategori & Rak</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                  {summary.categoryCount} <span className="text-sm font-normal text-slate-500 dark:text-slate-400">Kategori · {summary.rackCount} Rak</span>
                </p>
              </div>
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-lg">
                <p className="text-xs text-slate-500 dark:text-slate-400">Durasi Pinjam Standar</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                  {summary.defaultLoanDays} <span className="text-sm font-normal text-slate-500 dark:text-slate-400">Hari</span>
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Catalog Section */}
        <section id="katalog" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Daftar Katalog Buku</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Menampilkan {books.length} judul buku sesuai filter yang dipilih.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                aria-label="Filter kategori"
                className="px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Semua Kategori</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>

              <select
                value={selectedRack}
                onChange={(e) => setSelectedRack(e.target.value)}
                aria-label="Filter rak"
                className="px-3 py-2 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="">Semua Rak</option>
                {racks.map((rack) => (
                  <option key={rack.id} value={rack.id}>
                    {rack.code} — {rack.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
                {(
                  [
                    { key: 'all', label: 'Semua' },
                    { key: 'available', label: 'Tersedia' },
                    { key: 'unavailable', label: 'Habis' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setAvailability(tab.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      availability === tab.key
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Tampilan kisi"
                  className={`p-1.5 rounded-md transition-colors ${
                    viewMode === 'grid' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  aria-label="Tampilan tabel"
                  className={`p-1.5 rounded-md transition-colors ${
                    viewMode === 'table' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <List className="w-4 h-4" />
                </button>
              </div>

              <ThemeSkinPicker skin={skin} onSelectSkin={onSelectSkin} align="right" />
            </div>
          </div>

          {error && (
            <div className="p-4 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-sm text-red-700 dark:text-red-400">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 animate-pulse space-y-3">
                  <div className="aspect-[3/4] bg-slate-200 dark:bg-slate-800 rounded-lg" />
                  <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                  <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-1/2" />
                </div>
              ))}
            </div>
          ) : books.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Buku tidak ditemukan</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Ubah kata kunci pencarian atau setel ulang filter kategori dan rak.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('');
                  setSelectedRack('');
                  setAvailability('all');
                }}
                className="mt-2 px-4 py-2 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 rounded-lg transition-colors"
              >
                Reset Pencarian
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {books.map((book) => {
                const isAvailable = book.stock_available > 0;
                return (
                  <article
                    key={book.id}
                    onClick={() => setSelectedBook(book)}
                    className="group bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl p-4 flex flex-col cursor-pointer transition-colors"
                  >
                    <div className="aspect-[3/4] rounded-lg overflow-hidden mb-4 border border-slate-100 dark:border-slate-800">
                      <BookCoverImage
                        src={book.cover_url}
                        alt={`Sampul buku ${book.title}`}
                        title={book.title}
                        className="w-full h-full group-hover:scale-[1.02] transition-transform duration-200"
                      />
                    </div>

                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                      <span>{book.category_name}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{book.rack_code}</span>
                    </div>

                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-1.5 line-clamp-2 leading-snug">
                      {book.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 truncate">
                      {book.author} · {book.publisher}
                    </p>

                    <div className="mt-auto pt-4 flex items-center justify-between text-xs border-t border-slate-100 dark:border-slate-800">
                      <span className={isAvailable ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'font-medium text-red-600 dark:text-red-400'}>
                        {isAvailable ? 'Tersedia' : 'Sedang Dipinjam'}
                      </span>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        Stok {book.stock_available}/{book.stock_total}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-4">Judul & Pengarang</th>
                    <th className="py-3 px-4">Penerbit & Tahun</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4">Rak</th>
                    <th className="py-3 px-4 text-right">Ketersediaan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {books.map((book) => (
                    <tr
                      key={book.id}
                      onClick={() => setSelectedBook(book)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{book.title}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{book.author} · ISBN {book.isbn}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {book.publisher} ({book.publish_year})
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{book.category_name}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 dark:text-slate-300">
                        {book.rack_code} · {book.rack_name}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span className={book.stock_available > 0 ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-red-600 dark:text-red-400 font-medium'}>
                          {book.stock_available}/{book.stock_total} eks
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Self Check-In Buku Tamu Kunjungan Perpustakaan */}
        <section id="kunjungan" className="bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 py-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-4">
              <p className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                Buku Tamu Digital Pengunjung
              </p>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                Catat Kunjungan Perpustakaan Anda
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Siswa, guru, atau tamu yang memasuki ruang perpustakaan dapat langsung melakukan registrasi kunjungan mandiri dengan memindai kartu barcode anggota atau mengisi nama pengunjung beserta tujuan kedatangan.
              </p>

              <div className="grid grid-cols-2 gap-4 pt-2">
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Kunjungan Hari Ini</p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                    {visitSummary.todayVisitsCount}
                  </p>
                </div>
                <div className="p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total Kunjungan Tercatat</p>
                  <p className="text-2xl font-bold text-blue-700 dark:text-blue-400 mt-1 tabular-nums">
                    {visitSummary.totalVisitsCount}
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Formulir Kunjungan Perpustakaan
                  </h3>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setVisitMode('member')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      visitMode === 'member'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Kartu Anggota
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisitMode('guest')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      visitMode === 'guest'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Tamu / Non-Anggota
                  </button>
                </div>
              </div>

              {visitFeedback && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                    visitFeedback.type === 'success'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{visitFeedback.text}</span>
                </div>
              )}

              <form onSubmit={handlePublicVisitSubmit} className="space-y-4">
                {visitMode === 'member' ? (
                  <div>
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1.5">
                      Kode Barcode Anggota (Scan / Enter Otomatis Tercatat)
                    </label>
                    <div className="flex gap-2">
                      <input
                        ref={publicBarcodeInputRef}
                        type="text"
                        value={visitMemberCode}
                        onChange={(e) => setVisitMemberCode(e.target.value)}
                        placeholder="Scan barcode atau ketik kode lalu Enter: LIB-2026-0001"
                        className="flex-1 px-3 py-2 text-sm font-mono uppercase bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="button"
                        onClick={() => setVisitScannerOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-lg hover:bg-blue-100 whitespace-nowrap"
                      >
                        <ScanBarcode className="w-4 h-4" />
                        Alat Scanner
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                        Nama Lengkap
                      </label>
                      <input
                        type="text"
                        required
                        value={visitGuestName}
                        onChange={(e) => setVisitGuestName(e.target.value)}
                        placeholder="Nama pengunjung"
                        className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1">
                        Kelas / Unit / Asal
                      </label>
                      <input
                        type="text"
                        value={visitGuestIdentifier}
                        onChange={(e) => setVisitGuestIdentifier(e.target.value)}
                        placeholder="Contoh: Kelas X MIPA 1"
                        className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300 block mb-1.5">
                    Tujuan Kunjungan
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {VISIT_PURPOSES.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setVisitPurpose(p)}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors ${
                          visitPurpose === p
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={visitNotes}
                    onChange={(e) => setVisitNotes(e.target.value)}
                    placeholder="Catatan singkat (opsional)"
                    className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={visitSubmitting}
                    className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {visitSubmitting ? 'Menyimpan...' : 'Catat Kunjungan'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>

        {/* Services & Rack Map + Rules */}
        <section id="layanan" className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 py-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-2 gap-10">
            <div id="rak" className="space-y-4">
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Daftar Rak Penyimpanan</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Gunakan kode rak untuk menemukan posisi buku fisik secara langsung di ruang perpustakaan.
              </p>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {racks.map((rack) => (
                  <div key={rack.id} className="px-4 py-3 flex items-center justify-between gap-4 bg-white dark:bg-slate-900">
                    <div>
                      <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">{rack.code}</span>
                      <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{rack.name}</span>
                    </div>
                    <span className="text-xs text-slate-500 dark:text-slate-400 text-right">{rack.location}</span>
                  </div>
                ))}
              </div>
            </div>

            <div id="panduan" className="space-y-4">
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Ketentuan Peminjaman & Denda</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Prosedur layanan sirkulasi perpustakaan sekolah untuk siswa, guru, dan petugas.
              </p>
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-5 bg-slate-50 dark:bg-slate-800/50 space-y-3 text-sm text-slate-700 dark:text-slate-300">
                <div className="flex justify-between gap-4 pb-2.5 border-b border-slate-200 dark:border-slate-700">
                  <span className="text-slate-600 dark:text-slate-400">Jam Operasional Layanan</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">Senin–Jumat, 07.30–15.30 WIB</span>
                </div>
                <div className="flex justify-between gap-4 pb-2.5 border-b border-slate-200 dark:border-slate-700">
                  <span className="text-slate-600 dark:text-slate-400">Durasi Pinjam Standar</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">{summary.defaultLoanDays} Hari (Dapat disesuaikan per buku)</span>
                </div>
                <div className="flex justify-between gap-4 pb-2.5 border-b border-slate-200 dark:border-slate-700">
                  <span className="text-slate-600 dark:text-slate-400">Tarif Denda Keterlambatan</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">{formatRupiah(summary.finePerDay)} / hari / buku</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-slate-600 dark:text-slate-400">Identitas Peminjam</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">Scan Kartu Barcode Anggota</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <span>PustakaSekolah · Sistem Manajemen Perpustakaan Digital Sekolah</span>
          <span>Akses Katalog Terbuka · Layanan Sirkulasi Terintegrasi Barcode</span>
        </div>
      </footer>

      {/* Book Detail Modal */}
      {selectedBook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Detail Informasi Buku</h3>
              <button
                type="button"
                onClick={() => setSelectedBook(null)}
                className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
                aria-label="Tutup detail"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 grid grid-cols-1 sm:grid-cols-12 gap-6">
              <div className="sm:col-span-4 aspect-[3/4] rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800">
                <BookCoverImage
                  src={selectedBook.cover_url}
                  alt={selectedBook.title}
                  title={selectedBook.title}
                  className="w-full h-full"
                />
              </div>
              <div className="sm:col-span-8 space-y-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedBook.category_name} · Rak {selectedBook.rack_code}
                  </p>
                  <h4 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">{selectedBook.title}</h4>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">Oleh {selectedBook.author}</p>
                </div>

                <dl className="grid grid-cols-2 gap-3 text-xs border-t border-b border-slate-200 dark:border-slate-800 py-4">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Penerbit</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">{selectedBook.publisher}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Tahun Terbit</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">{selectedBook.publish_year}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">ISBN</dt>
                    <dd className="font-mono font-medium text-slate-900 dark:text-slate-100 mt-0.5">{selectedBook.isbn}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Lokasi Rak</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                      {selectedBook.rack_code} ({selectedBook.rack_name})
                    </dd>
                  </div>
                </dl>

                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Status Ketersediaan</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      selectedBook.stock_available > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {selectedBook.stock_available > 0
                      ? `Tersedia (${selectedBook.stock_available} dari ${selectedBook.stock_total} eksemplar)`
                      : 'Stok Sedang Dipinjam Semua'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      <BarcodeScannerModal
        isOpen={visitScannerOpen}
        onClose={() => setVisitScannerOpen(false)}
        onDetected={(code) => {
          void recordPublicMemberVisit(code, false);
        }}
        title="Scan Barcode Anggota — Alat Scanner (Buku Tamu)"
        description="Arahkan alat barcode scanner ke kartu anggota atau ketik kode lalu tekan Enter. Kunjungan Anda akan langsung tercatat secara otomatis."
        submitLabel="Catat Otomatis"
      />
    </div>
  );
}
