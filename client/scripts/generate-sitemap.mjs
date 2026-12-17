import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const output = resolve('dist');
const rootEnv = resolve(dirname(fileURLToPath(import.meta.url)), '../../.env');
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
const siteUrl = process.env.SITE_URL?.trim();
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
