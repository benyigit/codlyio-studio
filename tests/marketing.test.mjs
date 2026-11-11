import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { marketingPages, buildMarketing } from '../marketing/render.mjs';

const origin = 'https://www.codlyio.com';
const root = resolve(import.meta.dirname, '..');
const pages = marketingPages();
const match = (source, pattern) => source.match(pattern)?.[1];

test('all public marketing pages have reciprocal locale canonicals and server-rendered content', () => {
  for (const [path, html] of pages) {
    const lang = match(html, /<html lang="([^"]+)"/);
    assert.equal(match(html, /rel="canonical" href="([^"]+)"/), origin + path, path);
    assert.equal((html.match(/<h1[ >]/g) || []).length, 1, path);
    assert.ok(match(html, /name="description" content="([^"]+)"/).length > 90, path);
    for (const alternate of html.matchAll(/rel="alternate" hreflang="(tr|en)" href="([^"]+)"/g)) {
      const otherPath = new URL(alternate[2]).pathname;
      const other = pages.get(otherPath);
      assert.ok(other, `Missing locale ${alternate[2]}`);
      assert.ok(other.includes(`hreflang="${lang}" href="${origin}${path}"`), `No return locale link for ${path}`);
      assert.equal(match(other, /<html lang="([^"]+)"/), alternate[1]);
    }
    assert.ok(html.includes(lang === 'en' ? 'Your' : 'Çalışma'), `Missing translated content in ${path}`);
  }
});

test('all marketing links, fragments, and local assets resolve', async () => {
  for (const [path,html] of pages) {
    for (const [,attribute,value] of html.matchAll(/\s(href|src)="([^"]+)"/g)) {
      if (/^(https?:|mailto:|data:)/.test(value)) continue;
      const url = new URL(value, origin + path);
      if (attribute === 'href' && pages.has(url.pathname)) {
        if (url.hash) assert.ok(pages.get(url.pathname).includes(`id="${url.hash.slice(1)}"`), `${path}: broken ${value}`);
      } else if (['/privacy','/terms','/cookies'].includes(url.pathname)) {
        await access(join(root,url.pathname+'.html'));
      } else {
        await access(join(root,url.pathname));
      }
    }
  }
});

test('structured data describes a workspace and articles, without shopping offers or invented ratings', () => {
  for (const [path,html] of pages) {
    const data = JSON.parse(match(html, /<script type="application\/ld\+json">([^<]+)<\/script>/));
    const text = JSON.stringify(data);
    assert.doesNotMatch(text, /"(?:Product|Offer|AggregateRating|MerchantReturnPolicy)"/);
    if (path.includes('/journal/')) {
      assert.equal(data['@type'],'BlogPosting');
      assert.equal(data.mainEntityOfPage,origin+path);
    } else {
      assert.ok(data['@graph'].some(item=>item['@type']==='WebSite' && item.name==='Codlyio'));
    }
  }
});

test('static output and sitemap expose public content while Studio is noindex', async () => {
  const output = await mkdtemp(join(tmpdir(),'codly-marketing-'));
  try {
    await buildMarketing(output);
    const sitemap = await readFile(join(output,'sitemap.xml'),'utf8');
    for (const [path,html] of pages) {
      assert.ok(sitemap.includes(`<loc>${origin}${path}</loc>`));
      assert.equal(await readFile(join(output,path==='/'?'index.html':path.slice(1)+'.html'),'utf8'),html);
    }
    assert.doesNotMatch(sitemap,/studio\.codlyio|\/office|\/api\//);
    assert.match(await readFile(join(root,'office.html'),'utf8'),/name="robots" content="noindex,follow"/);
  } finally { await rm(output,{recursive:true,force:true}); }
});
