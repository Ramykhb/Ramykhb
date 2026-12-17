import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { Card, escape, icon, mix, square, wrap } from './svg.mjs';
import { contributionLevel, languageShares, randomAt, readActivity, streaks, weekday } from './activity.mjs';

const config = JSON.parse(await readFile(new URL('config.json', import.meta.url), 'utf8'));
const activity = await readActivity(config.username);
const number = new Intl.NumberFormat('en-US');
const sample = activity.sample ? 'Sample data' : '';
const cardsDir = new URL('cards/', import.meta.url);
const portraitResolution = 64;
const portraitShadeCount = 25;
const portrait = await avatarPixels(config.avatar);

const pixelFont = {
  A: '0e11111f111111', B: '1e11111e11111e', C: '0f10101010100f',
  D: '1e11111111111e', E: '1f10101e10101f', F: '1f10101e101010',
  G: '0f10101711110f', H: '1111111f111111', I: '1f04040404041f',
  J: '0702020212120c', K: '11121418141211', L: '1010101010101f',
  M: '111b1515111111', N: '11191513111111', O: '0e11111111110e',
  P: '1e11111e101010', Q: '0e11111115120d', R: '1e11111e141211',
  S: '0f10100e01011e', T: '1f040404040404', U: '1111111111110e',
  V: '11111111110a04', W: '11111115151b11', X: '11110a040a1111',
  Y: '11110a04040404', Z: '1f01020408101f', ' ': '00000000000000',
  '?': '0e110106040004',
};

function insidePolygon(x, y, points) {
  if (!points?.length) return true;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function removeWhiteMatte(rgb, size) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let pixel = 0; pixel < size * size; pixel += 1) {
    const i = pixel * 3;
    const j = pixel * 4;
    const minimum = Math.min(rgb[i], rgb[i + 1], rgb[i + 2]);
    const opacity = Math.max(0, Math.min(1, (224 - minimum) / 40));
    if (opacity === 0) continue;
    // Remove white blended into the edge pixels so the portrait works on dark backgrounds.
    for (let channel = 0; channel < 3; channel += 1) {
      rgba[j + channel] = Math.max(0, Math.round(255 - (255 - rgb[i + channel]) / opacity));
    }
    rgba[j + 3] = Math.round(opacity * 255);
  }
  return sharp(rgba, { raw: { width: size, height: size, channels: 4 } });
}

async function avatarPixels({ file, crop, silhouette, removeWhiteBackground }) {
  const { data, info } = await sharp(await readFile(new URL(file, import.meta.url)))
    .rotate().toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const size = Math.round(Math.min(width, height) * crop.size);
  const left = Math.round(width * crop.left);
  const top = Math.round(height * crop.top);
  const cropImage = sharp(data, { raw: { width, height, channels } })
    .extract({ left, top, width: size, height: size });
  // Mask before resizing so white source pixels do not brighten the edge squares.
  const image = removeWhiteBackground ? removeWhiteMatte(await cropImage.raw().toBuffer(), size) : cropImage;
  const { data: pixels, info: grid } = await image.resize(portraitResolution, portraitResolution)
    .raw().toBuffer({ resolveWithObject: true });
  return Array.from({ length: portraitResolution }, (_, y) =>
    Array.from({ length: portraitResolution }, (_, x) => {
      if (!insidePolygon((x + 0.5) / grid.width, (y + 0.5) / grid.height, silhouette)) return null;
      const offset = (y * grid.width + x) * grid.channels;
      const alpha = grid.channels === 4 ? pixels[offset + 3] : 255;
      if (!alpha) return null;
      const [r, g, b] = pixels.subarray(offset, offset + 3);
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const lightness = Math.max(0, Math.min(1, (luminance - 22) / 165));
      const shade = Math.round(Math.sqrt(lightness) * (portraitShadeCount - 1));
      return { shade, opacity: alpha / 255 };
    }));
}

function portraitPalette(theme, mode) {
  const [, low, middle, red, high] = theme.squares;
  const stops = mode === 'dark'
    ? [low, mix(low, middle, 0.72), mix(middle, red, 0.52), red,
      mix(red, high, 0.5), mix(high, theme.text, 0.2), mix(high, theme.text, 0.62)]
    : [mix(high, theme.text, 0.34), high, mix(red, high, 0.5), red,
      mix(middle, red, 0.52), middle, mix(low, middle, 0.32)];
  return Array.from({ length: portraitShadeCount }, (_, index) => {
    const position = index * (stops.length - 1) / (portraitShadeCount - 1);
    return mix(stops[Math.floor(position)], stops[Math.ceil(position)], position % 1);
  });
}

