import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { I18nProvider } from '@/lib/i18n';
import { MetaProvider } from '@/context/MetaContext';
import { GovProvider } from '@/context/GovContext';
import FloatingChatbotWidget from '@/components/FloatingChatbotWidget';

export const metadata: Metadata = {
  title: 'JanSahayak AI · जनसहाय्यक — Shivneri Nagarpalika',
  description:
    'JanSahayak AI - multilingual municipal grievance redressal for Shivneri Nagarpalika, Maharashtra. File, track and resolve civic complaints in English, Marathi and Hindi.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&family=Mukta:wght@300;400;500;600;700;800&family=Tiro+Devanagari+Marathi:ital@0;1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen antialiased">
        <I18nProvider>
          <LanguageProvider>
            <AuthProvider>
              <MetaProvider>
                <GovProvider>
                  {children}
                  <FloatingChatbotWidget />
                </GovProvider>
              </MetaProvider>
            </AuthProvider>
          </LanguageProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
