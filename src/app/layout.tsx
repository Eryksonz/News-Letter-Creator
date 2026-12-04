import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Briefing Studio | Personalized Daily Newsletter Generator",
  description:
    "Configure a tailored daily markets, sector, and culture briefing and deploy it to your own private GitHub repository.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-[#0F172A] font-serif selection:bg-[#1D4ED8] selection:text-white">
        {children}
      </body>
    </html>
  );
}
