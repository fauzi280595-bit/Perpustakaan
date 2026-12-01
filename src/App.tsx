import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BookCopy,
  BookOpen,
  ClipboardCheck,
  Database,
  FileCode2,
  FolderTree,
  Globe,
  LogOut,
  Menu,
  ReceiptText,
  RotateCcw,
  Settings,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from './lib/api';
import { LIBRARY_SKINS, type AuthStatus, type AuthUser, type SkinId } from './types';
import { PublicCatalogView } from './components/PublicCatalogView';
import { LoginModal } from './components/LoginModal';
import { DashboardView } from './components/DashboardView';
import { BorrowingView, FinesView, ReturnsView } from './components/CirculationView';
import { VisitsView } from './components/VisitsView';
import { BooksView, CategoriesAndRacksView, MembersView } from './components/MasterDataViews';
import { AccountsView, BackupRestoreView, FineSettingsView, ResetDataView } from './components/SuperAdminViews';
import { GasExportView } from './components/GasExportView';
import { ThemeSkinPicker } from './components/ThemeSkinPicker';

type StaffTab =
  | 'dashboard'
  | 'visits'
  | 'borrowing'
  | 'returns'
  | 'fines'
  | 'members'
  | 'books'
  | 'categories_racks'
  | 'accounts'
  | 'settings'
  | 'backup'
  | 'reset'
  | 'gas_export';

