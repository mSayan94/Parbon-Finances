/** Turn a part of the page into a PNG and hand it to the phone's share sheet; where sharing files is not possible, download it instead. */
export async function shareNodeAsImage(node: HTMLElement, filename: string, title: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const { toBlob } = await import('html-to-image'); // loaded only when someone taps Share
  const bg = getComputedStyle(document.body).backgroundColor;
  const blob = await toBlob(node, { pixelRatio: 2, cacheBust: true, backgroundColor: bg, filter: (n) => !(n instanceof HTMLElement && n.dataset.noCapture !== undefined) });
  if (!blob) throw new Error('Could not make the picture');
  const file = new File([blob], filename, { type: 'image/png' });
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return 'shared'; }
    catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'; /* otherwise fall back to a download */ }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return 'downloaded';
}
