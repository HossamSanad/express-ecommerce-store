// End-to-end smoke test. Needs a running MongoDB:
//   MONGODB_URI=mongodb://localhost:27017/store_test npm test
var assert = require('assert');
var { spawn } = require('child_process');
var path = require('path');
var { MongoClient } = require('mongodb');
// app.js only starts a server when run directly, so this just gives access to its functions
var store = require('../app.js');

var PORT = process.env.TEST_PORT || 3999;
var base = 'http://localhost:' + PORT;
var cookie = '';
var name = 'user' + Date.now(); // the account the test registers; removed again in cleanUp()

async function call(method, url, form) {
  var res = await fetch(base + url, {
    method: method,
    redirect: 'manual',
    headers: Object.assign({ cookie: cookie }, form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
    body: form ? new URLSearchParams(form).toString() : undefined
  });
  var set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  return { status: res.status, location: res.headers.get('location'), text: await res.text() };
}

// The text of the first element with this id or class, e.g. the cart total.
function textOf(html, attribute) {
  var m = html.match(new RegExp(attribute + '"[^>]*>([^<]*)<'));
  return m ? m[1].trim() : null;
}

async function run() {
  var r;

  // pure functions
  assert.equal(store.formatPrice(119900), '$1,199.00');
  assert.equal(store.formatPrice(1299), '$12.99');
  assert.equal(store.formatPrice(5), '$0.05');
  var summary = store.cartSummary({ iphone: 2, sun: 1, gone: 3 });
  assert.equal(summary.count, 3, 'unknown keys are skipped');
  assert.equal(summary.total, 2 * 99900 + 1499);
  assert.deepEqual(store.validateRegistration('abc', 'secret1', 'secret1'), {});
  assert.ok(store.validateRegistration('a b', 'secret1', 'secret1').username);
  assert.ok(store.validateRegistration('abc', '123', '123').password);
  assert.ok(store.validateRegistration('abc', 'secret1', 'secret2').confirm);

  r = await call('GET', '/home');
  assert.equal(r.location, '/login', 'home needs a login');
  r = await call('GET', '/login');
  assert.ok(r.text.includes('Please log in first'));

  // registration: validation errors come back on the form, with the username kept
  r = await call('POST', '/register', { username: 'x!', password: '123', confirm: '123' });
  assert.equal(r.status, 400);
  assert.ok(r.text.includes('Use 3 to 20 letters') && r.text.includes('Use at least 6 characters'));
  r = await call('POST', '/register', { username: name, password: 'secret1', confirm: 'secret2' });
  assert.equal(r.status, 400);
  assert.ok(r.text.includes('The two passwords are not the same') && r.text.includes('value="' + name + '"'));
  r = await call('POST', '/register', { username: name, password: 'secret1', confirm: 'secret1' });
  assert.equal(r.location, '/login');
  r = await call('GET', '/login');
  assert.ok(r.text.includes('Account created'));
  r = await call('POST', '/register', { username: name, password: 'other12', confirm: 'other12' });
  assert.equal(r.status, 400, 'duplicate username is refused');
  assert.ok(r.text.includes('Username exists'));

  r = await call('POST', '/login', { username: name, password: 'wrong' });
  assert.equal(r.status, 401, 'wrong password is refused');
  assert.ok(r.text.includes('Wrong username or password'));
  r = await call('POST', '/login', { username: name, password: 'secret1' });
  assert.equal(r.location, '/home');

  // every page has the navbar with the user's name, the cart count and logout
  for (var page of ['/home', '/phones', '/books', '/sports', '/iphone', '/galaxy', '/leaves', '/sun', '/boxing', '/tennis', '/cart', '/search?q=a']) {
    r = await call('GET', page);
    assert.equal(r.status, 200, page);
    assert.ok(r.text.includes('Signed in as <strong>' + name + '</strong>'), page + ' shows the user');
    assert.ok(r.text.includes('action="/logout"'), page + ' has logout');
    assert.equal(textOf(r.text, 'cart-badge'), '0', page + ' shows the cart count');
  }

  // category and product pages come from the catalogue
  r = await call('GET', '/phones');
  assert.ok(r.text.includes('Galaxy S21 Ultra') && r.text.includes('$1,199.00') && r.text.includes('iPhone 13 Pro'));
  assert.ok(!r.text.includes('Tennis Racket'));
  r = await call('GET', '/tennis');
  assert.ok(r.text.includes('$89.99') && r.text.includes('src="/tennis.jpg"') && r.text.includes('carbon fiber tennis racket'));
  for (var key of Object.keys(store.products)) {
    r = await call('GET', store.products[key].image);
    assert.equal(r.status, 200, 'image of ' + key);
  }

  // cart: quantities and totals
  r = await call('GET', '/cart');
  assert.ok(r.text.includes('Your cart is empty'));
  r = await call('POST', '/cart', { product: 'iphone' });
  assert.equal(r.location, '/iphone');
  r = await call('GET', '/iphone');
  assert.ok(r.text.includes('was added to your cart') && r.text.includes('1 in your cart'));
  await call('POST', '/cart', { product: 'iphone' });
  r = await call('GET', '/iphone');
  assert.ok(r.text.includes('2 in your cart'), 'adding again raises the quantity');
  await call('POST', '/cart', { product: 'tennis' });
  r = await call('GET', '/cart');
  assert.ok(r.text.includes('iPhone 13 Pro') && r.text.includes('Tennis Racket'));
  assert.equal(textOf(r.text, 'cart-badge'), '3');
  assert.ok(r.text.includes('$1,998.00'), 'line total of two phones');
  assert.equal(textOf(r.text, 'id="cart-total'), '$2,087.99');

  await call('POST', '/cart/update', { product: 'tennis', quantity: '3' });
  r = await call('GET', '/cart');
  assert.equal(textOf(r.text, 'id="cart-total'), '$2,267.97');
  assert.ok(r.text.includes('Total (5 items)'));
  await call('POST', '/cart/update', { product: 'tennis', quantity: '500' });
  r = await call('GET', '/cart');
  assert.ok(r.text.includes('Total (101 items)'), 'the quantity is capped at 99');
  r = await call('POST', '/cart', { product: 'tennis' });
  r = await call('GET', '/tennis');
  assert.ok(r.text.includes('You already have 99 of Tennis Racket'));
  await call('POST', '/cart/update', { product: 'tennis', quantity: 'abc' });
  await call('POST', '/cart/update', { product: 'constructor', quantity: '2' });
  await call('POST', '/cart', { product: '__proto__' });
  r = await call('GET', '/cart');
  assert.ok(r.text.includes('Total (101 items)'), 'bad input changes nothing');
  await call('POST', '/cart/update', { product: 'tennis', quantity: '1' });
  await call('POST', '/cart/update', { product: 'iphone', quantity: '0' });
  r = await call('GET', '/cart');
  assert.ok(!r.text.includes('href="/iphone"') && r.text.includes('href="/tennis"'), 'quantity 0 removes');
  assert.equal(textOf(r.text, 'id="cart-total'), '$89.99');
  assert.ok(r.text.includes('Total (1 item)'));
  await call('POST', '/cart', { product: 'sun' });
  await call('POST', '/cart/remove', { product: 'sun' });
  r = await call('GET', '/cart');
  assert.ok(!r.text.includes('href="/sun"') && r.text.includes('href="/tennis"'));

  // search: result cards with prices; the old POST form still works
  r = await call('GET', '/search?q=the');
  assert.ok(r.text.includes('The Sun and Her Flowers') && r.text.includes('$14.99') && !r.text.includes('Boxing Bag'));
  r = await call('GET', '/search?q=' + encodeURIComponent('<b>x'));
  assert.ok(r.text.includes('No products found') && !r.text.includes('<b>x'), 'the keyword is escaped');
  r = await call('POST', '/search', { Search: 'zzz' });
  assert.equal(r.location, '/search?q=zzz');
  r = await call('GET', '/search');
  assert.ok(r.text.includes('6 products found'));

  // the cart is stored per user, so it survives logging out and in again
  r = await call('GET', '/logout');
  assert.equal(r.status, 404, 'logout is POST only');
  r = await call('POST', '/logout');
  assert.equal(r.location, '/login');
  r = await call('GET', '/cart');
  assert.equal(r.location, '/login', 'logged out');
  cookie = '';
  await call('POST', '/login', { username: name, password: 'secret1' });
  r = await call('GET', '/cart');
  assert.ok(r.text.includes('Tennis Racket'));
  await call('POST', '/cart/clear');
  r = await call('GET', '/cart');
  assert.ok(r.text.includes('Your cart is empty'));

  r = await call('GET', '/nothing-here');
  assert.equal(r.status, 404);
  assert.ok(r.text.includes('Page not found'));
  console.log('smoke test passed');
}

var server = spawn(process.execPath, [path.join(__dirname, '..', 'app.js')], {
  env: Object.assign({}, process.env, { PORT: PORT }), stdio: ['ignore', 'pipe', 'inherit']
});
// Removes the test account (and with it its cart), so repeated runs leave nothing behind.
// Uses the same database as the server the test started.
async function cleanUp() {
  var client = new MongoClient(process.env.MONGODB_URI || 'mongodb://localhost:27017/firstdb');
  try {
    await client.connect();
    await client.db().collection('users').deleteOne({ name: name });
  } finally {
    await client.close();
  }
}

server.stdout.on('data', function (d) {
  if (!String(d).includes('Server started')) return;
  run()
    .catch(function (e) { console.error(e); process.exitCode = 1; })
    .then(cleanUp)
    .catch(function (e) { console.error('clean-up failed: ' + e.message); process.exitCode = 1; })
    .then(function () { server.kill(); });
});
server.on('exit', function (code) { if (code) process.exitCode = 1; });
