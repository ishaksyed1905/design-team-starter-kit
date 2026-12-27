#!/usr/bin/env node
// Adds the team workflow to a project: node setup.mjs <project folder> [--yes]
//   --auto            set it up at once, without questions (used by the setup-project skill)
//   --detect          only report what it found, as JSON
//   --answers <file>  take the answers from a JSON file (used by the setup-project skill)
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const KIT = fileURLToPath(new URL('./kit', import.meta.url));
const CONFIG = 'workflow/config.json';
const IMPORT = '@workflow/claude.md';
const HOOKS = 'workflow/githooks';
const PREPARE = `git config core.hooksPath ${HOOKS} || true`;
/** Filled in by the team, so they are only ever created, never compared or replaced. */
const TEAM_PAGES = ['workflow/owners.md', 'workflow/kickoff.md'];

function git(dir, ...args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/** A short, valid Cloudflare name. Addresses look like pr-12-<name>, and that part can be 63 characters at most. */
export function workerName(name, folder) {
  const slug = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');
  const base = slug(name) || slug(folder) || 'project';
  return `${/^[a-z]/.test(base) ? base : `p-${base}`}-preview`;
}

/** Whether the project already uses git hooks. Ours would switch those off, including the one that uploads large files. */
function usesOwnHooks(dir) {
  const active = git(dir, 'config', 'core.hooksPath');
  if (active) return active !== HOOKS;
  const folder = resolve(dir, git(dir, 'rev-parse', '--git-path', 'hooks') || '.git/hooks');
  if (existsSync(folder) && readdirSync(folder).some((f) => !f.endsWith('.sample') && !f.startsWith('.'))) return true;
  if (['lefthook.yml', 'lefthook.yaml', '.lefthook.yml', '.pre-commit-config.yaml', '.husky'].some((f) => existsSync(join(dir, f)))) return true;
  const attributes = join(dir, '.gitattributes');
  if (existsSync(attributes) && readFileSync(attributes, 'utf8').includes('filter=lfs')) return true;
  const prepare = readJson(dir, 'package.json').scripts?.prepare;
  return Boolean(prepare) && !prepare.includes(HOOKS);
}

function readJson(dir, file) {
  const path = join(dir, file);
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`${file} can't be read, so nothing was changed. Fix it and try again: ${error.message}`);
  }
}

/** Why a file can't be written safely: a link would change something else, or a file is where a folder should be. */
function blocked(dir, path) {
  let at = dir;
  for (const part of path.split('/')) {
    at = join(at, part);
    const found = lstatSync(at, { throwIfNoEntry: false });
    if (!found) return null;
    if (found.isSymbolicLink()) return `${relative(dir, at)} is a link to another place`;
    if (at !== join(dir, path) && !found.isDirectory()) return `${relative(dir, at)} is a file, not a folder`;
  }
  return null;
}