const TAB_LABELS: Record<StaffTab, string> = {
  dashboard: 'Dashboard Statistik',
  visits: 'Kunjungan Perpustakaan',
  borrowing: 'Peminjaman Buku',
  returns: 'Pengembalian Buku',
  fines: 'Daftar & Status Denda',
  members: 'Data Anggota & Barcode',
  books: 'Data Buku',
  categories_racks: 'Kategori & Rak Buku',
  accounts: 'Manajemen Akun Admin',
  settings: 'Pengaturan Denda',
  backup: 'Backup & Import Data',
  reset: 'Hapus / Reset Semua Data',
  gas_export: 'Ekspor Google Apps Script',
};

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({ needsSetup: false, envConfigured: false });
  const [loginOpen, setLoginOpen] = useState(false);

  const [mode, setMode] = useState<'public' | 'staff'>('public');
  const [activeTab, setActiveTab] = useState<StaffTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [skin, setSkin] = useState<SkinId>(() => {
    try {
      const savedSkin = window.localStorage.getItem('pustaka_skin') as SkinId | null;
      if (savedSkin && LIBRARY_SKINS.some((s) => s.id === savedSkin)) {
        return savedSkin;
      }
      return window.localStorage.getItem('pustaka_theme') === 'dark' ? 'midnight-slate' : 'classic-blue';
    } catch {
      return 'classic-blue';
    }
  });

  useEffect(() => {
    const selected = LIBRARY_SKINS.find((s) => s.id === skin) ?? LIBRARY_SKINS[0];
    const root = document.documentElement;
    root.dataset.skin = selected.id;
    if (selected.mode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('pustaka_skin', selected.id);
      window.localStorage.setItem('pustaka_theme', selected.mode);
    } catch {
      // Ignore storage error
    }
  }, [skin]);

  const refreshAuthStatus = async () => {
    try {
      const status = await apiRequest<AuthStatus>('/api/auth/status');
      setAuthStatus(status);
    } catch {
      // Fallback
    }
  };

  useEffect(() => {
    refreshAuthStatus();
  }, []);

  const handleLoginSuccess = (newToken: string, loggedUser: AuthUser) => {
    setToken(newToken);
    setUser(loggedUser);
    setAuthStatus((prev) => ({ ...prev, needsSetup: false }));
    setMode('staff');
    setActiveTab('dashboard');
  };

  const handleLogout = async () => {
    if (token) {
      await apiRequest('/api/auth/logout', { method: 'POST', token }).catch(() => {});
    }
    setToken(null);
    setUser(null);
    setMode('public');
    setActiveTab('dashboard');
    setMobileMenuOpen(false);
    refreshAuthStatus();
  };

  if (mode === 'public' || !token || !user) {
    return (
      <>
        <PublicCatalogView
          onOpenLogin={() => {
            refreshAuthStatus();
            setLoginOpen(true);
          }}
          isAuthenticated={Boolean(token && user)}
          onEnterWorkspace={() => setMode('staff')}
          skin={skin}
          onSelectSkin={setSkin}
        />
        <LoginModal
          isOpen={loginOpen}
          authStatus={authStatus}
          onClose={() => setLoginOpen(false)}
          onSuccess={handleLoginSuccess}
        />
      </>
    );
  }

  const isSuperAdmin = user.role === 'super_admin';

  const navGroups: Array<{
    heading: string;
    items: Array<{ id: StaffTab; label: string; icon: typeof BarChart3; superAdminOnly?: boolean }>;
  }> = [
    {
      heading: 'Ringkasan',
      items: [{ id: 'dashboard', label: 'Dashboard', icon: BarChart3 }],
    },
    {
      heading: 'Sirkulasi & Layanan',
      items: [
        { id: 'visits', label: 'Kunjungan', icon: ClipboardCheck },
        { id: 'borrowing', label: 'Peminjaman', icon: ArrowLeftRight },
        { id: 'returns', label: 'Pengembalian', icon: RotateCcw },
        { id: 'fines', label: 'Daftar Denda', icon: ReceiptText },
      ],
    },
    {
      heading: 'Master Data',
      items: [
        { id: 'members', label: 'Data Anggota', icon: Users },
        { id: 'books', label: 'Data Buku', icon: BookCopy },
        { id: 'categories_racks', label: 'Kategori & Rak', icon: FolderTree },
      ],
    },
    {
      heading: 'Integrasi',
      items: [{ id: 'gas_export', label: 'Google Apps Script', icon: FileCode2 }],
    },
    ...(isSuperAdmin
      ? [
          {
            heading: 'Super Admin',
            items: [
              { id: 'accounts' as StaffTab, label: 'Manajemen Akun', icon: Shield, superAdminOnly: true },
              { id: 'settings' as StaffTab, label: 'Pengaturan Denda', icon: Settings, superAdminOnly: true },
              { id: 'backup' as StaffTab, label: 'Backup & Import', icon: Database, superAdminOnly: true },
              { id: 'reset' as StaffTab, label: 'Hapus / Reset Data', icon: AlertTriangle, superAdminOnly: true },
            ],
          },
        ]
      : []),
  ];

  const handleSelectTab = (tab: StaffTab) => {
    if ((tab === 'accounts' || tab === 'settings' || tab === 'backup' || tab === 'reset') && !isSuperAdmin) return;
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <BookOpen className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
            PustakaSekolah
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg"
          aria-label="Tutup menu"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {navGroups.map((group) => (
          <div key={group.heading} className="space-y-1">
            <p className="px-3 text-[11px] font-semibold text-slate-400 dark:text-slate-500 tracking-wide">
              {group.heading}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors text-left whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-50 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-700 dark:text-blue-400' : 'text-slate-400'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
        <ThemeSkinPicker skin={skin} onSelectSkin={setSkin} align="left" fullWidth />
        <button
          type="button"
          onClick={() => {
            setMode('public');
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
        >
          <Globe className="w-4 h-4 text-slate-400 shrink-0" />
          Lihat Katalog Publik
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors whitespace-nowrap"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          Keluar ({user.role === 'super_admin' ? 'Super Admin' : 'Admin'})
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[80vw] h-full">{renderSidebarContent()}</div>
          <div
            className="flex-1 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 flex items-center gap-2 truncate">
              <span className="hidden sm:inline">Panel Perpustakaan</span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{TAB_LABELS[activeTab]}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right hidden md:block">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{user.name}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {user.role === 'super_admin' ? 'Super Admin' : 'Admin Petugas'} · {user.email}
              </p>
            </div>
            <ThemeSkinPicker skin={skin} onSelectSkin={setSkin} align="right" />
            <button
              type="button"
              onClick={() => setMode('public')}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Katalog Publik
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView token={token} onNavigate={(t) => handleSelectTab(t as StaffTab)} />
          )}
          {activeTab === 'visits' && <VisitsView token={token} />}
          {activeTab === 'borrowing' && <BorrowingView token={token} />}
          {activeTab === 'returns' && <ReturnsView token={token} />}
          {activeTab === 'fines' && <FinesView token={token} />}
          {activeTab === 'members' && <MembersView token={token} />}
          {activeTab === 'books' && <BooksView token={token} />}
          {activeTab === 'categories_racks' && <CategoriesAndRacksView token={token} />}
          {activeTab === 'accounts' && isSuperAdmin && (
            <AccountsView token={token} currentUserId={user.id} />
          )}
          {activeTab === 'settings' && isSuperAdmin && <FineSettingsView token={token} />}
          {activeTab === 'backup' && isSuperAdmin && <BackupRestoreView token={token} />}
          {activeTab === 'reset' && isSuperAdmin && <ResetDataView token={token} />}
          {activeTab === 'gas_export' && <GasExportView token={token} />}
        </main>
      </div>
    </div>
  );
}
