import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'web');
const files = [
  'index.html', 'operations.html', 'operating-cost-reference.png', 'github.svg', 'config.js', 'analytics.js', 'occupancy.js', 'forecast.js', 'capacity.js', 'app.js', 'style.css', 'shuttle.js', 'shuttle-map.js',
  'fees.html', 'parking-fees.js', 'fees.js', 'privacy-policy.html',
  'shuttle.json', 'staticwebapp.config.json', 'robots.txt', 'sitemap.xml'
];

function publicUrl(value, name, { rootOnly = false } = {}) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`${name} must be an absolute HTTPS URL`); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error(`${name} must use HTTPS without credentials, query parameters, or fragments`);
  }
  if (rootOnly && url.pathname !== '/') throw new Error(`${name} must be a root website URL`);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

function verificationToken(value, name) {
  if (value && !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) {
    throw new Error(`${name} contains unsupported characters`);
  }
  return value;
}

const escapeAttribute = value => value.replace(/[&"<>]/g, c => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c]));
const inside = (child, parent) => child === parent || child.startsWith(parent + sep);
export const ANALYTICS_MARKER = '  <!-- Optional GA4 is injected by scripts/build-web.mjs. -->';
export function analyticsTags(measurementId = '') {
  if (!measurementId) return ANALYTICS_MARKER;
  if (!/^G-[A-Z0-9]{4,20}$/.test(measurementId)) throw new Error('GA_MEASUREMENT_ID must be a GA4 measurement ID (G- followed by uppercase letters/digits)');
  return `  <script async src="https://www.googletagmanager.com/gtag/js?id=${measurementId}"></script>\n  <script src="analytics.js" data-measurement-id="${measurementId}" defer></script>`;
}

export function buildWeb({
  outDir = join(root, 'dist'),
  dataBaseUrl = './data/',
  siteUrl = '',
  naver = '',
  bing = '',
  gaMeasurementId = ''
} = {}) {
  const target = resolve(outDir);
  if (inside(target, source) || inside(source, target) || inside(root, target)) {
    throw new Error('Build output must not overwrite the repository or web source');
  }
  const dataBase = dataBaseUrl === './data/' || dataBaseUrl === '/data/'
    ? dataBaseUrl : publicUrl(dataBaseUrl, 'DATA_BASE_URL');
  const site = siteUrl ? publicUrl(siteUrl, 'PUBLIC_SITE_URL', { rootOnly: true }) : '';
  const naverToken = verificationToken(naver, 'NAVER_SITE_VERIFICATION');
  const bingToken = verificationToken(bing, 'BING_SITE_VERIFICATION');
  const analytics = analyticsTags(gaMeasurementId);
  if (existsSync(target) && readdirSync(target).length) {
    throw new Error('Build output must be empty; remove the previous build before rebuilding');
  }
  mkdirSync(target, { recursive: true });
  for (const file of files) cpSync(join(source, file), join(target, file));

  writeFileSync(join(target, 'config.js'), `window.ICN_CONFIG = ${JSON.stringify({ dataBase })};\n`);
  const marker = '  <!-- Deployment metadata is injected by scripts/build-web.mjs. -->';
  for (const file of ['index.html', 'fees.html']) {
    const metadata = [
      site ? `  <link rel="canonical" href="${escapeAttribute(file === 'index.html' ? site : new URL(file, site).href)}">` : '',
      naverToken ? `  <meta name="naver-site-verification" content="${naverToken}">` : '',
      bingToken ? `  <meta name="msvalidate.01" content="${bingToken}">` : ''
    ].filter(Boolean).join('\n');
    const html = readFileSync(join(target, file), 'utf8');
    if (!html.includes(marker)) throw new Error(`Deployment metadata marker is missing from ${file}`);
    writeFileSync(join(target, file), html.replace(marker, metadata));
  }
  for (const file of ['index.html', 'fees.html', 'operations.html']) {
    const html = readFileSync(join(target, file), 'utf8');
    if (!html.includes(ANALYTICS_MARKER)) throw new Error(`GA4 marker is missing from ${file}`);
    writeFileSync(join(target, file), html.replace(ANALYTICS_MARKER, analytics));
  }

  if (site) {
    for (const file of ['robots.txt', 'sitemap.xml']) {
      writeFileSync(join(target, file), readFileSync(join(target, file), 'utf8').replaceAll('__SITE_URL__', site));
    }
  } else {
    const robots = readFileSync(join(target, 'robots.txt'), 'utf8');
    writeFileSync(join(target, 'robots.txt'), robots.replace(/^Sitemap: __SITE_URL__sitemap\.xml\n?/m, ''));
    unlinkSync(join(target, 'sitemap.xml'));
  }

  const hostConfigPath = join(target, 'staticwebapp.config.json');
  const hostConfig = JSON.parse(readFileSync(hostConfigPath, 'utf8'));
  const headers = hostConfig.globalHeaders;
  const dataOrigin = dataBase.startsWith('https:') ? new URL(dataBase).origin : '';
  const analyticsConnections = gaMeasurementId ? ' https://www.googletagmanager.com https://*.google-analytics.com https://www.google.com' : '';
  headers['content-security-policy'] = headers['content-security-policy'].replace(
    /connect-src[^;]*/,
    `connect-src 'self'${dataOrigin ? ' ' + dataOrigin : ''}${analyticsConnections}`
  );
  if (gaMeasurementId) {
    headers['content-security-policy'] = headers['content-security-policy']
      .replace(/script-src[^;]*/, "$& https://www.googletagmanager.com")
      .replace(/img-src[^;]*/, '$& https://www.googletagmanager.com https://*.google-analytics.com');
  }
  writeFileSync(hostConfigPath, JSON.stringify(hostConfig, null, 2) + '\n');
  return target;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length > 1) throw new Error('Usage: node scripts/build-web.mjs [output-directory]');
    buildWeb({
      outDir: args[0],
      dataBaseUrl: process.env.DATA_BASE_URL || './data/',
      siteUrl: process.env.PUBLIC_SITE_URL || '',
      naver: process.env.NAVER_SITE_VERIFICATION || '',
      bing: process.env.BING_SITE_VERIFICATION || '',
      gaMeasurementId: process.env.GA_MEASUREMENT_ID || ''
    });
    console.log('Static web build completed.');
  } catch (error) {
    console.error(`Web build failed: ${error.message}`);
    process.exitCode = 1;
  }
}
