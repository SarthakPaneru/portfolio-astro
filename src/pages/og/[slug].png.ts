// Generates 1200×630 social preview images at build time: one default image
// and one per blog post. Rendered from SVG with sharp, so no extra services.
import type { APIRoute, GetStaticPaths } from 'astro';
import sharp from 'sharp';
import { SITE } from '../../site.config';
import { formatDate, getPosts } from '../../lib/posts';

type Props = { title: string; subtitle: string };

export const getStaticPaths = (async () => {
  const posts = await getPosts();
  return [
    { params: { slug: 'default' }, props: { title: SITE.name, subtitle: 'Software engineer · Java, Spring Boot, AWS' } },
    ...posts.map((post) => ({
      params: { slug: post.id },
      props: { title: post.data.title, subtitle: `${formatDate(post.data.pubDate)} · ${SITE.name}` },
    })),
  ];
}) satisfies GetStaticPaths;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if ((line + ' ' + word).trim().length > maxChars && line) {
      lines.push(line);
      line = word;
    } else {
      line = (line + ' ' + word).trim();
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…';
  }
  return lines;
}

export const GET: APIRoute<Props> = async ({ props }) => {
  const lines = wrap(props.title, 24, 3);
  const lineHeight = 80;
  const startY = 315 - ((lines.length - 1) * lineHeight) / 2;

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0f1113"/>
  <rect x="0" y="0" width="12" height="630" fill="#2dd4bf"/>
  <rect x="80" y="72" width="64" height="64" rx="14" fill="#2dd4bf"/>
  <text x="112" y="114" text-anchor="middle" font-family="DejaVu Sans Mono, monospace" font-size="28" font-weight="700" fill="#0f1113">sp</text>
  <text x="168" y="114" font-family="DejaVu Sans, sans-serif" font-size="28" fill="#a1a19a">${escape(new URL(SITE.url).host)}</text>
  ${lines
    .map(
      (l, i) =>
        `<text x="80" y="${startY + i * lineHeight}" font-family="DejaVu Sans, sans-serif" font-size="64" font-weight="700" fill="#e8e8e3">${escape(l)}</text>`,
    )
    .join('\n  ')}
  <text x="80" y="560" font-family="DejaVu Sans Mono, monospace" font-size="28" fill="#2dd4bf">${escape(props.subtitle)}</text>
</svg>`;

  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
