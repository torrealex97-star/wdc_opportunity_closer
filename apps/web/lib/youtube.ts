/** Id del vídeo de YouTube. `youtu.be` se compara exacto: `notyoutu.be` no es YouTube. */
export const youtubeId = (url: URL): string =>
  url.hostname === 'youtu.be' ? url.pathname.slice(1).split('/')[0]
  : url.searchParams.get('v') ?? url.pathname.match(/\/(shorts|embed)\/([^/?]+)/)?.[2] ?? '';
