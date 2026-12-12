import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const output = resolve('dist');
let siteUrl = process.env.SITE_URL?.trim();
if (!siteUrl && existsSync('.env.local')) {
  const value = readFileSync('.env.local', 'utf8').match(/^SITE_URL=(.*)$/m)?.[1]?.trim();
  siteUrl = value?.replace(/^['"]|['"]$/g, '');
}
if (siteUrl) {
  const root = new URL(siteUrl).origin;
  const pages = ['/', '/about', '/products'];
  const urls = pages.map((page) => `  <url><loc>${root}${page}</loc></url>`).join('\n');
  writeFileSync(resolve(output, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  writeFileSync(resolve(output, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${root}/sitemap.xml\n`);
} else {
  writeFileSync(resolve(output, 'robots.txt'), 'User-agent: *\nAllow: /\n');
  const sitemap = resolve(output, 'sitemap.xml');
  if (existsSync(sitemap)) unlinkSync(sitemap);
}