function header(theme, mode) {
  const { squares: colors } = theme;
  const card = new Card(1280, 420, theme, `${config.name} (@${config.username}) · ${config.role} · ${config.location}`, 12.4);
  const portraitWidth = 344;
  const portraitPitch = portraitWidth / portraitResolution;
  const portraitTile = (portraitPitch - 0.6).toFixed(3);
  const portraitColors = portraitPalette(theme, mode);
  card.add(`<defs><pattern id="portrait-grid" x="38" y="38" width="${portraitPitch}" height="${portraitPitch}" patternUnits="userSpaceOnUse">
  <rect width="${portraitTile}" height="${portraitTile}" rx=".65" fill="${colors[0]}"/>
</pattern></defs>
<rect x="31" y="31" width="358" height="358" rx="10" fill="none" stroke="${theme.border}"/>
<rect x="38" y="38" width="${portraitWidth}" height="${portraitWidth}" fill="url(#portrait-grid)"/>`);
  portrait.forEach((row, y) => {
    const rowY = 38 + y * portraitPitch;
    const tiles = row.map((pixel, x) => {
      if (!pixel) return '';
      const opacity = pixel.opacity < 1 ? ` fill-opacity="${pixel.opacity.toFixed(2)}"` : '';
      return `<rect x="${38 + x * portraitPitch}" y="${rowY}" width="${portraitTile}" height="${portraitTile}" rx=".65" fill="${portraitColors[pixel.shade]}"${opacity}/>`;
    }).join('');
    if (tiles) card.add(card.appear(tiles, 0.1 + y * 0.022, 'reveal'));
  });

  card.add(`<path d="M421 38V382" stroke="${theme.border}"/>`);
  const gridX = 456;
  const name = Array.from(config.name.toUpperCase()).slice(0, 8);
  const nameWidth = name.length * 6 - 1;
  const columns = Math.max(25, nameWidth + 2);
  const pitch = Math.floor(788 / columns);
  const tileSize = pitch - 3;
  const gridHeight = 7 * pitch;
  const gridY = 183 - Math.floor(gridHeight / 2);
  const startColumn = Math.ceil((columns - nameWidth) / 2);
  const nameCells = [];
  name.forEach((character, index) => {
    const glyph = (pixelFont[character] ?? pixelFont['?']).match(/../g);
    glyph.forEach((row, rowIndex) => {
      for (let bit = 0; bit < 5; bit += 1) {
        if ((Number.parseInt(row, 16) & (16 >> bit)) === 0) continue;
        const column = startColumn + index * 6 + bit;
        nameCells.push(square(gridX + column * pitch, gridY + rowIndex * pitch, tileSize, '#fff'));
      }
    });
  });

  for (let x = 0; x < columns; x += 1) {
    for (let y = 0; y < 7; y += 1) {
      const rand = randomAt((y * columns + x) * 7169);
      const backgroundLevel = rand > 0.83 ? 0.24 : rand > 0.45 ? 0.12 : 0;
      card.add(square(gridX + x * pitch, gridY + y * pitch, tileSize, mix(colors[0], colors[2], backgroundLevel)));
    }
  }

  const nameHighlight = mode === 'dark' ? mix(colors[4], theme.text, 0.42) : mix(colors[4], colors[3], 0.48);
  const nameShadow = mode === 'dark' ? mix(colors[4], colors[3], 0.32) : mix(colors[4], theme.text, 0.2);
  card.add(`<defs>
<clipPath id="name-shape">${nameCells.join('')}</clipPath>
<linearGradient id="name-tone" x2="0" y2="1">
  <stop stop-color="${nameHighlight}"/>
  <stop offset=".58" stop-color="${colors[4]}"/>
  <stop offset="1" stop-color="${nameShadow}"/>
</linearGradient>
<linearGradient id="sweep">
  <stop stop-color="${theme.card}" stop-opacity="0"/>
  <stop offset=".5" stop-color="${mode === 'dark' ? theme.text : theme.card}" stop-opacity="${mode === 'dark' ? '.55' : '.22'}"/>
  <stop offset="1" stop-color="${theme.card}" stop-opacity="0"/>
</linearGradient></defs>
<g clip-path="url(#name-shape)">
  <rect x="${gridX}" y="${gridY}" width="${columns * pitch}" height="${gridHeight}" fill="url(#name-tone)"/>
  <rect class="name-sweep" x="${gridX - 130}" y="${gridY}" width="122" height="${gridHeight}" fill="url(#sweep)" opacity="0"/>
</g>`);
  const sweepDistance = columns * pitch + 130;
  card.css.push(`
.name-sweep{animation:sweep 12.4s linear infinite}
@keyframes sweep{0%,18%{opacity:0;transform:translateX(0)}19%{opacity:1}31%{opacity:1;transform:translateX(${sweepDistance}px)}32%,100%{opacity:0;transform:translateX(${sweepDistance}px)}}`);

  card.add(icon('github', 456, 38, 21, theme.secondary));
  card.add(card.label(`@${config.username}`, 489, 56, { size: 21, fill: theme.secondary }));
  card.add(card.appear(card.label(config.role, 456, 328, { size: 29, weight: 700, maxWidth: 784 }), 1.28, 'reveal'));
  card.add(card.appear(icon('pin', 456, 354, 23, theme.secondary)
    + card.label(config.location, 488, 375, { size: 23, fill: theme.secondary }), 1.46, 'reveal'));
  return card;
}

