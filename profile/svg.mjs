import { readFile } from 'node:fs/promises';
import subsetFont from 'subset-font';
import * as icons from 'simple-icons';

const fonts = new Map();
const subsets = new Map();

export function escape(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[char]);
}

export function square(x, y, size, color, extra = '') {
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size < 15 ? 1.4 : 3}" fill="${color}" ${extra}/>`;
}

export function mix(from, to, amount) {
  const rgb = [1, 3, 5].map((i) => {
    const start = Number.parseInt(from.slice(i, i + 2), 16);
    const end = Number.parseInt(to.slice(i, i + 2), 16);
    return Math.round(start + (end - start) * amount).toString(16).padStart(2, '0');
  });
  return `#${rgb.join('')}`;
}

const brandIcons = new Map(Object.values(icons).filter((icon) => icon?.slug).map((icon) => [icon.slug, icon.path]));
const fallbackIcons = {
  java: 'M5 13h11v4a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 14h2a2 2 0 1 1 0 4h-2M8 10c-3-3 4-4 1-7m4 7c-2-2 4-4 2-6M3 23h16',
  linkedin: 'M5 10v11m0-17v1m6 16V10m0 4c0-5 8-5 8 0v7',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18',
  repo: 'M5 3h14v16H7a2 2 0 0 0 0 4h12M5 3v18m4-14h6m-6 4h4',
  pin: 'M12 22S5 15 5 9a7 7 0 1 1 14 0c0 6-7 13-7 13zM12 7a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  arrow: 'M6 18 18 6M6 6h12v12',
  terminal: 'm4 6 6 6-6 6m9 0h7',
};

export function icon(slug, x, y, size, color) {
  const logo = brandIcons.get(slug);
  const path = logo ? `fill="${color}"` : `fill="none" stroke="${color}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"`;
  return `<g transform="translate(${x} ${y}) scale(${size / 24})"><path d="${logo ?? fallbackIcons[slug] ?? fallbackIcons.code}" ${path}/></g>`;
}

async function fontCSS(weight, characters) {
  const glyphs = [...characters].sort().join('');
  const key = `${weight}:${glyphs}`;
  if (!fonts.has(weight)) {
    const path = import.meta.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${weight}-normal.woff2`);
    fonts.set(weight, readFile(new URL(path)));
  }
  if (!subsets.has(key)) {
    const subset = fonts.get(weight).then((bytes) => subsetFont(bytes, glyphs, { targetFormat: 'woff2' }));
    subsets.set(key, subset);
  }
  const base64 = (await subsets.get(key)).toString('base64');
  return `@font-face{font-family:JetBrains;src:url(data:font/woff2;base64,${base64}) format("woff2");font-weight:${weight};font-display:block}`;
}

const start = {
  pop: 'opacity:0;transform:scale(.55)',
  drop: 'opacity:0;transform:translateY(-19px)',
  flip: 'opacity:0;transform:scaleX(.12)',
  reveal: 'opacity:0',
};

export class Card {
  constructor(width, height, theme, title, duration = 12) {
    Object.assign(this, { width, height, theme, title, duration });
    this.parts = [];
    this.css = [];
    this.characters = new Map();
    this.animations = new Map();
  }

  add(...markup) {
    this.parts.push(...markup);
  }

  label(value, x, y, { size = 24, fill = this.theme.text, weight = 400, anchor = 'start', spacing = 0, maxWidth } = {}) {
    const characters = this.characters.get(weight) ?? new Set();
    for (const char of String(value)) characters.add(char);
    this.characters.set(weight, characters);
    const naturalWidth = [...String(value)].length * size * 0.6;
    const fit = maxWidth && naturalWidth > maxWidth ? `textLength="${maxWidth}" lengthAdjust="spacingAndGlyphs"` : '';
    return `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" letter-spacing="${spacing}" ${fit}>${escape(value)}</text>`;
  }

  heading(label, note) {
    this.add(this.label(label, 36, 57, { size: 32, weight: 700 }));
    if (note) {
      this.add(this.label(note, this.width - 36, 54, {
        size: 19, fill: this.theme.secondary, anchor: 'end',
      }));
    }
    this.add(`<path d="M36 77H${this.width - 36}" stroke="${this.theme.border}"/>`);
  }

  appear(markup, delay = 0, effect = 'pop') {
    const tick = Math.round(delay * 20);
    const key = `${effect}-${tick}`;
    this.animations.set(key, { effect, delay: tick / 20 });
    return `<g class="${key}">${markup}</g>`;
  }

  async svg() {
    const { width, height, theme, duration } = this;
    const fonts = await Promise.all([...this.characters].map(([weight, chars]) => fontCSS(weight, chars)));
    const keyframes = [...this.animations].map(([key, { effect, delay }]) => {
      const begin = (delay / duration * 100).toFixed(2);
      const end = ((delay + 0.33) / duration * 100).toFixed(2);
      const hidden = begin === '0.00' ? '0%' : `0%,${begin}%`;
      return `.${key}{transform-box:fill-box;transform-origin:center;animation:${key} ${duration}s ease-in-out infinite}
@keyframes ${key}{${hidden}{${start[effect]}}${end}%,93%{opacity:1;transform:none}98%,100%{${start[effect]}}}`;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title">
<title id="title">${escape(this.title)}</title>
<style>
${fonts.join('\n')}
text{font-family:JetBrains,monospace}
@media (prefers-reduced-motion:no-preference){
${[...keyframes, ...this.css].join('\n')}
}
</style>
<rect x=".75" y=".75" width="${width - 1.5}" height="${height - 1.5}" rx="18" fill="${theme.card}" stroke="${theme.border}" stroke-width="1.5"/>
${this.parts.join('\n')}
</svg>
`;
  }
}

export function wrap(text, columns) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + word.length + 1 > columns) {
      lines.push(line);
      line = '';
    }
    line += line ? ` ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}
