import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { GovProvider } from '@/context/GovContext';
import FloatingChatbotWidget from '@/components/FloatingChatbotWidget';

export const metadata: Metadata = {
  title: 'JanSahayak AI · जनसहाय्यक — Maharashtra Nagarpalika',
  description:
    'JanSahayak AI - multilingual municipal grievance redressal for Maharashtra Nagarpalika. File, track and resolve civic complaints in English, Marathi and Hindi.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&family=Mukta:wght@300;400;500;600;700;800&family=Tiro+Devanagari+Marathi:ital@0;1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="antialiased">
        <AuthProvider>
          <LanguageProvider>
            <GovProvider>
              {children}
              <FloatingChatbotWidget />
            </GovProvider>
          </LanguageProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
