#!/usr/bin/env node
// Copies migrations into dist/sandbox_website_template/migrations
// and patches wrangler.json so migrations_dir points to the local copy.
const fs = require('fs');
const path = require('path');

const src = path.resolve(__dirname, '../src/api/migrations');
const dest = path.resolve(__dirname, '../dist/sandbox_website_template/migrations');
const wranglerPath = path.resolve(__dirname, '../dist/sandbox_website_template/wrangler.json');

// Copy migrations
fs.mkdirSync(dest, { recursive: true });
for (const f of fs.readdirSync(src)) {
  fs.copyFileSync(path.join(src, f), path.join(dest, f));
}
console.log(`✓ Copied migrations → dist/sandbox_website_template/migrations`);

// Patch wrangler.json migrations_dir
const wj = JSON.parse(fs.readFileSync(wranglerPath, 'utf8'));
wj.d1_databases = (wj.d1_databases || []).map(d => ({ ...d, migrations_dir: 'migrations' }));
fs.writeFileSync(wranglerPath, JSON.stringify(wj));
console.log(`✓ Patched wrangler.json migrations_dir → "migrations"`);
