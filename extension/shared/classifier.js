/**
 * Website Classifier & Bridge Message Validator (Pure ES Module)
 * - Classifies only permitted study/learning websites
 * - Never captures passwords, form contents, query parameters, or unrelated browsing history
 */

export const BUILTIN_STUDY_RULES = [
  { domains: ['youtube.com', 'youtu.be', 'm.youtube.com'], category: 'YouTube', source: 'youtube' },
  { domains: ['nptel.ac.in', 'onlinecourses.nptel.ac.in'], category: 'NPTEL', source: 'web' },
  { domains: ['coursera.org'], category: 'Coursera', source: 'web' },
  { domains: ['geeksforgeeks.org'], category: 'GeeksforGeeks', source: 'web' },
  { domains: ['hackerrank.com'], category: 'HackerRank', source: 'web' },
  { domains: ['github.com', 'gist.github.com'], category: 'GitHub', source: 'web' },
  { domains: ['developer.mozilla.org'], category: 'MDN', source: 'web' },
  { domains: ['docs.python.org'], category: 'Python Docs', source: 'web' },
];

export function normalizeDomain(input) {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const withScheme = raw.includes('://') ? raw : `https://${raw}`;
    const u = new URL(withScheme);
    return u.hostname.replace(/^www\./, '');
  } catch {
    return raw.replace(/^www\./, '').split('/')[0].split(':')[0];
  }
}

function domainMatches(hostname, ruleDomain) {
  const h = hostname.replace(/^www\./, '');
  const d = ruleDomain.replace(/^www\./, '');
  return h === d || h.endsWith(`.${d}`);
}

export function extractSanitizedYouTubeId(urlObj) {
  const host = urlObj.hostname.replace(/^www\./, '');
  if (host === 'youtu.be') {
    const seg = urlObj.pathname.split('/').filter(Boolean)[0] || '';
    return /^[a-zA-Z0-9_-]{6,20}$/.test(seg) ? seg : '';
  }
  const v = urlObj.searchParams.get('v') || '';
  if (/^[a-zA-Z0-9_-]{6,20}$/.test(v)) return v;
  const parts = urlObj.pathname.split('/').filter(Boolean);
  if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') {
    const id = parts[1] || '';
    return /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : '';
  }
  return '';
}

/**
 * Classify a URL against built-in study categories and user-configured learning domains.
 * Returns { permitted: false } for unrelated sites, auth pages, or browser internals.
 */
export function classifyUrl(rawUrl, customSites = []) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { permitted: false, reason: 'empty' };
  }

  let urlObj;
  try {
    urlObj = new URL(rawUrl);
  } catch {
    return { permitted: false, reason: 'invalid_url' };
  }

  if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
    return { permitted: false, reason: 'non_http' };
  }

  const hostname = urlObj.hostname.toLowerCase().replace(/^www\./, '');
  if (!hostname) return { permitted: false, reason: 'no_host' };

  // Built-in study rules
  for (const rule of BUILTIN_STUDY_RULES) {
    if (rule.domains.some((d) => domainMatches(hostname, d))) {
      const videoId = rule.source === 'youtube' ? extractSanitizedYouTubeId(urlObj) : '';
      return {
        permitted: true,
        category: rule.category,
        source: rule.source,
        domain: hostname,
        // Store only domain+pathname (no query strings/tokens) or sanitized YT video ID
        urlOrVideoId: rule.source === 'youtube'
          ? (videoId || `${hostname}${urlObj.pathname}`.slice(0, 200))
          : `${hostname}${urlObj.pathname}`.slice(0, 200),
      };
    }
  }

  // User-configured learning websites
  if (Array.isArray(customSites)) {
    for (const site of customSites) {
      const d = normalizeDomain(typeof site === 'string' ? site : site?.domain);
      if (!d) continue;
      if (domainMatches(hostname, d)) {
        const label = (typeof site === 'object' && site?.category) ? String(site.category).slice(0, 60) : 'Custom Learning';
        return {
          permitted: true,
          category: label,
          source: 'web',
          domain: hostname,
          urlOrVideoId: `${hostname}${urlObj.pathname}`.slice(0, 200),
        };
      }
    }
  }

  return { permitted: false, reason: 'not_permitted' };
}

export function isAllowlistedAppOrigin(origin, customOrigins = []) {
  if (!origin || typeof origin !== 'string') return false;
  let u;
  try {
    u = new URL(origin);
  } catch {
    return false;
  }
  if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) {
    return true;
  }
  if (u.protocol === 'https:' && (u.hostname === 'github.io' || u.hostname.endsWith('.github.io'))) {
    return true;
  }
  if (Array.isArray(customOrigins)) {
    return customOrigins.some((o) => {
      try {
        return new URL(o).origin === u.origin;
      } catch {
        return false;
      }
    });
  }
  return false;
}

export function validateBridgeEnvelope(msg, expectedChannel) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return false;
  if (msg.channel !== expectedChannel) return false;
  if (typeof msg.type !== 'string' || !msg.type) return false;
  if (msg.requestId !== undefined && typeof msg.requestId !== 'string') return false;
  return true;
}
