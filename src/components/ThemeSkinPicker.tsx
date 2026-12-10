import { useEffect, useRef, useState } from 'react';
import { Check, Moon, Palette, Sun } from 'lucide-react';
import { LIBRARY_SKINS, type SkinId } from '../types';

interface ThemeSkinPickerProps {
  skin: SkinId;
  onSelectSkin: (skin: SkinId) => void;
  align?: 'left' | 'right';
  fullWidth?: boolean;
}

export function ThemeSkinPicker({
  skin,
  onSelectSkin,
  align = 'right',
  fullWidth = false,
}: ThemeSkinPickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeSkin = LIBRARY_SKINS.find((s) => s.id === skin) ?? LIBRARY_SKINS[0];
  const lightSkins = LIBRARY_SKINS.filter((s) => s.mode === 'light');
  const darkSkins = LIBRARY_SKINS.filter((s) => s.mode === 'dark');

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div ref={containerRef} className={`relative ${fullWidth ? 'w-full' : 'shrink-0'}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap ${
          fullWidth ? 'w-full justify-between' : 'shrink-0'
        }`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <span
            className="w-3 h-3 rounded-full border border-black/15 dark:border-white/25 shrink-0"
            style={{ backgroundColor: activeSkin.accentHex }}
          />
          <Palette className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
          <span className="truncate">Tema: {activeSkin.name}</span>
        </span>
        {activeSkin.mode === 'dark' ? (
          <Moon className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        ) : (
          <Sun className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        )}
      </button>

      {open && (
        <div
          className={`absolute z-50 mt-2 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg p-3.5 space-y-3 ${
            align === 'left' ? 'left-0 bottom-full mb-2 mt-0' : 'right-0 top-full'
          }`}
        >
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Pilih Tema &amp; Skin Tampilan
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {LIBRARY_SKINS.length} Pilihan
            </span>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Sun className="w-3 h-3" /> Tema Terang
            </p>
            <div className="grid grid-cols-2 gap-2">
              {lightSkins.map((option) => {
                const selected = option.id === skin;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      onSelectSkin(option.id);
                      setOpen(false);
                    }}
                    className={`p-2 rounded-lg border text-left transition-colors flex items-start gap-2 ${
                      selected
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-md border border-slate-300 shrink-0 mt-0.5 flex items-center justify-center"
                      style={{
                        background: `linear-gradient(135deg, ${option.canvasHex} 45%, ${option.accentHex} 45%)`,
                      }}
                    >
                      {selected && <Check className="w-3 h-3 text-white drop-shadow" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {option.name}
                      </span>
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {option.description.replace('Terang · ', '')}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Moon className="w-3 h-3" /> Tema Gelap
            </p>
            <div className="grid grid-cols-2 gap-2">
              {darkSkins.map((option) => {
                const selected = option.id === skin;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => {
                      onSelectSkin(option.id);
                      setOpen(false);
                    }}
                    className={`p-2 rounded-lg border text-left transition-colors flex items-start gap-2 ${
                      selected
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-md border border-slate-600 shrink-0 mt-0.5 flex items-center justify-center"
                      style={{
                        background: `linear-gradient(135deg, ${option.surfaceHex} 45%, ${option.accentHex} 45%)`,
                      }}
                    >
                      {selected && <Check className="w-3 h-3 text-white drop-shadow" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {option.name}
                      </span>
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {option.description.replace('Gelap · ', '')}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
