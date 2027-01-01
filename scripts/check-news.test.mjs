import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./check-news.mjs', import.meta.url));
const NEWS_FILE = 'frontend/src/news.json';
const OLD = { id: 1, date: '2027-01-01', title: 'Gammel', text: 'En gammel nyhed.' };
const NEW = { id: 2, date: '2027-01-02', title: 'Ny', text: 'En ny nyhed.' };

let repo;
const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });

function write(path, content) {
  const file = join(repo, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
}

function commit(message, files) {
  for (const [path, content] of Object.entries(files)) write(path, content);
  git('add', '-A');
  git('commit', '-m', message);
}

function check(base = 'main') {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, base], { cwd: repo, encoding: 'utf8' });
  return { passed: status === 0, output: stdout + stderr };
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'check-news-'));
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
  commit('First', { [NEWS_FILE]: [OLD], 'frontend/src/App.tsx': 'old', 'frontend/src/Old.tsx': 'old' });
  git('checkout', '-b', 'feature');
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

test('a missing entry fails and says what to do', () => {
  commit('Change', { 'frontend/src/App.tsx': 'new' });
  const { passed, output } = check();
  assert.equal(passed, false);
  assert.match(output, /frontend\/src\/news\.json/);
  assert.match(output, /Ingen nyhed: <grund>/);
});

for (const path of ['frontend/index.html', 'frontend/public/icon.svg']) {
  test(`a change in ${path} needs an entry`, () => {
    commit('Change', { [path]: 'new' });
    assert.equal(check().passed, false);
  });
}

test('a new entry passes', () => {
  commit('Change', { 'frontend/src/App.tsx': 'new', [NEWS_FILE]: [NEW, OLD] });
  assert.equal(check().passed, true);
});

test('the first entries pass when the base has no news file', () => {
  git('checkout', 'main');
  git('rm', NEWS_FILE);
  git('commit', '-m', 'No news');
  git('checkout', '-b', 'first-news');
  commit('Change', { 'frontend/src/App.tsx': 'new', [NEWS_FILE]: [OLD] });
  assert.equal(check().passed, true);
});

test('only correcting an old entry fails', () => {
  commit('Change', { 'frontend/src/App.tsx': 'new', [NEWS_FILE]: [{ ...OLD, title: 'Rettet', date: '2027-01-02' }] });
  assert.equal(check().passed, false);
});

test('moving a file out of the frontend needs an entry', () => {
  git('mv', 'frontend/src/Old.tsx', 'Old.tsx');
  git('commit', '-m', 'Move');
  assert.equal(check().passed, false);
});

test('"Ingen nyhed" with a reason passes, also in an earlier commit', () => {
  commit('Change\n\nIngen nyhed: kun oprydning', { 'frontend/src/App.tsx': 'new' });
  commit('More', { 'frontend/src/App.tsx': 'newer' });
  assert.equal(check().passed, true);
});

for (const line of ['Ingen nyhed:', 'Ingen nyhed:   ', 'Ingen nyhed: <grund>', 'Ingen nyhed:\nNæste linje']) {
  test(`${JSON.stringify(line)} without a reason fails`, () => {
    commit(`Change\n\n${line}`, { 'frontend/src/App.tsx': 'new' });
    assert.equal(check().passed, false);
  });
}

test('"Ingen nyhed" on the base branch does not count', () => {
  git('checkout', 'main');
  commit('Other\n\nIngen nyhed: en anden ændring', { 'frontend/src/Other.tsx': 'new' });
  git('checkout', 'feature');
  commit('Change', { 'frontend/src/App.tsx': 'new' });
  git('merge', 'main', '-m', 'Merge main');
  assert.equal(check().passed, false);
});

test('new entries on the base branch do not count, as in the merge commit GitHub checks out', () => {
  commit('Change', { 'frontend/src/App.tsx': 'new' });
  git('checkout', 'main');
  commit('Other', { [NEWS_FILE]: [NEW, OLD] });
  git('checkout', '--detach');
  git('merge', '--no-ff', 'feature', '-m', 'Merge pull request');
  assert.equal(check().passed, false);
});

test('backend, tests, documentation and packages need no entry', () => {
  commit('Change', {
    'backend/Program.cs': 'new', 'frontend/e2e/game.spec.ts': 'new', 'CLAUDE.md': 'new',
    'frontend/package.json': '{}', 'frontend/package-lock.json': '{}',
  });
  assert.equal(check().passed, true);
});

test('changes that are not committed yet are checked too', () => {
  write('frontend/src/New.tsx', 'new');
  assert.equal(check().passed, false);
  write(NEWS_FILE, [NEW, OLD]);
  assert.equal(check().passed, true);
});

test('a commit message is never run as a command', () => {
  commit('Change $(touch hacked) `touch hacked`\n\nIngen nyhed: $(touch hacked)', { 'backend/a.cs': 'x', 'frontend/src/App.tsx': 'new' });
  assert.equal(check().passed, true);
  assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }), '');
});

const invalid = {
  'a date that does not exist': [{ ...NEW, date: '2027-02-30' }, OLD],
  'a date in another format': [{ ...NEW, date: '2. januar 2027' }, OLD],
  'an empty title': [{ ...NEW, title: ' ' }, OLD],
  'an empty text': [{ ...NEW, text: '' }, OLD],
  'the oldest first': [OLD, NEW],
  'an older date above a newer one': [{ ...NEW, date: '2026-12-31' }, OLD],
  'an id used twice': [{ ...NEW, id: 1 }, OLD],
  'something that is not JSON': '[{',
  'something that is not a list': {},
};
for (const [name, news] of Object.entries(invalid)) {
  test(`${name} fails`, () => {
    commit('Change\n\nIngen nyhed: test', { [NEWS_FILE]: news });
    const { passed, output } = check();
    assert.equal(passed, false);
    assert.match(output, /news\.json/);
  });
}

test('an unknown base branch fails with an explanation', () => {
  const { passed, output } = check('origin/main');
  assert.equal(passed, false);
  assert.match(output, /git fetch origin/);
});
