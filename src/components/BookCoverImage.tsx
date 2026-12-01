import { useState } from 'react';
import { BookOpen } from 'lucide-react';

interface BookCoverImageProps {
  src?: string;
  alt: string;
  title: string;
  className?: string;
}

export function BookCoverImage({ src, alt, title, className = '' }: BookCoverImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-slate-50 to-blue-50 dark:from-slate-800 dark:via-slate-800 dark:to-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 p-3 text-center select-none ${className}`}
      >
        <BookOpen className="w-6 h-6 text-slate-400 dark:text-slate-500 mb-2 shrink-0" />
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300 line-clamp-3 leading-snug">
          {title}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-slate-100 dark:bg-slate-800 ${className}`}
    />
  );
}
