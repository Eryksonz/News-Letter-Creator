import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Briefing Studio | Personalized Daily Newsletter Generator",
  description:
    "Configure a tailored daily markets, sector, and culture briefing and deploy it to your own private GitHub repository.",
};

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var saved = localStorage.getItem('briefing_studio_theme');
    if (saved === 'dark') {
      document.documentElement.classList.add('dark');
    } else if (saved === 'light') {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-white text-[#0F172A] dark:bg-[#0B1120] dark:text-[#F8FAFC] font-serif selection:bg-[#1D4ED8] selection:text-white transition-colors">
        {children}
      </body>
    </html>
  );
}
