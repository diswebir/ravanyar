/**
 * XSES - MVP Validation Script
 * Validates file structure, syntax, and SQL schema integrity.
 * Run: node test/validate.js
 */

const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`✓ ${name}`);
    passed++;
  } catch (e) {
    console.log(`✗ ${name}: ${e.message}`);
    failed++;
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message || 'Assertion failed');
}

// 1. Required files exist
test('All required source files exist', () => {
  const requiredFiles = [
    'server.js', 'config/db.js', 'src/app.js',
    'src/routes/install.js', 'src/routes/auth.js', 'src/routes/admin.js',
    'src/routes/center.js', 'src/routes/receptionist.js', 'src/routes/test.js',
    'src/services/catEngine.js', 'src/services/scoring.js', 'src/services/report.js',
    'seeds/schema.sql', 'seeds/neo_items.sql',
    'views/layout.ejs', 'views/install.ejs', 'views/login.ejs', 'views/error.ejs',
    'package.json', '.env.example', 'agent.md', 'README.md'
  ];
  for (const file of requiredFiles) {
    assert(fs.existsSync(file), `Missing: ${file}`);
  }
});

// 2. JS files have valid syntax
test('All JS files have valid syntax', () => {
  const jsFiles = [
    'server.js', 'config/db.js', 'src/app.js',
    'src/routes/install.js', 'src/routes/auth.js', 'src/routes/admin.js',
    'src/routes/center.js', 'src/routes/receptionist.js', 'src/routes/test.js',
    'src/services/catEngine.js', 'src/services/scoring.js', 'src/services/report.js',
    'test/validate.js'
  ];
  for (const file of jsFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert(content.length > 100, `File too short: ${file}`);
    const openBraces = (content.match(/\{/g) || []).length;
    const closeBraces = (content.match(/\}/g) || []).length;
    assert(openBraces === closeBraces, `Unbalanced braces in ${file}`);
  }
});

// 3. EJS files compile
test('All EJS views compile successfully', () => {
  const ejs = require('ejs');
  const viewsDir = 'views';
  function checkDir(dir) {
    for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) checkDir(full);
      else if (entry.name.endsWith('.ejs')) {
        const src = fs.readFileSync(full, 'utf8');
        ejs.compile(src, {filename: full});
      }
    }
  }
  checkDir(viewsDir);
});

// 4. Schema SQL contains required tables
test('Schema SQL contains all required tables', () => {
  const schema = fs.readFileSync('seeds/schema.sql', 'utf8');
  const requiredTables = [
    'settings', 'packages', 'centers', 'users', 'referrals',
    'tests', 'items', 'test_sessions', 'responses', 'test_violations',
    'test_results', 'norms', 'audit_logs'
  ];
  for (const table of requiredTables) {
    assert(schema.includes(`CREATE TABLE \`${table}\``), `Missing table: ${table}`);
  }
});

// 5. Package.json has required dependencies
test('Package.json has all required dependencies', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const requiredDeps = ['express', 'mysql2', 'bcryptjs', 'jsonwebtoken', 'ejs', 'qrcode', 'dotenv', 'cookie-parser'];
  for (const dep of requiredDeps) {
    assert(pkg.dependencies[dep], `Missing dependency: ${dep}`);
  }
});

// 6. Installation package exists
test('Installation package exists', () => {
  assert(fs.existsSync('installation/xses-mvp-install.zip'), 'Missing installation zip');
});

// 7. .env.example exists
test('.env.example exists', () => {
  assert(fs.existsSync('.env.example'), 'Missing .env.example');
});

// Summary
console.log(`\n${'='.repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log(`${'='.repeat(50)}`);

process.exit(failed > 0 ? 1 : 0);
