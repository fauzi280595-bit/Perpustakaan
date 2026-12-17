export type UserRole = 'super_admin' | 'admin';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthStatus {
  needsSetup: boolean;
  envConfigured: boolean;
}

export interface Category {
  id: number;
  name: string;
  description: string;
  book_count?: number;
  created_at?: string;
}

export interface Rack {
  id: number;
  code: string;
  name: string;
  location: string;
  book_count?: number;
  created_at?: string;
}

export interface Book {
  id: number;
  title: string;
  author: string;
  publisher: string;
  isbn: string;
  publish_year: number;
  cover_url: string;
  category_id: number;
  category_name: string;
  rack_id: number;
  rack_code: string;
  rack_name: string;
  rack_location?: string;
  stock_total: number;
  stock_available: number;
  created_at?: string;
}

export interface Member {
  id: number;
  member_code: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  birth_date: string;
  gender: 'Laki-laki' | 'Perempuan';
  created_date?: string;
  active_loans_count?: number;
  unpaid_fines_total?: number;
  created_at?: string;
}

export interface LoanItem {
  id: number;
  loan_id: number;
  loan_code?: string;
  loan_date?: string;
  member_id?: number;
  member_code?: string;
  member_name?: string;
  member_email?: string;
  member_phone?: string;
  book_id: number;
  book_title: string;
  book_author: string;
  book_isbn: string;
  book_cover: string;
  rack_code: string;
  duration_days: number;
  due_date: string;
  returned_at: string | null;
  status: 'Normal' | 'Jatuh Tempo' | 'Dikembalikan';
  fine_amount: number;
  fine_status: 'Tidak Ada' | 'Di Denda' | 'Lunas';
  fine_paid_at: string | null;
}

export interface Loan {
  id: number;
  loan_code: string;
  member_id: number;
  member_code: string;
  member_name: string;
  member_email: string;
  member_phone: string;
  staff_id: number | null;
  staff_name: string | null;
  loan_date: string;
  notes: string;
  created_at: string;
  items: LoanItem[];
}

export interface FineRecord {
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
  days_late: number;
  last_reminded_at?: string | null;
}

export interface EmailNotificationSettings {
  autoEmailEnabled: boolean;
  emailReminderIntervalHours: number;
  libraryName: string;
  smtpConfigured: boolean;
}

export interface EmailLogRecord {
  id: number;
  member_id: number | null;
  loan_item_id: number | null;
  recipient_email: string;
  recipient_name: string;
  trigger_type: 'Otomatis' | 'Manual';
  category: string;
  subject: string;
  body: string;
  status: 'Terkirim' | 'Simulasi' | 'Gagal';
  error_message: string;
  sent_by_user_id: number | null;
  sent_at: string;
}

export interface StaffAccount {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  is_active: number;
  created_at: string;
}

export type SkinId =
  | 'classic-blue'
  | 'emerald-botanical'
  | 'warm-parchment'
  | 'indigo-violet'
  | 'midnight-slate'
  | 'obsidian-emerald'
  | 'royal-plum'
  | 'espresso-gold';

export interface SkinOption {
  id: SkinId;
  name: string;
  description: string;
  mode: 'light' | 'dark';
  canvasHex: string;
  surfaceHex: string;
  accentHex: string;
}

