import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { Download, Printer, X } from 'lucide-react';
import type { Member } from '../types';
import { formatDateId, formatRupiah } from '../lib/api';

interface MemberBarcodeCardModalProps {
  member: Member | null;
  onClose: () => void;
}

export function MemberBarcodeCardModal({ member, onClose }: MemberBarcodeCardModalProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!member || !svgRef.current) return;
    try {
      JsBarcode(svgRef.current, member.member_code, {
        format: 'CODE128',
        width: 2,
        height: 62,
        displayValue: true,
        font: 'JetBrains Mono',
        fontSize: 13,
        margin: 8,
        background: '#ffffff',
        lineColor: '#0f172a',
      });
    } catch {
      // Ignore render error
    }
  }, [member]);

  if (!member) return null;

  const handleDownloadPng = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgEl);
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = () => {
      const padding = 24;
      const canvas = document.createElement('canvas');
      canvas.width = img.width + padding * 2;
      canvas.height = img.height + padding * 2 + 34;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${member.name} — PustakaSekolah`, canvas.width / 2, 24);
        ctx.drawImage(img, padding, 34);

        const pngUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = pngUrl;
        link.download = `barcode-${member.member_code}.png`;
        link.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/75 p-4">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 no-print">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Profil & Kartu Barcode Anggota</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Unduh atau cetak barcode untuk ditempel pada kartu anggota perpustakaan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            aria-label="Tutup"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-5 bg-slate-50 dark:bg-slate-800/60">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-700">
              <div>
                <p className="text-xs font-medium text-blue-700 dark:text-blue-400">Kartu Anggota Perpustakaan Sekolah</p>
                <h4 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">{member.name}</h4>
                <p className="text-xs font-mono text-slate-600 dark:text-slate-400 mt-0.5">{member.member_code}</p>
              </div>
              <div className="text-right text-xs text-slate-500 dark:text-slate-400">
                <p>{member.gender}</p>
                <p className="mt-0.5">Lahir: {formatDateId(member.birth_date)}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-4 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Email</span>
                <span className="text-slate-900 dark:text-slate-100 font-medium break-all">{member.email}</span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Nomor Telepon</span>
                <span className="text-slate-900 dark:text-slate-100 font-medium font-mono">{member.phone}</span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-slate-500 dark:text-slate-400 block">Alamat</span>
                <span className="text-slate-900 dark:text-slate-100">{member.address}</span>
              </div>
            </div>

            <div className="bg-white border border-slate-200 dark:border-slate-700 rounded-lg p-3 flex flex-col items-center justify-center">
              <svg ref={svgRef} className="max-w-full h-auto" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400 no-print">
            <div className="flex items-center gap-4 tabular-nums">
              <span>Pinjaman Aktif: <strong className="text-slate-900 dark:text-slate-100">{member.active_loans_count ?? 0}</strong></span>
              <span>
                Tunggakan Denda:{' '}
                <strong className={(member.unpaid_fines_total ?? 0) > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}>
                  {formatRupiah(member.unpaid_fines_total ?? 0)}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak Kartu
              </button>
              <button
                type="button"
                onClick={handleDownloadPng}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Barcode PNG
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