function about(theme) {
  const rows = [...config.about].sort((a, b) => b.date.localeCompare(a.date, 'en'));
  const card = new Card(1280, 115 + rows.length * 55, theme, `About · ${rows.map(({ message, date }) => `${message} (${date})`).join(' · ')}`);
  card.heading('About', 'git log --graph');
  const first = 112;
  if (rows.length) {
    const length = Math.max(1, (rows.length - 1) * 55);
    card.add(`<path class="branch" d="M53 ${first}v${length}" pathLength="1" fill="none" stroke="${theme.squares[2]}" stroke-width="3"/>`);
    const end = (0.13 + (rows.length - 1) * 0.24) / card.duration * 100;
    card.css.push(`
.branch{animation:draw-branch 12s linear infinite}
@keyframes draw-branch{0%,1%{stroke-dasharray:0 1}${Math.max(2, end).toFixed(2)}%,93%{stroke-dasharray:1 0}98%,100%{stroke-dasharray:0 1}}`);
  }
  rows.forEach(({ message, date }, index) => {
    const y = first + index * 55;
    const hash = createHash('sha256').update(message).digest('hex').slice(0, 7);
    const head = index === 0 ? `(HEAD -> ${config.branch})` : '';
    const headWidth = Math.min(head.length * 13, 260);
    const messageX = head ? 200 + headWidth : 199;
    const accent = theme.squares[4];
    const markup = square(46, y - 7, 14, index === 0 ? accent : theme.squares[2])
      + card.label(hash, 80, y + 8, { size: 22, fill: theme.secondary })
      + (head ? card.label(head, 199, y + 8, { size: 21, weight: 700, fill: accent, maxWidth: headWidth - 10 }) : '')
      + card.label(message, messageX, y + 8, { size: 24, weight: index === 0 ? 700 : 400, maxWidth: 1080 - messageX })
      + card.label(date, 1244, y + 8, { size: 22, fill: theme.secondary, anchor: 'end' });
    card.add(card.appear(markup, 0.13 + index * 0.24, 'reveal'));
  });
  return card;
}

function stack(theme) {
  const rows = Math.ceil(config.stack.length / 8);
  const card = new Card(1280, 116 + rows * 152, theme, `Tech stack · ${config.stack.map(([name]) => name).join(', ')}`);
  card.heading('Tech stack');
  config.stack.forEach(([name, slug], index) => {
    const x = 36 + index % 8 * 152.5;
    const y = 94 + Math.floor(index / 8) * 152;
    const tile = square(x, y, 140, mix(theme.card, theme.squares[0], 0.66), `stroke="${theme.border}"`)
      + icon(slug, x + 48, y + 28, 44, theme.squares[4])
      + card.label(name, x + 70, y + 109, { size: 19, weight: 700, anchor: 'middle', maxWidth: 128 });
    card.add(card.appear(tile, 0.10 + index * 0.055, 'flip'));
  });
  return card;
}

const metrics = [['Commits', 'commits'], ['PRs', 'pullRequests'], ['Issues', 'issues'], ['Stars', 'stars'], ['Repos', 'repos']];

