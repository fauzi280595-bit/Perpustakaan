import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { apiRequest } from '../lib/api';

export function GasExportView({ token }: { token: string }) {
  const [codeGs, setCodeGs] = useState('');
  const [indexHtml, setIndexHtml] = useState('');
  const [activeFile, setActiveFile] = useState<'Code.gs' | 'index.html'>('Code.gs');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ codeGs: string; indexHtml: string }>('/api/gas-export', { token })
      .then((res) => {
        setCodeGs(res.codeGs);
        setIndexHtml(res.indexHtml);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Gagal memuat kode Google Apps Script.');
      })
      .finally(() => setLoading(false));
  }, [token]);

  const currentContent = activeFile === 'Code.gs' ? codeGs : indexHtml;

  const handleCopy = async () => {
    if (!currentContent) return;
    await navigator.clipboard.writeText(currentContent);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">Ekspor & Deploy ke Google Apps Script</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Salin atau unduh paket lengkap Code.gs dan index.html untuk dijalankan di Google Spreadsheet / Google Apps Script Web App.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!codeGs}
            onClick={() => handleDownload('Code.gs', codeGs)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh Code.gs
          </button>
          <button
            type="button"
            disabled={!indexHtml}
            onClick={() => handleDownload('index.html', indexHtml)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh index.html
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2 text-xs text-slate-700 dark:text-slate-300">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Langkah Menjalankan di Google Apps Script</h3>
        <ol className="list-decimal list-inside space-y-1 leading-relaxed">
          <li>Buka Google Spreadsheet baru atau kunjungi <strong>script.google.com</strong> dan buat proyek Apps Script baru.</li>
          <li>Salin seluruh isi tab <strong>Code.gs</strong> ke editor <span className="font-mono">Code.gs</span>.</li>
          <li>Tambahkan file HTML baru bernama <span className="font-mono">index</span> (tanpa ekstensi ganda), lalu tempelkan seluruh isi tab <strong>index.html</strong>.</li>
          <li>Pilih fungsi <span className="font-mono">initializeSheets</span> di toolbar editor lalu klik <strong>Run</strong> sekali untuk membuat 9 tab Google Sheet dan data awal perpustakaan.</li>
          <li>Klik <strong>Deploy → New deployment → Web app</strong> (Execute as: <em>Me</em>, Who has access: <em>Anyone</em>), lalu buka URL Web App yang dihasilkan.</li>
        </ol>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            {(['Code.gs', 'index.html'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveFile(tab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors ${
                  activeFile === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5" />
                {tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading || !currentContent}
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-600 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Tersalin' : `Salin ${activeFile}`}
          </button>
        </div>

        <div className="p-4 bg-slate-950 text-slate-100 overflow-x-auto max-h-[540px]">
          {loading ? (
            <p className="text-xs text-slate-400 font-mono">Memuat sumber kode...</p>
          ) : (
            <pre className="text-xs font-mono leading-relaxed whitespace-pre">{currentContent}</pre>
          )}
        </div>
      </div>
    </div>
  );
}
