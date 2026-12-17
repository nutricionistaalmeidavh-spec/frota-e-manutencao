// Build locally; never send the identifier to a QR-generation service.
export function trackingPairingUrl({ serverUrl, identifier } = {}) {
  if (typeof identifier !== 'string' || !/^[a-f0-9]{32}$/.test(identifier)) return null;
  let url;
  try {
    url = new URL(serverUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    return null;
  url.searchParams.set('id', identifier);
  url.searchParams.set('interval', '60');
  url.searchParams.set('buffer', 'true');
  return url.toString();
}