function stats(theme) {
  const { stats: values } = activity;
  const title = `GitHub stats · ${sample ? `${sample} · ` : ''}${metrics.map(([name, key]) => `${name} ${number.format(values[key])}`).join(' · ')}`;
  const card = new Card(630, 370, theme, title);
  card.heading('GitHub stats', sample);
  const max = Math.max(...metrics.map(([, key]) => values[key]), 1);
  const slots = 8;
  const base = 291;
  card.add(`<path d="M36 305H594" stroke="${theme.border}"/>`);
  metrics.forEach(([name, key], index) => {
    const x = 89 + index * 113;
    const count = values[key];
    const blocks = count === 0 ? 0 : Math.max(1, Math.round(Math.log1p(count) / Math.log1p(max) * slots));
    for (let i = 0; i < slots; i += 1) {
      const y = base - i * 22 - 18;
      card.add(square(x - 9, y, 18, theme.squares[0]));
      if (i < blocks) {
        const fill = theme.squares[1 + Math.floor(i * 3 / Math.max(1, blocks - 1))];
        card.add(card.appear(square(x - 9, y, 18, fill), 0.12 + i * 0.095 + index * 0.09, 'drop'));
      }
    }
    const labelY = base - blocks * 22 - 8;
    const valueLabel = card.label(number.format(count), x, labelY, { size: 27, weight: 700, anchor: 'middle', maxWidth: 101 });
    const labelBacking = `<rect x="${x - 53}" y="${labelY - 25}" width="106" height="32" rx="4" fill="${theme.card}"/>`;
    card.add(card.appear(labelBacking + valueLabel, 0.25 + blocks * 0.095 + index * 0.09, 'drop'));
    card.add(card.label(name, x, 341, { size: 21, fill: theme.secondary, anchor: 'middle' }));
  });
  return card;
}

function languages(theme, mode) {
  const shares = languageShares(activity.languages);
  const detail = shares.length ? shares.map(({ name, percent }) => `${name} ${percent}%`).join(' · ') : 'No language data';
  const card = new Card(630, 370, theme, `Languages by repository size · ${sample ? `${sample} · ` : ''}${detail}`);
  card.heading('Languages', sample);
  const colors = mode === 'dark'
    ? [theme.squares[4], theme.squares[3], mix(theme.squares[3], theme.text, .6), theme.squares[2], mix(theme.squares[2], theme.text, .3), mix(theme.squares[1], theme.text, .75)]
    : [theme.squares[4], theme.squares[3], theme.squares[2], mix(theme.squares[4], theme.text, .52), mix(theme.squares[2], theme.squares[4], .53), theme.squares[1]];
  const cells = shares.flatMap(({ percent }, index) => Array(percent).fill(colors[index]));
  for (let index = 0; index < 100; index += 1) {
    const x = 36 + (index % 10) * 23;
    const y = 99 + Math.floor(index / 10) * 23;
    card.add(square(x, y, 19, theme.squares[0]));
    if (cells[index]) card.add(card.appear(square(x, y, 19, cells[index]), 0.10 + index * 0.019));
  }
  if (!shares.length) card.add(card.label('No language data', 294, 137, { size: 21, fill: theme.secondary }));
  shares.forEach(({ name, percent }, index) => {
    const y = 121 + index * 37;
    const row = square(294, y - 14, 15, colors[index])
      + card.label(name, 321, y, { size: 22, maxWidth: 190 })
      + card.label(`${percent}%`, 595, y, { size: 22, weight: 700, anchor: 'end' });
    card.add(card.appear(row, 0.3 + index * 0.2, 'reveal'));
  });
  card.add(card.label('1 square = 1% of repository bytes', 36, 350, { size: 17, fill: theme.secondary }));
  return card;
}

const month = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function range(first, last, includeYear = false) {
  if (!first || !last) return 'No active days';
  if (first === last) return shortDate.format(new Date(first));
  const dates = [first, last].map((date) => {
    const label = shortDate.format(new Date(date));
    return includeYear || first.slice(0, 4) !== last.slice(0, 4) ? `${label}, ${date.slice(0, 4)}` : label;
  });
  return dates.join(' – ');
}

