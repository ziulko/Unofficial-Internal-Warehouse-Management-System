import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as prettier from 'prettier';
import java from 'prettier-plugin-java';

const root = fileURLToPath(new URL('../../', import.meta.url));
const write = process.argv.includes('--write');
if (process.argv.length !== 3 || (!write && !process.argv.includes('--check'))) {
  throw new Error('Use --write or --check');
}
const config = JSON.parse(await readFile(new URL('./prettier.json', import.meta.url), 'utf8'));
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  {
    cwd: root,
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter((file) => /\.(java|ts|tsx|mjs)$/.test(file));
let changes = 0;
for (const file of files) {
  const filename = path.join(root, file);
  const source = await readFile(filename, 'utf8');
  const options = { ...config, filepath: filename, plugins: [java] };
  if (file.endsWith('.java')) {
    options.tabWidth = 4;
  }
  const formatted = await prettier.format(source, options);
  if (formatted !== source) {
    changes++;
    if (write) {
      await writeFile(filename, formatted, 'utf8');
    } else {
      console.error(file);
    }
  }
}
console.log(`${write ? 'Formatted' : 'Checked'} ${files.length} files; ${changes} differences.`);
if (!write && changes > 0) {
  process.exitCode = 1;
}