export const LIBRARY_SKINS: SkinOption[] = [
  {
    id: 'classic-blue',
    name: 'Biru Klasik',
    description: 'Terang · Bersih & Modern',
    mode: 'light',
    canvasHex: '#f8fafc',
    surfaceHex: '#ffffff',
    accentHex: '#1d4ed8',
  },
  {
    id: 'emerald-botanical',
    name: 'Hijau Zamrud',
    description: 'Terang · Segar & Tenang',
    mode: 'light',
    canvasHex: '#f4f9f6',
    surfaceHex: '#ffffff',
    accentHex: '#047857',
  },
  {
    id: 'warm-parchment',
    name: 'Kertas Pustaka',
    description: 'Terang · Hangat & Klasik',
    mode: 'light',
    canvasHex: '#f7f3eb',
    surfaceHex: '#fffdf9',
    accentHex: '#b45309',
  },
  {
    id: 'indigo-violet',
    name: 'Nila Akademik',
    description: 'Terang · Tegas & Formal',
    mode: 'light',
    canvasHex: '#f6f6fc',
    surfaceHex: '#ffffff',
    accentHex: '#4f46e5',
  },
  {
    id: 'midnight-slate',
    name: 'Gelap Arang',
    description: 'Gelap · Slate Profesional',
    mode: 'dark',
    canvasHex: '#020617',
    surfaceHex: '#0f172a',
    accentHex: '#2563eb',
  },
  {
    id: 'obsidian-emerald',
    name: 'Obsidian Zamrud',
    description: 'Gelap · Hutan Malam',
    mode: 'dark',
    canvasHex: '#04100d',
    surfaceHex: '#0a1f1a',
    accentHex: '#10b981',
  },
  {
    id: 'royal-plum',
    name: 'Malam Indigo',
    description: 'Gelap · Ungu Malam',
    mode: 'dark',
    canvasHex: '#09091a',
    surfaceHex: '#12132b',
    accentHex: '#6366f1',
  },
  {
    id: 'espresso-gold',
    name: 'Kopi & Emas',
    description: 'Gelap · Perpustakaan Hangat',
    mode: 'dark',
    canvasHex: '#120e0b',
    surfaceHex: '#1d1713',
    accentHex: '#d97706',
  },
];

export type VisitPurpose =
  | 'Membaca di Tempat'
  | 'Meminjam Buku'
  | 'Mengembalikan Buku'
  | 'Belajar / Mengerjakan Tugas'
  | 'Akses Komputer / Internet'
  | 'Konsultasi Referensi'
  | 'Lainnya';

export const VISIT_PURPOSES: VisitPurpose[] = [
  'Membaca di Tempat',
  'Meminjam Buku',
  'Mengembalikan Buku',
  'Belajar / Mengerjakan Tugas',
  'Akses Komputer / Internet',
  'Konsultasi Referensi',
  'Lainnya',
];

export interface LibraryVisit {
  id: number;
  visit_code: string;
  member_id: number | null;
  visitor_name: string;
  visitor_identifier: string;
  visitor_type: 'Anggota' | 'Tamu / Non-Anggota';
  purpose: VisitPurpose;
  notes: string;
  visit_date: string;
  check_in_at: string;
  check_out_at: string | null;
  staff_id: number | null;
  staff_name?: string | null;
}

export interface VisitsListResponse {
  visits: LibraryVisit[];
  summary: {
    todayVisitsCount: number;
    totalAll: number;
    purposeBreakdown: Array<{ purpose: string; count: number }>;
  };
  purposes: VisitPurpose[];
}

export interface DailySeriesPoint {
  date: string;
  label: string;
  newMembers: number;
  borrowings: number;
  returns: number;
  overdueDueOnDate: number;
  visits?: number;
}

export interface MonthlyReportPoint {
  month: number;
  monthLabel: string;
  loanTransactions: number;
  borrowedBooks: number;
  returnedBooks: number;
  overdueCount: number;
  finePaidAmount: number;
  fineUnpaidAmount: number;
  fineTotalAmount: number;
}

export interface DashboardData {
  cards: {
    totalBookTitles: number;
    totalBookStock: number;
    availableBookStock: number;
    rackCount: number;
    categoryCount: number;
    memberCount: number;
    loanTransactionCount: number;
    activeLoanItemsCount: number;
    overdueItemsCount: number;
  };
  fines: {
    finePaidTotal: number;
    fineUnpaidTotal: number;
    unpaidFineCount: number;
    paidFineCount: number;
  };
  memberGenderDistribution: {
    maleCount: number;
    femaleCount: number;
    total: number;
  };
  visitsSummary?: {
    todayVisitsCount: number;
    totalVisitsCount: number;
    purposeBreakdown: Array<{ purpose: string; count: number }>;
  };
  selectedYear: number;
  availableYears: number[];
  todayReport: DailySeriesPoint;
  dailySeries: DailySeriesPoint[];
  monthlyReport: MonthlyReportPoint[];
  recentOverdue: Array<{
    item_id: number;
    loan_code: string;
    member_name: string;
    member_code: string;
    book_title: string;
    due_date: string;
    fine_amount: number;
    fine_status: string;
  }>;
  finePerDay: number;
  initialSeedCompleted?: boolean;
}