function streak(theme) {
  const { calendar } = activity;
  const days = calendar.weeks.flatMap(({ contributionDays }) => contributionDays);
  const { current, longest } = streaks(days);
  const total = number.format(calendar.totalContributions);
  const details = [
    ['Contributions', total, range(days[0]?.date, days.at(-1)?.date, true)],
    ['Current streak', `${current.length} ${current.length === 1 ? 'day' : 'days'}`, range(current[0], current.at(-1))],
    ['Longest streak', `${longest.length} ${longest.length === 1 ? 'day' : 'days'}`, range(longest[0], longest.at(-1))],
  ];
  const title = ['Contribution streak', sample, ...details.map(([label, value, dates]) => `${label} ${value} (${dates})`)].filter(Boolean).join(' · ');
  const card = new Card(1280, 351, theme, title, 12.8);
  card.heading('Contribution streak', sample || 'Past year');
  const originX = 85;
  const originY = 129;
  const pitch = 15;
  const longestIndices = new Map(longest.map((date, index) => [date, index]));
  const highlights = [];
  let previousMonth;
  let lastLabel = -8;
  calendar.weeks.forEach(({ contributionDays }, column) => {
    const end = contributionDays.at(-1)?.date;
    const monthKey = end?.slice(0, 7);
    const x = originX + column * pitch;
    if (monthKey && monthKey !== previousMonth && column - lastLabel >= 3 && column < 51) {
      card.add(card.label(month.format(new Date(end)), x, 111, { size: 17, fill: theme.secondary }));
      lastLabel = column;
      previousMonth = monthKey;
    }
    contributionDays.forEach((day) => {
      const row = weekday(day.date);
      const y = originY + row * pitch;
      const level = contributionLevel(day);
      card.add(square(x, y, 12, theme.squares[0]));
      if (level) card.add(card.appear(square(x, y, 12, theme.squares[level]), .10 + (column + row) * .025));
      if (longestIndices.has(day.date)) {
        const delay = 1.8 + longestIndices.get(day.date) * Math.min(.13, 2.6 / longest.length);
        const highlight = square(x, y, 12, theme.squares[4], `stroke="${theme.text}" stroke-width="1.4"`);
        highlights.push(card.appear(highlight, delay));
      }
    });
  });
  card.add(...highlights);
  for (const [label, row] of [['Mon', 1], ['Wed', 3], ['Fri', 5]]) {
    card.add(card.label(label, 36, originY + row * pitch + 10, { size: 16, fill: theme.secondary }));
  }

  const legendY = 262;
  card.add(card.label('Less', 85, legendY + 11, { size: 16, fill: theme.secondary }));
  theme.squares.forEach((color, index) => card.add(square(135 + index * 17, legendY, 12, color)));
  card.add(card.label('More', 224, legendY + 11, { size: 16, fill: theme.secondary }));
  card.add(square(318, legendY, 12, theme.squares[4], `stroke="${theme.text}" stroke-width="1.4"`));
  card.add(card.label('Longest streak', 340, legendY + 11, { size: 16, fill: theme.secondary }));
  card.add(`<path d="M904 96V326" stroke="${theme.border}"/>`);
  details.forEach(([label, value, dates], index) => {
    const y = 124 + index * 76;
    const markup = card.label(label, 930, y, { size: 18, fill: theme.secondary })
      + card.label(value, 930, y + 29, { size: 27, weight: 700 })
      + card.label(dates, 930, y + 51, { size: 17, fill: theme.secondary, maxWidth: 310 });
    card.add(card.appear(markup, 0.25 + index * 0.3, 'reveal'));
  });
  return card;
}

function projectsHeading(theme) {
  const card = new Card(1280, 86, theme, 'Projects', 10.8);
  card.add(card.appear(icon('repo', 36, 26, 31, theme.squares[4])
    + card.label('Projects', 85, 55, { size: 32, weight: 700 }), 0.15, 'reveal'));
  return card;
}

const languageColors = { TypeScript: '#3178c6', Python: '#3572a5', 'C#': '#178600' };

function project(theme, item) {
  const { name, description, language, technology, tags } = item;
  const lines = wrap(description, 44);
  const card = new Card(630, 218 + Math.max(0, lines.length - 3) * 26, theme,
    `${name} · ${description} · ${language} · ${technology.join(', ')} · ${tags.join(', ')}`, 11.6);
  const top = icon('repo', 31, 24, 25, theme.squares[4])
    + card.label(name, 70, 47, { size: 31, weight: 700, maxWidth: 480 })
    + icon('arrow', 571, 24, 26, theme.secondary);
  card.add(card.appear(top, 0.12, 'reveal'));
  lines.forEach((line, index) => card.add(card.appear(card.label(line, 31, 83 + index * 25, {
    size: 21, maxWidth: 568,
  }), 0.31 + index * 0.07, 'reveal')));
  const metaY = card.height - 55;
  const techX = 53 + language.length * 12 + 22;
  card.add(card.appear(`<circle cx="37" cy="${metaY - 7}" r="6" fill="${languageColors[language] ?? theme.squares[4]}"/>`
    + card.label(language, 53, metaY, { size: 18, weight: 700 })
    + card.label(technology.join(' · '), techX, metaY, { size: 17, fill: theme.secondary, maxWidth: 598 - techX }), 0.64, 'reveal'));
  let tagX = 31;
  for (const [index, tag] of tags.entries()) {
    const width = tag.length * 10 + 25;
    const y = card.height - 37;
    const markup = `<rect x="${tagX}" y="${y}" width="${width}" height="23" rx="4" fill="${theme.squares[0]}"/>`
      + card.label(tag, tagX + 12, y + 17, { size: 16, fill: theme.secondary });
    card.add(card.appear(markup, 0.79 + index * 0.13));
    tagX += width + 9;
  }
  return card;
}