/** Works out how a project is built. Settings from an earlier setup win. */
export function detect(dir) {
  const read = (file) => (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : '');
  const has = (file) => existsSync(join(dir, file));
  const settings = (prefix) => readdirSync(dir).filter((f) => f.startsWith(`${prefix}.config.`)).map(read).join('\n');
  const notes = [];

  const pkg = readJson(dir, 'package.json');
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const scripts = pkg.scripts ?? {};
  const buildScript = scripts.build && 'npm run build';

  let site;
  if (deps.expo) {
    const web = readJson(dir, 'app.json').expo?.web;
    site = { build: 'npx expo export -p web --output-dir dist', output: 'dist', singlePage: (web?.output ?? 'single') === 'single' };
    if (!deps['react-native-web']) notes.push('Previews show the web version, which needs: npx expo install react-dom react-native-web');
  } else if (deps.next) {
    site = { build: buildScript || 'npx next build', output: 'out', singlePage: false };
    if (!/output\s*:\s*['"]export['"]/.test(settings('next'))) notes.push(`Only for previews: Next.js has to make plain files. ${settings('next') ? "Add output: 'export' to next.config." : "Create next.config.mjs with output: 'export'."}`);
  } else if (deps.vite) {
    site = { build: buildScript || 'npx vite build', output: settings('vite').match(/outDir\s*:\s*['"]([^'"]+)/)?.[1] ?? 'dist', singlePage: true };
  } else if (buildScript) {
    site = { build: buildScript, output: 'dist', singlePage: false };
    notes.push('Check that the build puts the site in "dist". If not, change "output" in workflow/config.json.');
  } else {
    site = { build: '', output: '.', singlePage: false };
    if (!has('index.html')) notes.push('There is no index.html yet. Previews start working once there is one.');
  }

  let install = '';
  if (has('package.json')) {
    if (has('pnpm-lock.yaml')) install = 'npx -y pnpm install --frozen-lockfile';
    else if (has('bun.lock') || has('bun.lockb')) install = 'npx -y bun install --frozen-lockfile';
    else if (/^yarn@([2-9]|\d\d)/.test(pkg.packageManager ?? '')) install = 'corepack enable && yarn install --immutable';
    else if (has('yarn.lock')) install = 'yarn install';
    else install = has('package-lock.json') ? 'npm ci' : 'npm install';
  }

  const checks = [];
  if (scripts.typecheck) checks.push('npm run typecheck');
  else if (deps.typescript && has('tsconfig.json')) {
    const [major, minor] = (deps.next?.match(/\d+(\.\d+)?/)?.[0] ?? '0').split('.').map(Number);
    const generatesTypes = major > 15 || (major === 15 && minor >= 5);
    if (/"references"\s*:/.test(read('tsconfig.json'))) checks.push('npx tsc -b');
    else checks.push(generatesTypes ? 'npx next typegen && npx tsc --noEmit' : 'npx tsc --noEmit');
  }
  // "next lint" no longer exists in current versions
  if (scripts.lint && !scripts.lint.includes('next lint')) checks.push('npm run lint');
  if (scripts.test && !scripts.test.includes('no test specified')) checks.push('npm test');

  const online = git(dir, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD').replace(/^origin\//, '');
  const usual = ['main', 'master'].find((name) => ['heads', 'remotes/origin'].some((where) => git(dir, 'rev-parse', '--verify', '-q', `refs/${where}/${name}`)));
  const saved = readJson(dir, CONFIG);
  const name = saved.name ?? basename(resolve(dir));
  const config = {
    name,
    previewName: workerName(name, basename(resolve(dir))),
    languages: ['English'],
    mainBranch: online || usual || git(dir, 'branch', '--show-current') || 'main',
    reminder: !usesOwnHooks(dir),
    install,
    checks,
    ...site,
    ...saved,
  };
  return { config, notes };
}

const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'public', 'coverage', 'workflow', 'ios', 'android']);

/** Every file below a folder, as paths from the project's top folder. */
function filesIn(dir, folder, depth = 8) {
  const at = join(dir, folder);
  if (depth < 0 || !lstatSync(at, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(at, { withFileTypes: true }).flatMap((f) => {
    const path = folder ? `${folder}/${f.name}` : f.name;
    if (f.isDirectory()) return f.name.startsWith('.') || SKIP.has(f.name) ? [] : filesIn(dir, path, depth - 1);
    return f.isFile() ? [path] : [];
  });
}

/** "my-trips" or "MyTrips" → "My trips" */
function words(text) {
  const plain = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_.\s]+/g, ' ').trim().toLowerCase();
  return plain.charAt(0).toUpperCase() + plain.slice(1);
}

/** The screens a project already has, as { name, files }. Only reads, and finds nothing rather than guessing. */
export function findScreens(dir) {
  const pkg = readJson(dir, 'package.json');
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const code = /\.(tsx|jsx|ts|js)$/;
  const found = []; // [route, files]
  const under = (folder, pattern) => filesIn(dir, folder).filter((f) => pattern.test(f)).map((f) => [f, f.slice(folder.length + 1)]);

  if (deps.next) {
    for (const folder of ['app', 'src/app']) {
      for (const [file, rest] of under(folder, /(^|\/)page\.(tsx|jsx|ts|js|mdx)$/)) {
        const route = rest.split('/').slice(0, -1);
        found.push([route, route.length ? `${dirname(file)}/` : file]);
      }
    }
    for (const folder of ['pages', 'src/pages']) {
      for (const [file, rest] of under(folder, code)) if (!/^(_|api\/|404|500)/.test(rest)) found.push([rest.replace(code, '').split('/'), file]);
    }
  } else if (deps['expo-router']) {
    for (const folder of ['app', 'src/app']) {
      for (const [file, rest] of under(folder, code)) if (!/(^|\/)[_+]|\.test\./.test(rest)) found.push([rest.replace(code, '').split('/'), file]);
    }
  }
  if (!found.length) {
    for (const folder of ['src/screens', 'screens', 'app/screens', 'src/pages', 'src/views']) {
      for (const [file, rest] of under(folder, /\.(tsx|jsx|vue|svelte)$/)) {
        const parts = rest.replace(/\.\w+$/, '').split('/');
        if (parts.length === 1 && !/\.(test|spec|stories)$/.test(parts[0])) found.push([[parts[0].replace(/(?<=.)(Screen|Page|View)$/, '')], file]);
      }
    }
  }
  if (!found.length && !Object.keys(deps).length) {
    for (const file of filesIn(dir, '', 2).filter((f) => f.endsWith('.html'))) {
      const route = file.replace(/\.html$/, '').split('/');
      found.push([route, route.at(-1) === 'index' && route.length > 1 ? `${dirname(file)}/` : file]);
    }
  }

  const screens = new Map();
  for (const [route, files] of found.sort((a, b) => a[0].length - b[0].length)) {
    const parts = route.filter((r) => r !== 'index' && !/^[(@]/.test(r));
    const nice = parts.map((r) => (r.startsWith('[') ? 'detail' : words(r))).filter(Boolean);
    let name = !nice.length ? 'Home' : nice.at(-1) === 'detail' ? `${nice.at(-2) ?? 'Item'} detail` : nice.at(-1);
    if (screens.has(name.toLowerCase())) name = nice.join(' ') || name;
    if (!screens.has(name.toLowerCase())) screens.set(name.toLowerCase(), { name, files });
  }
  return [...screens.values()].sort((a, b) => (b.name === 'Home') - (a.name === 'Home') || a.name.localeCompare(b.name));
}

/** Everyone who has saved work in the project, most recent first. Names only, never email addresses. */
function peopleIn(dir) {
  return [...new Set(git(dir, 'log', '-n', '2000', '--format=%aN').split('\n'))].filter((n) => n && !n.includes('[bot]'));
}

/** Gets a folder ready for --auto, and stops if it isn't clearly one project. */
function prepareFolder(dir) {
  const visible = readdirSync(dir).filter((f) => !f.startsWith('.'));
  const top = git(dir, 'rev-parse', '--show-toplevel');
  const ready = visible.some((f) => f === 'package.json' || f.endsWith('.html')) || (top && visible.length > 0);
  if (!ready) throw new Error("This folder doesn't look like a project yet, so nothing was changed.");
  if (!top) execFileSync('git', ['-C', dir, 'init', '-q', '-b', 'main'], { stdio: 'ignore' });
  return !top;
}

function kitFiles(folder = KIT) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((f) =>
    f.isDirectory() ? kitFiles(join(folder, f.name)) : f.name === '.DS_Store' ? [] : [relative(KIT, join(folder, f.name))],
  );
}

function render(config) {
  const languages = config.languages.length > 1 ? `in ${config.languages.slice(0, -1).join(', ')} and ${config.languages.at(-1)}` : `in ${config.languages[0]}`;
  const values = {
    NAME: config.name,
    NAME_JSON: JSON.stringify(config.name),
    MAIN: config.mainBranch,
    WORKER: config.previewName,
    REMINDER: config.reminder
      ? `Type \`/start\` in Claude Code. The first time, it also turns on a reminder that stops uploads to \`${config.mainBranch}\`. Without Claude Code, turn it on with \`git config core.hooksPath ${HOOKS}\``
      : 'Install the project as usual. That also sets up its own git hooks.',
    NOT_FOUND: config.singlePage ? 'single-page-application' : '404-page',
    LANGUAGES: languages,
  };
  const files = new Map([[CONFIG, `${JSON.stringify(config, null, 2)}\n`]]);
  for (const path of kitFiles()) {
    const text = readFileSync(join(KIT, path), 'utf8').replace(/__(NAME_JSON|NAME|MAIN|WORKER|REMINDER|NOT_FOUND|LANGUAGES)__/g, (_, key) => values[key]);
    files.set(path.replace(/(^|\/)gitignore$/, '$1.gitignore'), text);
  }
  return files;
}

/** package.json with a "prepare" step, changing as little of the text as possible. */
function withPrepare(text, pkg) {
  const next = { ...pkg, scripts: { ...pkg.scripts, prepare: PREPARE } };
  const line = `"prepare": ${JSON.stringify(PREPARE)}`;
  const small = text.replace(/("scripts"\s*:\s*\{)(\s*)(?=")/, (_, start, space) => `${start}${space}${line},${space || ' '}`);
  try {
    const { prepare } = JSON.parse(small).scripts;
    if (prepare === PREPARE && Object.keys(JSON.parse(small).scripts).length === Object.keys(next.scripts).length) return small;
  } catch {
    // written in an unusual way: fall through and write it out again
  }
  return JSON.stringify(next, null, text.match(/^([ \t]+)"/m)?.[1] ?? 2) + (text.endsWith('\n') ? '\n' : '');
}

/** Small additions to files the project may already have. */
function additions(dir, reminder) {
  const list = [];
  const claude = join(dir, 'CLAUDE.md');
  const current = existsSync(claude) ? readFileSync(claude, 'utf8') : null;
  if (!current?.split('\n').some((line) => line.trim() === IMPORT)) {
    const before = current?.trimEnd();
    list.push({ path: 'CLAUDE.md', exists: current !== null, what: `one line, ${IMPORT}, so everyone's Claude reads the team rules`, text: `${before ? `${before}\n\n` : ''}${IMPORT}\n` });
  }
  const pkg = readJson(dir, 'package.json');
  if (reminder && existsSync(join(dir, 'package.json')) && !pkg.scripts?.prepare) {
    const text = readFileSync(join(dir, 'package.json'), 'utf8');
    list.push({ path: 'package.json', exists: true, what: 'a "prepare" step that turns on the reminder when people install', text: withPrepare(text, pkg) });
  }
  return list;
}

/** Adds the kit. `ask.replace(path)` and `ask.approve(list)` decide about anything that already exists. */
export async function install(dir, config, ask) {
  const top = git(dir, 'rev-parse', '--show-toplevel');
  if (!top || realpathSync(top) !== realpathSync(dir)) throw new Error('Choose the top folder of a git project. For a new project, run "git init" there first.');

  const result = { created: [], replaced: [], kept: [], todo: [] };
  const reminder = config.reminder && !usesOwnHooks(dir);
  const add = additions(dir, reminder); // reads the project's files, so it also stops here if one is broken
  const write = (path, text, list) => {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    if (path.startsWith(HOOKS)) chmodSync(file, 0o755);
    list.push(path);
  };
  const safe = (path) => {
    const reason = blocked(dir, path);
    if (reason) result.todo.push(`${path} was not added: ${reason}.`);
    return !reason;
  };

  for (const [path, text] of render(config)) {
    if (!safe(path)) continue;
    if (!existsSync(join(dir, path))) write(path, text, result.created);
    else if (!TEAM_PAGES.includes(path) && readFileSync(join(dir, path), 'utf8') !== text) {
      if (await ask.replace(path)) write(path, text, result.replaced);
      else result.kept.push(path);
    }
  }

  const possible = add.filter((a) => safe(a.path));
  const existing = possible.filter((a) => a.exists);
  const agreed = !existing.length || (await ask.approve(existing));
  for (const a of possible) {
    if (a.exists && !agreed) result.todo.push(`Not added to ${a.path}: ${a.what}.`);
    else write(a.path, a.text, a.exists ? result.replaced : result.created);
  }

  if (reminder) git(dir, 'config', 'core.hooksPath', HOOKS);
  else result.todo.push(`This project has its own git hooks, so the reminder about ${config.mainBranch} is off. To add it, call ${HOOKS}/pre-push from your own pre-push hook.`);
  const ignored = git(dir, 'check-ignore', '--', ...render(config).keys(), 'CLAUDE.md').split('\n').filter(Boolean);
  if (ignored.length) result.todo.push(`Your .gitignore leaves these out, so teammates won't get them. Change it to include: ${ignored.join(', ')}`);
  return result;
}

const LISTS = ['languages', 'screens'];
const TEXTS = ['name', 'people', 'previewName', 'audience', 'goal', 'firstShow', 'sharedOwner', 'reviews', 'designFiles', 'chat'];

/** Reads the answers, and stops on anything it doesn't understand so that no answer is quietly lost. */
function readAnswers(file) {
  const answers = readJson(dirname(resolve(file)), basename(file));
  for (const [key, value] of Object.entries(answers)) {
    const good = LISTS.includes(key) ? Array.isArray(value) : TEXTS.includes(key) && typeof value === 'string';
    if (!good) throw new Error(`The answer "${key}" is not one the setup knows, or is in the wrong form. Nothing was changed.`);
  }
  if (answers.screens?.some((s) => typeof s?.name !== 'string' || !s.name.trim())) throw new Error('Every screen needs a name. Nothing was changed.');
  return answers;
}

/** Writes the answers into the team's pages, only where they are still blank. */
export function fillPages(dir, answers) {
  const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
  const update = (path, change) => {
    const file = join(dir, path);
    if (blocked(dir, path) || !existsSync(file)) return;
    const before = readFileSync(file, 'utf8');
    const after = change(before);
    if (after !== before) writeFileSync(file, after);
  };

  update('workflow/kickoff.md', (text) => {
    const blanks = {
      '- **Working on it:**': answers.people,
      '- **For whom:**': answers.audience,
      '- **What they should be able to do:**': answers.goal,
      '- **First thing we need to show, and when:**': answers.firstShow,
      "3. Choose who looks at whose previews:": answers.reviews,
      '- **Design files:**': answers.designFiles,
      '- **Team chat:**': answers.chat,
    };
    return text.split('\n').map((line) => (clean(blanks[line.trimEnd()]) ? `${line.trimEnd()} ${clean(blanks[line.trimEnd()])}` : line)).join('\n');
  });

  update('workflow/owners.md', (text) => {
    const cell = (value) => clean(value).replaceAll('|', '/');
    const login = (value) => cell(value).replace(/^@/, '');
    const row = (...cells) => `|${cells.map((c) => (c ? ` ${c} |` : ' |')).join('')}`;
    const lines = text.trimEnd().split('\n');
    const shared = lines.indexOf('| Shared parts | | |');
    if (shared >= 0 && login(answers.sharedOwner)) lines[shared] = row('Shared parts', login(answers.sharedOwner), '');
    const listed = new Set(lines.filter((l) => l.startsWith('|')).map((l) => l.split('|')[1].trim().toLowerCase()));
    const added = [];
    for (const s of answers.screens ?? []) {
      const name = cell(s.name);
      const at = lines.findIndex((l) => l.startsWith('|') && l.split('|')[1].trim().toLowerCase() === name.toLowerCase());
      if (at >= 0 && login(s.owner)) {
        const [, title, owner, files = ''] = lines[at].split('|').map((c) => c.trim());
        if (!owner) lines[at] = row(title, login(s.owner), files || cell(s.files));
      }
      if (listed.has(name.toLowerCase())) continue;
      listed.add(name.toLowerCase());
      added.push(row(name, login(s.owner), cell(s.files)));
    }
    if (!added.length) return `${lines.join('\n')}\n`;
    const kept = lines.filter((l) => !l.startsWith('| _Example'));
    kept.splice(kept.findLastIndex((l) => l.startsWith('|')) + 1, 0, ...added);
    return `${kept.join('\n')}\n`;
  });
}

// ---- the command

async function main(args) {
  const at = args.indexOf('--answers');
  const [, answersFile] = at < 0 ? [] : args.splice(at, 2);
  if (at >= 0 && !answersFile) throw new Error('Add the name of the answers file after --answers.');
  const auto = args.includes('--auto');
  const yes = args.includes('--yes') || auto || at >= 0;
  const [folder] = args.filter((a) => !a.startsWith('--'));
  if (!folder) throw new Error('Use: node setup.mjs <project folder> [--yes]');
  const dir = resolve(folder);
  if (!existsSync(dir)) throw new Error(`There is no folder at ${dir}`);

  if (args.includes('--detect')) {
    console.log(JSON.stringify({ ...detect(dir), alreadySetUp: existsSync(join(dir, CONFIG)) }, null, 2));
    return;
  }
  const answers = answersFile ? readAnswers(answersFile) : null;

  const rl = yes ? null : createInterface({ input: process.stdin, output: process.stdout });
  const lines = rl?.[Symbol.asyncIterator]();
  const answer = async (question) => {
    process.stdout.write(question);
    const { value, done } = await lines.next();
    if (done) throw new Error('\nStopped before the end. Run it again to finish.');
    return value.trim();
  };
  const ask = async (question, standard) => {
    const given = await answer(`${question}${standard ? ` [${standard}]` : ''}: `);
    return given === '-' ? '' : given || standard;
  };
  const askList = async (question, standard) => (await ask(question, standard.join(', '))).split(',').map((s) => s.trim()).filter(Boolean);
  const confirm = async (question) => /^y(es)?$/i.test(await answer(`${question} (y/N) `));
  try {
    const { config, notes } = detect(dir);
    const started = auto && prepareFolder(dir);
    if (auto && !existsSync(join(dir, CONFIG))) {
      config.name = readJson(dir, 'app.json').expo?.name || words(basename(dir)) || config.name;
      config.previewName = workerName(config.name, basename(dir));
    }
    if (rl && !existsSync(join(dir, CONFIG))) {
      console.log('Press Enter to accept the answer in brackets, or type - for none.\n');
      config.name = (await ask('Project name', config.name)) || config.name;
      const suggested = workerName(config.name, basename(dir));
      const chosen = await ask('Short name for preview links, different for every project', suggested);
      config.previewName = chosen === suggested ? suggested : workerName(chosen.replace(/-preview$/, ''), basename(dir));
      const languages = await askList('Languages people will see, separated by commas', config.languages);
      if (languages.length) config.languages = languages;
      config.mainBranch = (await ask('Name of the shared branch', config.mainBranch)) || config.mainBranch;
      config.build = await ask('Command that builds the site', config.build);
      config.output = (await ask('Folder the finished site is in', config.output)) || '.';
      config.checks = await askList('Checks to run, separated by commas', config.checks);
    }
    if (answers && !existsSync(join(dir, CONFIG))) {
      if (answers.name?.trim()) config.name = answers.name.trim();
      config.previewName = workerName((answers.previewName || config.name).replace(/-preview$/, ''), basename(dir));
      const languages = (answers.languages ?? []).map((l) => String(l).trim()).filter(Boolean);
      if (languages.length) config.languages = languages;
    }
    const r = await install(dir, config, {
      replace: async (path) => (rl ? confirm(`${path} is different from the kit's version. Replace it?`) : false),
      approve: async (list) => {
        console.log('\nThese files get a small addition:');
        for (const a of list) console.log(`  ${a.path}: ${a.what}`);
        return rl ? confirm('Go ahead?') : true;
      },
    });
    if (answers) fillPages(dir, answers);
    // only the first time: later, the list belongs to the team
    const screens = auto && r.created.includes('workflow/owners.md') ? findScreens(dir) : [];
    if (screens.length) fillPages(dir, { screens });
    const show = (title, items) => items.length && console.log(`\n${title}\n${items.map((i) => `  ${i}`).join('\n')}`);
    show('Added:', r.created);
    show('Changed:', r.replaced);
    show('Kept yours, which is different from the kit:', r.kept);
    show('Screens found:', screens.map((s) => s.name));
    if (auto) show("People in the project's history:", peopleIn(dir));
    if (started) console.log('\nThis folder is now a git project.');
    show('For you to do:', [...notes, ...r.todo]);
    console.log(`\nShared branch: ${config.mainBranch}. Preview name: ${config.previewName}. Both are in ${CONFIG}.`);
    if (!r.created.length && !r.replaced.length) console.log('\nEverything is already in place.');
    console.log(`\nNext: ${answers ? 'check' : 'fill in'} workflow/kickoff.md together, then follow workflow/previews.md. Nothing has been saved to git or uploaded.`);
  } finally {
    rl?.close();
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
