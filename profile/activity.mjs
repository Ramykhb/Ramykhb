import { readFile } from 'node:fs/promises';

const dayMs = 86_400_000;
const levels = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'];

export const dateAt = (date, offset) => new Date(Date.parse(date) + offset * dayMs).toISOString().slice(0, 10);
export const weekday = (date) => new Date(date).getUTCDay();

export function randomAt(index) {
  let bits = index + 1;
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b);
  bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35);
  return ((bits ^ (bits >>> 16)) >>> 0) / 2 ** 32;
}

export function contributionLevel(day) {
  const level = levels.indexOf(day.contributionLevel);
  if (level >= 0) return level;
  return Math.min(4, Math.ceil(Math.log2(day.contributionCount + 1)));
}

function sampleData() {
  const days = Array.from({ length: 365 }, (_, index) => {
    const random = randomAt(index * 8191);
    const count = index >= 228 && index <= 246 ? 1 + Math.floor(random * 9)
      : index >= 359 ? index === 364 ? 0 : 1 + Math.floor(random * 11)
      : random > (index > 160 ? 0.44 : 0.69) ? 1 + Math.floor(randomAt(index * 2003) ** 2 * 13) : 0;
    const date = dateAt('2026-12-16', index - 364);
    return { date, contributionCount: count, contributionLevel: levels[contributionLevel({ contributionCount: count })] };
  });
  const weeks = [];
  for (const day of days) {
    if (!weeks.length || weekday(day.date) === 0) weeks.push({ contributionDays: [] });
    weeks.at(-1).contributionDays.push(day);
  }
  const contributions = days.reduce((total, day) => total + day.contributionCount, 0);
  return {
    sample: true,
    calendar: { weeks, totalContributions: contributions },
    stats: { commits: contributions - 72, pullRequests: 48, issues: 24, stars: 12, repos: 19 },
    languages: [
      { name: 'TypeScript', size: 43 }, { name: 'Python', size: 25 }, { name: 'JavaScript', size: 13 },
      { name: 'PHP', size: 9 }, { name: 'C#', size: 6 }, { name: 'HTML', size: 4 },
    ],
  };
}

export async function readActivity(username) {
  try {
    const data = JSON.parse(await readFile(new URL('data/github.json', import.meta.url), 'utf8'));
    if (data.username.toLowerCase() === username.toLowerCase()) return data;
    console.log('Cached GitHub data belongs to a different user. Rendering sample data.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    console.log('No cached GitHub data. Rendering sample data.');
  }
  return sampleData();
}

export function streaks(days) {
  let latest = [];
  let longest = [];
  for (const day of days) {
    if (latest.length && dateAt(latest.at(-1), 1) !== day.date) latest = [];
    if (day.contributionCount === 0) {
      latest = [];
      continue;
    }
    latest.push(day.date);
    if (latest.length > longest.length) longest = [...latest];
  }
  const last = days.at(-1);
  const previous = days.at(-2);
  // A quiet final day does not end a streak that was active the day before.
  if (!latest.length && last && previous?.contributionCount && dateAt(previous.date, 1) === last.date) {
    const yesterday = days.slice(0, -1);
    for (let index = yesterday.length - 1; index >= 0; index -= 1) {
      const day = yesterday[index];
      if (!day.contributionCount || dateAt(day.date, 1) !== (latest[0] ?? last.date)) break;
      latest.unshift(day.date);
    }
  }
  return { current: latest, longest };
}

export function languageShares(languages) {
  const sorted = languages.filter(({ size }) => size > 0)
    .sort((a, b) => b.size - a.size || a.name.localeCompare(b.name, 'en'));
  const visible = sorted.slice(0, 6);
  if (sorted.length > 6) {
    const other = sorted.slice(5).reduce((total, { size }) => total + size, 0);
    visible[5] = { name: 'Other', size: other };
  }
  const total = visible.reduce((sum, { size }) => sum + size, 0);
  const shares = visible.map(({ name, size }) => {
    const exact = size / total * 100;
    return { name, percent: Math.floor(exact), remainder: exact % 1 };
  });
  const unassigned = 100 - shares.reduce((sum, { percent }) => sum + percent, 0);
  const remainders = [...shares].sort((a, b) => b.remainder - a.remainder);
  for (const share of remainders.slice(0, unassigned)) share.percent += 1;
  return shares.filter(({ percent }) => percent > 0);
}
