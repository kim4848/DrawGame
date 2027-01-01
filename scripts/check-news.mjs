// Checks that a change the players can notice also adds an entry to the news page.
// Usage: node scripts/check-news.mjs [base branch, default origin/main]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const NEWS_FILE = 'frontend/src/news.json';
const PLAYER_PATHS = ['frontend/src', 'frontend/index.html', 'frontend/public'];
const REASON_PLACEHOLDER = '<grund>';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e8 });

function fail(...lines) {
  console.error(lines.join('\n'));
  process.exit(1);
}

function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function findFormatErrors(news) {
  if (!Array.isArray(news)) return ['Filen skal være en liste.'];
  const errors = [];
  news.forEach((item, i) => {
    const name = `Nyhed nr. ${i + 1}`;
    if (!Number.isInteger(item?.id) || item.id < 1) errors.push(`${name}: "id" skal være et helt tal over 0.`);
    if (!isRealDate(item?.date)) errors.push(`${name}: "date" skal være en rigtig dato som 2027-01-31.`);
    for (const field of ['title', 'text']) {
      if (typeof item?.[field] !== 'string' || !item[field].trim()) errors.push(`${name}: "${field}" mangler.`);
    }
    const newer = news[i - 1];
    if (newer && !(newer.id > item?.id)) errors.push(`${name}: "id" skal være lavere end i nyheden ovenover.`);
    if (newer && newer.date < item?.date) errors.push(`${name}: er nyere end nyheden ovenover. Den nyeste skal stå øverst.`);
  });
  return errors;
}

function readNewsIdsAt(commit) {
  try {
    return JSON.parse(git('show', `${commit}:${NEWS_FILE}`)).map((item) => item.id);
  } catch {
    return []; // The file did not exist yet
  }
}

process.chdir(git('rev-parse', '--show-toplevel').trim());

let news;
try {
  news = JSON.parse(readFileSync(join(process.cwd(), NEWS_FILE), 'utf8'));
} catch (error) {
  fail(`${NEWS_FILE} kan ikke læses: ${error.message}`);
}
const formatErrors = findFormatErrors(news);
if (formatErrors.length > 0) fail(`Fejl i ${NEWS_FILE}:`, ...formatErrors);

const baseBranch = process.argv[2] ?? 'origin/main';
let base;
try {
  base = git('merge-base', baseBranch, 'HEAD').trim();
} catch {
  fail(`Kan ikke sammenligne med ${baseBranch}. Hent hele historikken med "git fetch origin".`);
}

// Includes changes that are not committed yet, so the check can be run before the commit
const changed = git('diff', '--name-only', '--no-renames', base, '--', ...PLAYER_PATHS)
  + git('ls-files', '--others', '--exclude-standard', '--', ...PLAYER_PATHS);
if (!changed) {
  console.log('OK: Ingen ændringer, som spillerne kan se.');
  process.exit();
}

const oldIds = new Set(readNewsIdsAt(base));
if (news.some((item) => !oldIds.has(item.id))) {
  console.log('OK: Der er en ny nyhed.');
  process.exit();
}

const reason = [...git('log', '--format=%B', `${base}..HEAD`).matchAll(/^Ingen nyhed:(.*)$/gm)]
  .map((match) => match[1].trim())
  .find((text) => text && text !== REASON_PLACEHOLDER);
if (reason) {
  console.log(`OK: Ingen nyhed: ${reason}`);
  process.exit();
}

fail(
  'Ændringen kan ses af spillerne, men der er ingen ny nyhed.',
  `Skriv den øverst i ${NEWS_FILE} med et nyt "id", på dansk, til spillerne og uden teknik.`,
  'At rette en gammel nyhed tæller ikke.',
  'Kan spillerne ikke mærke ændringen, så skriv denne linje med en grund i en commit:',
  `Ingen nyhed: ${REASON_PLACEHOLDER}`,
);
