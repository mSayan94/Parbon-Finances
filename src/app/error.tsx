'use client';
import { useEffect } from 'react';

const isChunkError = (e: Error) => /ChunkLoadError|Loading chunk|Loading CSS chunk|dynamically imported module|Failed to fetch dynamically/i.test(`${e.name} ${e.message}`);

/** A screen that fails to load is usually a file from an older version that no longer exists after an update.
 *  Reload once to get the current version; if it still fails, say so and offer a retry. */
export default function AppError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    if (!isChunkError(error)) return;
    try { if (sessionStorage.getItem('nidhi.chunk-reload')) return; sessionStorage.setItem('nidhi.chunk-reload', '1'); } catch { /* still reload once below */ }
    location.reload();
  }, [error]);
  return (
    <div className="mx-auto max-w-md p-6 pt-24 text-center">
      <div className="mb-4 text-3xl font-extrabold text-primary">নিধি</div>
      <p role="alert" className="rounded-2xl bg-warnbg p-4 text-sm text-warn">{isChunkError(error) ? 'A new version is available. Reloading…' : 'Something went wrong on this screen.'}</p>
      <div className="mt-4 flex justify-center gap-3">
        <button onClick={reset} className="rounded-2xl bg-primary px-5 py-2.5 text-sm font-semibold text-onprimary">Try again</button>
        <button onClick={() => location.reload()} className="rounded-2xl bg-alt px-5 py-2.5 text-sm font-semibold">Reload</button>
      </div>
    </div>
  );
}
