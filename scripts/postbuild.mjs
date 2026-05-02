import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const src = path.resolve(__dirname, '../src/api/migrations');
const dest = path.resolve(__dirname, '../dist/sandbox_website_template/migrations');
const wranglerPath = path.resolve(__dirname, '../dist/sandbox_website_template/wrangler.json');

// Recursive copy
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const srcPath = path.join(from, entry.name);
    const destPath = path.join(to, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

copyDir(src, dest);
console.log(`✓ Copied migrations → dist/sandbox_website_template/migrations`);

// Patch wrangler.json migrations_dir
const wj = JSON.parse(fs.readFileSync(wranglerPath, 'utf8'));
wj.d1_databases = (wj.d1_databases || []).map(d => ({ ...d, migrations_dir: 'migrations' }));
fs.writeFileSync(wranglerPath, JSON.stringify(wj));
console.log(`✓ Patched wrangler.json migrations_dir → "migrations"`);
