import { useEffect, useRef, useState } from 'react';
import { Keyboard, ScanBarcode, X } from 'lucide-react';
import type { Member } from '../types';

interface BarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
  sampleMembers?: Member[];
  title?: string;
  description?: string;
  submitLabel?: string;
}

export function BarcodeScannerModal({
  isOpen,
  onClose,
  onDetected,
  sampleMembers = [],
  title = 'Scan Barcode Anggota (Alat Scanner)',
  description = 'Arahkan alat barcode scanner ke kartu anggota perpustakaan. Hasil pindaian akan otomatis masuk ke kolom di bawah dan langsung terdeteksi saat scanner mengirim tombol Enter.',
  submitLabel = 'Deteksi',
}: BarcodeScannerModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [barcodeValue, setBarcodeValue] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setBarcodeValue('');
      return;
    }

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);

    return () => window.clearTimeout(focusTimer);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = barcodeValue.trim();
    if (!cleaned) return;
    onDetected(cleaned);
    setBarcodeValue('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/75 p-4"
      onClick={() => inputRef.current?.focus()}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        onClick={(e) => {
          e.stopPropagation();
          if ((e.target as HTMLElement).tagName !== 'BUTTON') {
            inputRef.current?.focus();
          }
        }}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ScanBarcode className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Tutup scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-blue-800 dark:text-blue-300">
              <ScanBarcode className="w-4 h-4 shrink-0" />
              <span>Mode Alat Barcode Scanner (USB / Wireless HID)</span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {description}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              <Keyboard className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              Kode Barcode Anggota (Siap Terima Input Scanner)
            </label>
            <div className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                autoFocus
                value={barcodeValue}
                onChange={(e) => setBarcodeValue(e.target.value)}
                placeholder="Pindai dengan alat scanner atau ketik: LIB-2026-0001"
                className="flex-1 px-3 py-2.5 text-sm font-mono uppercase bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {submitLabel}
              </button>
            </div>
          </form>

          {sampleMembers.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                Pilih Cepat Barcode Anggota Terdaftar:
              </p>
              <div className="flex flex-wrap gap-2">
                {sampleMembers.slice(0, 4).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onDetected(m.member_code);
                      onClose();
                    }}
                    className="px-2.5 py-1.5 text-xs font-mono bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {m.member_code} · {m.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
