import { DEFAULT_API_PORT, MANAGEMENT_API_PREFIX } from './constants';

export const normalizeApiBase = (input: string): string => {
  let base = (input || '').trim();
  if (!base) return '';
  base = base.replace(/\/+$/i, '');
  base = base.replace(/\/v8\/management$/i, '');
  if (!/^https?:\/\//i.test(base)) {
    base = `http://${base}`;
  }
  return base;
};

/**
 * The directory a page is served from, without a trailing slash: `/management.html` -> ``,
 * `/hub/` -> `/hub`, `/hub/index.html` -> `/hub`. A last segment without a dot is a directory.
 */
export const basePathFromPathname = (pathname: string): string => {
  const segments = (pathname || '/').split('/');
  if (segments[segments.length - 1].includes('.')) segments.pop();
  return segments.join('/').replace(/\/+$/, '');
};

export const computeApiUrl = (base: string): string => {
  const normalized = normalizeApiBase(base);
  if (!normalized) return '';
  return `${normalized}${MANAGEMENT_API_PREFIX}`;
};

export const detectApiBaseFromLocation = (): string => {
  try {
    // Keep the serving path, so a dashboard behind /hub/ talks to /hub/v8/management.
    const { protocol, hostname, port, pathname } = window.location;
    const normalizedPort = port ? `:${port}` : '';
    return normalizeApiBase(
      `${protocol}//${hostname}${normalizedPort}${basePathFromPathname(pathname)}`
    );
  } catch (error) {
    console.warn('Failed to detect api base from location, fallback to default', error);
    return normalizeApiBase(`http://localhost:${DEFAULT_API_PORT}`);
  }
};
