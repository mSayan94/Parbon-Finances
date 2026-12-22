import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

export default function manifest(): MetadataRoute.Manifest {
  const root = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/`;

  return {
    id: root,
    name: 'Parbon',
    short_name: 'Parbon',
    description: 'Committee funds, contributions and expenses',
    start_url: root,
    scope: root,
    display: 'standalone',
    background_color: '#f0f4f8',
    theme_color: '#f0f4f8',
    icons: [
      { src: `${root}icons/parbon-192.png`, sizes: '192x192', type: 'image/png' },
      { src: `${root}icons/parbon-512.png`, sizes: '512x512', type: 'image/png' },
      {
        src: `${root}icons/parbon-maskable-512.png`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