export interface LibrarySettings {
  fine_per_day: number;
  default_loan_days: number;
  library_name: string;
  auto_email_enabled?: boolean;
  email_reminder_interval_hours?: number;
  smtp_configured?: boolean;
  initial_seed_completed?: boolean;
}

export interface DatabaseDataSummary {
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

export interface AppsScriptStatusResponse {
  ok: boolean;
  status: {
    connected: boolean;
    appsScriptUrl: string | null;
    envAppsScriptUrlSet: boolean;
    hasToken: boolean;
    spreadsheetId: string | null;
    spreadsheetTitle: string | null;
    lastSyncedAt: string | null;
    lastError: string | null;
  };
}

export interface DatabaseFormAccessStatus {
  ok: boolean;
  needsSetup: boolean;
  envConfigured: boolean;
  unlocked: boolean;
  syncSummary?: {
    connected: boolean;
    spreadsheetTitle: string | null;
    lastSyncedAt: string | null;
    lastError: string | null;
  };
}

export interface LoanReportDailyRow {
  date: string;
  label: string;
  transactions: number;
  borrowedBooks: number;
  returnedBooks: number;
  activeBooks: number;
  overdueBooks: number;
}

export interface LoanReportMonthlyRow {
  month: number;
  monthLabel: string;
  shortLabel: string;
  transactions: number;
  borrowedBooks: number;
  returnedBooks: number;
  activeBooks: number;
  overdueBooks: number;
  fineTotal: number;
}

export interface LoanReportDetailItem {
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
  status: 'Normal' | 'Jatuh Tempo' | 'Dikembalikan';
  fine_amount: number;
  fine_status: 'Tidak Ada' | 'Di Denda' | 'Lunas';
}

export interface LoanReportData {
  mode: 'daily' | 'monthly';
  year: number;
  month: number;
  date: string | null;
  availableYears: number[];
  summary: {
    transactions: number;
    borrowedBooks: number;
    returnedBooks: number;
    activeBooks: number;
    overdueBooks: number;
    fineTotal: number;
  };
  dailyRows: LoanReportDailyRow[];
  monthlyRows: LoanReportMonthlyRow[];
  detailItems: LoanReportDetailItem[];
}

export interface VisitReportDailyRow {
  date: string;
  label: string;
  totalVisits: number;
  memberVisits: number;
  guestVisits: number;
}

export interface VisitReportMonthlyRow {
  month: number;
  monthLabel: string;
  shortLabel: string;
  totalVisits: number;
  memberVisits: number;
  guestVisits: number;
}

export interface VisitReportData {
  mode: 'daily' | 'monthly';
  year: number;
  month: number;
  date: string | null;
  availableYears: number[];
  summary: {
    totalVisits: number;
    memberVisits: number;
    guestVisits: number;
  };
  dailyRows: VisitReportDailyRow[];
  monthlyRows: VisitReportMonthlyRow[];
  purposeBreakdown: Array<{ purpose: string; count: number }>;
  visits: LibraryVisit[];
}

export interface FineReportData {
  finePerDay: number;
  availableYears: number[];
  summary: {
    totalAmount: number;
    paidAmount: number;
    unpaidAmount: number;
    totalCount: number;
    paidCount: number;
    unpaidCount: number;
  };
  fines: FineRecord[];
}

export const GENERATED_BOOK_COVERS = [
  {
    label: 'Teknologi & Komputer',
    url: '/src/assets/images/cover_algoritma_pemrograman_1795318475542.jpg',
  },
  {
    label: 'Sejarah & Budaya',
    url: '/src/assets/images/cover_sejarah_nusantara_1795318476059.jpg',
  },
  {
    label: 'Sains & Fisika',
    url: '/src/assets/images/cover_fisika_kuantum_1795318475890.jpg',
  },
  {
    label: 'Sastra & Bahasa',
    url: '/src/assets/images/cover_sastra_indonesia_1795318476650.jpg',
  },
  {
    label: 'Ekonomi & Bisnis',
    url: '/src/assets/images/cover_ekonomi_digital_1795318475854.jpg',
  },
];

