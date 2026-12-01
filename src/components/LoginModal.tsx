import { useState } from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuthStatus, AuthUser } from '../types';

interface LoginModalProps {
  isOpen: boolean;
  authStatus: AuthStatus;
  onClose: () => void;
  onSuccess: (token: string, user: AuthUser) => void;
}

export function LoginModal({ isOpen, authStatus, onClose, onSuccess }: LoginModalProps) {
  const [name, setName] = useState('Kepala Perpustakaan');
  const [email, setEmail] = useState('superadmin@perpustakaan.sch.id');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!isOpen) return null;

  const isFirstRunSetup = authStatus.needsSetup;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (isFirstRunSetup) {
        const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/claim-super-admin', {
          method: 'POST',
          body: { name, email, password },
        });
        onSuccess(res.token, res.user);
      } else {
        const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        onSuccess(res.token, res.user);
      }
      setPassword('');
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memproses autentikasi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            {isFirstRunSetup ? (
              <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            ) : (
              <KeyRound className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            )}
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {isFirstRunSetup ? 'Aktivasi Super Admin Pertama' : 'Masuk Petugas Perpustakaan'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {isFirstRunSetup ? (
            <div className="p-3.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 leading-relaxed">
              Belum ada akun Super Admin terdaftar. Tetapkan nama, email, dan kata sandi pertama Anda untuk mengaktifkan konsol pengelolaan perpustakaan dan membuat akun petugas (Admin).
            </div>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Masuk menggunakan akun <strong>Admin</strong> atau <strong>Super Admin</strong> untuk mengelola sirkulasi buku, anggota, dan denda.
            </p>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-400">
              {error}
            </div>
          )}

          {isFirstRunSetup && (
            <div className="space-y-1.5">
              <label htmlFor="setup-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Nama Lengkap Super Admin
              </label>
              <input
                id="setup-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Email Petugas
            </label>
            <input
              id="login-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="petugas@perpustakaan.sch.id"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Kata Sandi {isFirstRunSetup ? '(Minimal 6 karakter)' : ''}
            </label>
            <input
              id="login-password"
              type="password"
              required
              minLength={isFirstRunSetup ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Masukkan kata sandi"
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {submitting
                ? 'Memproses...'
                : isFirstRunSetup
                  ? 'Aktifkan & Masuk'
                  : 'Masuk'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
