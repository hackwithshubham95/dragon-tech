'use client';

import React from 'react';
import { useLanguage, SupportedLanguage } from '@/context/LanguageContext';
import { Globe } from 'lucide-react';

const LANGUAGES: Array<{ code: SupportedLanguage; label: string; native: string }> = [
  { code: 'mr', label: 'Marathi', native: 'मराठी' },
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
];

export default function LanguageSwitcher() {
  const { language, setLanguage } = useLanguage();

  return (
    <div className="inline-flex items-center bg-slate-100 rounded-lg p-0.5 border border-slate-300 text-xs">
      <div className="px-1.5 text-slate-500 flex items-center gap-1" aria-hidden="true">
        <Globe className="w-3.5 h-3.5" />
      </div>
      <div className="flex items-center gap-0.5" role="group" aria-label="Language selection">
        {LANGUAGES.map((lang) => {
          const isActive = language === lang.code;
          return (
            <button
              key={lang.code}
              type="button"
              onClick={() => setLanguage(lang.code)}
              aria-pressed={isActive}
              aria-label={`Switch language to ${lang.label}`}
              className={`px-2 py-1 rounded-md font-semibold text-xs transition min-w-[44px] min-h-[30px] flex items-center justify-center focus:outline-none focus:ring-2 focus:ring-orange-500 ${
                isActive
                  ? 'bg-white text-orange-700 shadow-xs border border-orange-200 font-bold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
              }`}
            >
              {lang.native}
            </button>
          );
        })}
      </div>
    </div>
  );
}
