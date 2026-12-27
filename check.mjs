#!/usr/bin/env node
// Checks that this computer is ready: node check.mjs [project folder]
// Only reads. Prints JSON: { id, ok, found, fix } for each check.
import { execFile } from 'node:child_process';

function run(command, ...args) {
  return new Promise((done) => {
    execFile(command, args, { encoding: 'utf8', timeout: 20000 }, (error, stdout) =>
      done({ ok: !error, missing: error?.code === 'ENOENT', out: (stdout ?? '').trim() }),
    );
  });
}
const result = (id, ok, found, fix = '') => ({ id, ok, found, ...(ok ? {} : { fix }) });

function node() {
  const version = process.versions.node;
  return result('node', Number(version.split('.')[0]) >= 22, `Node ${version}`, 'Install the current version from nodejs.org.');
}

async function git(dir) {
  const setting = async (key) => {
    const own = dir ? await run('git', '-C', dir, 'config', key) : { out: '' };
    return own.out ? own : run('git', 'config', '--global', key);
  };
  const [version, name, email] = await Promise.all([run('git', '--version'), setting('user.name'), setting('user.email')]);
  if (!version.ok) return result('git', false, 'git is not installed', 'Run: xcode-select --install');
  if (!name.out || !email.out) return result('git', false, 'git does not know who you are', 'Run: git config --global user.name "Your Name", and git config --global user.email "you@example.com"');
  return result('git', true, `Saves work as ${name.out}`);
}

async function github() {
  const status = await run('gh', 'auth', 'status');
  if (status.missing) return result('github', false, 'The GitHub tool is not installed', 'Install it from cli.github.com, then run: gh auth login');
  if (!status.ok) return result('github', false, 'Not signed in to GitHub', 'Run: gh auth login');
  const [user, orgs] = await Promise.all([run('gh', 'api', 'user', '--jq', '.login'), run('gh', 'api', 'user/orgs', '--jq', '.[].login')]);
  if (!user.ok) return result('github', false, 'GitHub could not be reached', 'Check the internet connection, then try again.');
  const companies = orgs.out.split('\n').filter(Boolean);
  return result('github', true, `Signed in as ${user.out}. ${companies.length ? `Company accounts: ${companies.join(', ')}` : 'No company account found'}`);
}

async function cloudflare() {
  const accounts = await run('cf', 'accounts', 'list');
  if (accounts.missing) return result('cloudflare', false, 'The Cloudflare tool is not installed', 'Run: npm install -g cf, then: cf auth login');
  let names = [];
  try {
    names = JSON.parse(accounts.out).map((a) => a.name);
  } catch {
    // signed out: it prints a message instead of a list
  }
  if (!accounts.ok || !names.length) return result('cloudflare', false, 'Not signed in to Cloudflare', 'Run: cf auth login');
  return result('cloudflare', true, `Signed in. Accounts: ${names.join(', ')}`);
}

async function folder(dir) {
  const inside = await run('git', '-C', dir, 'rev-parse', '--show-toplevel');
  if (!inside.ok) return [result('repo', false, 'This folder is not a git project yet', 'The setup can do this for you.')];
  const remote = await run('git', '-C', dir, 'remote', 'get-url', 'origin');
  const address = remote.out.replace(/\/\/[^/@]*@/, '//'); // an address can hold a password
  return [
    result('repo', true, `Git project: ${inside.out}`),
    result('online', remote.ok, remote.ok ? `Linked to ${address}` : 'Not linked to an online repo yet', 'The setup can create a private one, if you say yes.'),
  ];
}

const [dir] = process.argv.slice(2);
const checks = await Promise.all([node(), git(dir), github(), cloudflare(), dir ? folder(dir) : []]);
console.log(JSON.stringify(checks.flat(), null, 2));
