import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/context/AuthContext';
import { LanguageProvider } from '@/context/LanguageContext';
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
      <body className="flex flex-col min-h-screen antialiased bg-slate-50 text-slate-900">
        <AuthProvider>
          <LanguageProvider>
            <RoleSwitcherBar />
            <Navbar />
            <main className="flex-1">{children}</main>
            <FloatingChatbotWidget />
            <footer className="bg-slate-900 text-slate-400 text-xs py-8 border-t border-slate-800">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-center justify-between gap-4">
                <div>
                  <p className="font-bold text-slate-200">
                    JanSahayak AI • जनसहाय्यक नागरिक तक्रार निवारण प्रणाली
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Simulated Maharashtra Nagarpalika Municipal Corporation • Under Citizen Charter (नागरी सनद)
                  </p>
                </div>
                <div className="flex flex-wrap gap-4 text-slate-300">
                  <span>Toll-Free Helpline: 1800-120-8040 (24x7)</span>
                  <span>•</span>
                  <span>Emergency SWM/Water Control Room: 0240-2331122</span>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-3 py-1 rounded">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  महाराष्ट्र लोकसेवा हक्क अधिनियम अंतर्गत अधिकृत कार्यप्रणाली
                </div>
              </div>
            </footer>
          </LanguageProvider>
        </AuthProvider>
      </body>
    </html>
  );
}

