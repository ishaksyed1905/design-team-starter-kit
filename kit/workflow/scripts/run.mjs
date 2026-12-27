// Installs, checks or builds this project, using the commands in workflow/config.json.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const site = join(root, 'workflow/preview/dist');
const config = JSON.parse(readFileSync(join(root, 'workflow/config.json'), 'utf8'));
const LARGEST = 25 * 1024 * 1024; // Cloudflare's limit for one file

function shell(command) {
  console.log(`\n> ${command}`);
  return spawnSync(command, { cwd: root, shell: true, stdio: 'inherit', env: { ...process.env, CI: 'true' } }).status === 0;
}

function stop(message) {
  console.error(message);
  process.exit(1);
}

/** For a site that is not built: its files saved in git, without notes, settings or anything hidden. */
function siteFiles(folder) {
  const hidden = /(^|\/)(\.|node_modules\/)|^workflow\/|\.md$|^(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?)$/i;
  return execFileSync('git', ['ls-files', '-z'], { cwd: folder, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter((f) => f && !hidden.test(f) && existsSync(join(folder, f)) && lstatSync(join(folder, f)).isFile());
}

function build() {
  const output = resolve(root, config.output);
  const fromRoot = output === resolve(root);
  if (!fromRoot && !output.startsWith(resolve(root) + sep)) stop(`The output folder must be inside the project: ${config.output}`);
  if (config.build && !shell(config.build)) stop('The build failed, so there is no preview. The reason is above.');
  if (!existsSync(join(output, 'index.html'))) stop(`There is no index.html in "${config.output}". Check "build" and "output" in workflow/config.json.`);

  rmSync(site, { recursive: true, force: true });
  mkdirSync(site, { recursive: true });
  if (!config.build) {
    for (const file of siteFiles(output)) {
      mkdirSync(dirname(join(site, file)), { recursive: true });
      cpSync(join(output, file), join(site, file));
    }
    if (!existsSync(join(site, 'index.html'))) stop('Only files saved in git are published, and index.html is not one of them yet. Run "git add" and commit first.');
  } else cpSync(output, site, { recursive: true });

  const tooBig = readdirSync(site, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name))
    .filter((f) => lstatSync(f).size > LARGEST);
  if (tooBig.length) stop(`Too large for a preview (25 MB at most): ${tooBig.map((f) => relative(site, f)).join(', ')}`);
  console.log('The site is ready in workflow/preview/dist.');
}

const task = process.argv[2];
if (task === 'install') {
  if (config.install && !shell(config.install)) stop('Installing failed. The reason is above.');
} else if (task === 'checks') {
  rmSync(site, { recursive: true, force: true }); // an old preview build would be checked as if it were the project
  const failed = config.checks.filter((command) => !shell(command));
  if (failed.length) stop(`\nThese need fixing: ${failed.join(', ')}`);
  console.log(config.checks.length ? '\nAll checks passed.' : 'This project has no checks yet.');
} else if (task === 'build') build();
else stop('Use: run.mjs install | checks | build');
