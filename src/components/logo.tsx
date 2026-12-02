'use client';
import { useSession } from '@/lib/session';

const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
/** A path from settings ("./icons/x.svg") made to work under the site's base path. */
export const assetUrl = (p: string) => (/^(https?:|data:)/.test(p) ? p : `${base}/${p.replace(/^\.?\//, '')}`);

/** The organisation's logo, from the setting org.logo_url. An SVG is drawn as a mask so it takes the theme's text colour in light and dark. */
export function OrgLogo({ size = 128, className = '' }: { size?: number; className?: string }) {
  const s = useSession(); const url = typeof s.settings['org.logo_url'] === 'string' ? (s.settings['org.logo_url'] as string) : '';
  const tile = { width: size, height: size };
  return (
    <div style={tile} className={`grid shrink-0 place-items-center rounded-[28px] bg-oat shadow-[var(--shadow)] ${className}`} role="img" aria-label={s.orgName}>
      {!url ? <span className="text-3xl font-bold text-ink">নিধি</span>
        : url.endsWith('.svg') ? <span aria-hidden style={{ width: size - 28, height: size - 28, backgroundColor: 'var(--text)', WebkitMaskImage: `url(${assetUrl(url)})`, maskImage: `url(${assetUrl(url)})`, WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat', WebkitMaskPosition: 'center', maskPosition: 'center', WebkitMaskSize: 'contain', maskSize: 'contain' }} />
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={assetUrl(url)} alt="" style={{ width: size - 28, height: size - 28, objectFit: 'contain' }} />}
    </div>
  );
}