function link(theme, { label, icon: slug }) {
  const card = new Card(294, 81, theme, label, 11.2);
  card.add(card.appear(square(17, 15, 50, theme.squares[0]) + icon(slug, 29, 27, 26, theme.squares[4]), 0.12, 'flip'));
  card.add(card.appear(card.label(label, 82, 48, { size: 25, weight: 700, maxWidth: 150 })
    + icon('arrow', 247, 29, 23, theme.secondary), 0.31, 'reveal'));
  return card;
}

function footer(theme) {
  const command = `git push origin ${config.branch}`;
  const status = 'Everything up-to-date';
  const card = new Card(1280, 86, theme, `${command} · ${status}`, 12);
  card.add(card.appear(icon('terminal', 34, 28, 25, theme.squares[4])
    + card.label(command, 75, 51, { size: 23, weight: 700, maxWidth: 295 }), 0.12, 'reveal'));
  for (let i = 0; i < 24; i += 1) {
    const x = 387 + i * 20;
    card.add(square(x, 35, 15, theme.squares[0]));
    card.add(card.appear(square(x, 35, 15, theme.squares[1 + Math.floor(i / 6)]), 0.3 + i * 0.05));
  }
  card.add(card.appear(card.label(status, 1244, 51, { size: 23, fill: theme.text, anchor: 'end' }), 1.67, 'reveal'));
  return card;
}

const entries = [
  [{ id: 'header', render: header }],
  [{ id: 'about', render: about }],
  [{ id: 'stack', render: stack }],
  [{ id: 'stats', width: 49, render: stats }, { id: 'languages', width: 49, render: languages }],
  [{ id: 'streak', render: streak }],
  [{ id: 'projects', render: projectsHeading }],
  ...config.projects.reduce((rows, item, index) => {
    if (index % 2 === 0) rows.push([]);
    rows.at(-1).push({ id: `project-${index + 1}`, width: 49, url: item.url, render: (theme) => project(theme, item) });
    return rows;
  }, []),
  config.links.map((item, index) => ({ id: `link-${index + 1}`, width: 23, url: item.url, render: (theme) => link(theme, item) })),
  [{ id: 'footer', render: footer }],
];

function picture({ id, url, width = 100, alt }) {
  const path = `./profile/cards/${id}`;
  const markup = `<picture><source media="(prefers-color-scheme: dark)" srcset="${path}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="${path}-light.svg"><img src="${path}-light.svg" width="${width}%" alt="${escape(alt)}"></picture>`;
  return url ? `<a href="${escape(url)}">${markup}</a>` : markup;
}

await mkdir(cardsDir, { recursive: true });
const generated = new Set();
await Promise.all(entries.flat().map(async (entry) => {
  await Promise.all(Object.entries(config.palette).map(async ([mode, theme]) => {
    const card = entry.render(theme, mode);
    const file = `${entry.id}-${mode}.svg`;
    generated.add(file);
    entry.alt = card.title;
    await writeFile(new URL(file, cardsDir), await card.svg());
  }));
}));
for (const file of await readdir(cardsDir)) {
  if (/^(?:project|link)-\d+-(?:light|dark)\.svg$/.test(file) && !generated.has(file)) await rm(new URL(file, cardsDir));
}
const readme = entries.filter((row) => row.length).map((row) => `<p align="center">\n  ${row.map(picture).join(' ')}\n</p>`).join('\n\n');
await writeFile(new URL('../README.md', import.meta.url), `<!-- Generated by profile/render.mjs. Edit profile/config.json. -->\n\n${readme}\n`);
console.log(`Rendered ${generated.size} SVG cards and README.md.`);
