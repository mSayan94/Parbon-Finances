import type { Metadata, Viewport } from 'next';
import { Lora, Work_Sans } from 'next/font/google';
import './globals.css';
import { THEME_BOOT } from '@/lib/theme';
import { Providers } from './providers';

const workSans = Work_Sans({ subsets: ['latin'], display: 'swap', variable: '--font-work-sans' });
const lora = Lora({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-lora',
});

export const metadata: Metadata = {
  title: 'Parbon · Committee finances',
  description: 'Committee funds, contributions and expenses',
  icons: { apple: `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/icons/parbon-apple.png` },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${workSans.className} ${lora.variable}`} suppressHydrationWarning>
      <head>
        <script>{THEME_BOOT}</script>
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
