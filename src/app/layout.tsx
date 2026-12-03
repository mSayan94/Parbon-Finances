import type { Metadata, Viewport } from 'next';
import { Roboto } from 'next/font/google';
import './globals.css';
import { Providers } from './providers';
import { THEME_BOOT } from '@/lib/theme';

const display = Roboto({ weight: ['500'], subsets: ['latin'], variable: '--font-display', display: 'swap' });
const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
export const metadata: Metadata = {
  title: 'Nidhi', description: 'Fund management for community organisations',
  manifest: `${base}/manifest.webmanifest`,
  // The browser picks the tab icon from the device theme. (An installed app's icon comes from the manifest: one set, plus a
  // monochrome one that Android 13+ recolours to the device theme.)
  icons: {
    icon: [
      { url: `${base}/icons/favicon-32.png`, sizes: '32x32', type: 'image/png', media: '(prefers-color-scheme: light)' },
      { url: `${base}/icons/favicon-dark-32.png`, sizes: '32x32', type: 'image/png', media: '(prefers-color-scheme: dark)' },
      { url: `${base}/icons/favicon-16.png`, sizes: '16x16', type: 'image/png', media: '(prefers-color-scheme: light)' },
      { url: `${base}/icons/favicon-dark-16.png`, sizes: '16x16', type: 'image/png', media: '(prefers-color-scheme: dark)' },
    ],
    apple: [{ url: `${base}/icons/apple-touch-icon.png`, sizes: '180x180' }],
  },
  appleWebApp: { capable: true, title: 'Nidhi', statusBarStyle: 'default' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#1E1B18' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} /></head>
      <body className={`${display.variable} min-h-dvh`}><Providers>{children}</Providers></body>
    </html>
  );
}
