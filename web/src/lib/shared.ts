/** Takes what another app shared to Wasl, left in a cache by public/sw.js. */
export async function takeShared(): Promise<(File | string)[]> {
  if (!new URLSearchParams(location.search).has('shared')) return [];
  history.replaceState(null, '', '/');
  const cache = await caches.open('wasl-shared');
  const items = await Promise.all((await cache.keys()).map(async request => {
    const response = (await cache.match(request))!;
    if (request.url.endsWith('/text')) return response.text();
    const name = decodeURIComponent(response.headers.get('X-Name') ?? 'file');
    return new File([await response.blob()], name, { type: response.headers.get('Content-Type') ?? '' });
  }));
  await caches.delete('wasl-shared');
  return items;
}
