const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const snow = fs.readFileSync(path.join(root, 'snow.js'), 'utf8');

test('la vista del juego carga la ilustración navideña local', () => {
  assert.match(html, /assets\/akinator-navideno\.webp/);
  assert.equal(fs.existsSync(path.join(root, 'assets', 'akinator-navideno.webp')), true);
});

test('la capa de nieve no bloquea los controles', () => {
  assert.match(html, /id="snowfall" class="snowfall"/);
  assert.match(css, /\.snowfall[\s\S]*?pointer-events:\s*none/);
  assert.match(html, /src="snow\.js" defer/);
});

test('la nevada es moderada y respeta movimiento reducido', () => {
  assert.match(snow, /prefers-reduced-motion:\s*reduce/);
  assert.match(snow, /Math\.min\(22, Math\.max\(12/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.snowfall\s*\{\s*display:\s*none/);
});
