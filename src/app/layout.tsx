import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { LanguageProvider } from '@/context/LanguageContext';
import { I18nProvider } from '@/lib/i18n';
import { MetaProvider } from '@/context/MetaContext';
import { GovProvider } from '@/context/GovContext';
import RoleSwitcherBar from '@/components/RoleSwitcherBar';
import Navbar from '@/components/Navbar';
import FloatingChatbotWidget from '@/components/FloatingChatbotWidget';

export const metadata: Metadata = {
  title: 'JanSahayak AI — Multilingual Municipal Grievance Redressal System',
  description: 'Simulated Maharashtra Nagarpalika Grievance Redressal & Citizen Charter Portal',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="flex flex-col min-h-screen antialiased bg-[#F8FAFC] text-[#1E293B]">
        <I18nProvider>
          <LanguageProvider>
            <AuthProvider>
              <MetaProvider>
                <GovProvider>
                  <RoleSwitcherBar />
                  <Navbar />
                  <main className="flex-1">{children}</main>
                  <FloatingChatbotWidget />
                  <footer className="bg-slate-900 text-slate-200 text-xs py-8 border-t-4 border-orange-600">
                    <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-center justify-between gap-4">
                      <div>
                        <p className="font-bold text-white tracking-wide">
                          JanSahayak AI • जनसहाय्यक नागरिक तक्रार निवारण प्रणाली
                        </p>
                        <p className="text-[11px] text-slate-300 mt-1">
                          Simulated Maharashtra Nagarpalika Municipal Corporation • Under Citizen Charter (नागरी सनद)
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-4 text-slate-200">
                        <span>Toll-Free Helpline: <strong className="text-white">1800-120-8040</strong> (24x7)</span>
                        <span className="text-slate-400">•</span>
                        <span>Control Room: <strong className="text-white">0240-2331122</strong></span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-white bg-[#15803D] border border-emerald-700 px-3 py-1.5 rounded font-semibold shadow-sm">
                        <span className="w-2 h-2 rounded-full bg-white" />
                        महाराष्ट्र लोकसेवा हक्क अधिनियम अंतर्गत कार्यप्रणाली
                      </div>
                    </div>
                  </footer>
                </GovProvider>
              </MetaProvider>
            </AuthProvider>
          </LanguageProvider>
        </I18nProvider>
      </body>
    </html>
  );
}

