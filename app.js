var express = require('express');
var path = require('path');
var crypto = require('crypto');
var session = require('express-session');
var { MongoClient } = require('mongodb');

var app = express();

// ---------- catalogue ----------
// The shop has a fixed catalogue, kept here instead of in the database.
// The key is the URL of the page (/phones, /galaxy, ...), as in the 2021 version.
var categories = {
  phones: { name: 'Phones', image: '/phones.png' },
  books: { name: 'Books', image: '/books.png' },
  sports: { name: 'Sports', image: '/sports.png' }
};

// Prices are sample data. They are whole cents, so that totals are exact
// (0.1 + 0.2 style rounding errors cannot happen with integers).
// `video` is optional: only the 2021 video links that still exist are kept.
var products = {
  galaxy: {
    name: 'Galaxy S21 Ultra', category: 'phones', image: '/galaxy.jpg', price: 119900,
    description: 'The Galaxy S21 has a design similar to its predecessor, with an Infinity-O display containing a circular cutout in the top center for the front selfie camera. The S21\'s back panel is reinforced poly-carbonate similar to the S20 FE and Note 20, while the S21+ and S21 Ultra use glass. The rear camera array has been integrated into the phone body and has a metallic surround; the S21 Ultra has a carbon fiber camera surround for exclusive colors.'
  },
  iphone: {
    name: 'iPhone 13 Pro', category: 'phones', image: '/iphone.jpg', price: 99900,
    description: 'The iPhone 13 Pro and iPhone 13 Pro Max are smartphones designed and marketed by Apple Inc. They are the flagship smartphones in the fifteenth generation of the iPhone, succeeding the iPhone 12 Pro and iPhone 12 Pro Max.'
  },
  leaves: {
    name: 'Leaves of Grass', category: 'books', image: '/leaves.jpg', price: 1299,
    description: 'A poetry collection by American poet Walt Whitman (1819–1892), each poem of which is loosely connected and represents the celebration of his philosophy of life and humanity.'
  },
  sun: {
    name: 'The Sun and Her Flowers', category: 'books', image: '/sun.jpg', price: 1499,
    description: 'From Rupi Kaur, the #1 New York Times bestselling author of milk and honey, comes her long-awaited second collection of poetry. A vibrant and transcendent journey about growth and healing. Ancestry and honoring one\'s roots. Expatriation and rising up to find a home within yourself.',
    video: 'https://www.youtube.com/watch?v=EHkFFA5iGlc'
  },
  boxing: {
    name: 'Boxing Bag', category: 'sports', image: '/boxing.jpg', price: 18900,
    description: 'Three-Station Heavy Duty Punching Bag Stand by Everlast, 54.00 x 54.00 x 84.00 Inches.',
    video: 'https://www.youtube.com/watch?v=ZWyFnBQ4miM'
  },
  tennis: {
    name: 'Tennis Racket', category: 'sports', image: '/tennis.jpg', price: 8999,
    description: 'Professional-grade one-piece carbon fiber tennis racket.',
    video: 'https://www.youtube.com/watch?v=QPjGh3Jyrvs'
  }
};
Object.keys(products).forEach(function (key) { products[key].key = key; });

var MAX_QUANTITY = 99; // per product in one cart

function productsIn(category) {
  return Object.values(products).filter(function (p) { return p.category === category; });
}

// 119900 -> "$1,199.00"
function formatPrice(cents) {
  var whole = String(Math.floor(cents / 100)).replace(/\B(?=(\d{3})+$)/g, ',');
  return '$' + whole + '.' + String(cents % 100).padStart(2, '0');
}

// Turns the stored cart ({ productKey: quantity }) into rows for the page.
// Keys that are no longer in the catalogue are skipped.
function cartSummary(cart) {
  var items = [];
  var total = 0;
  var count = 0;
  Object.keys(cart || {}).forEach(function (key) {
    var quantity = cart[key];
    if (!products[key] || !(quantity > 0)) return;
    var lineTotal = products[key].price * quantity;
    items.push({ product: products[key], quantity: quantity, lineTotal: lineTotal });
    total += lineTotal;
    count += quantity;
  });
  return { items: items, total: total, count: count };
}

// ---------- database ----------
var uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/firstdb';
var client = new MongoClient(uri);
var users; // collection: { name, salt, hash, cart: { productKey: quantity } }

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

function passwordMatches(password, user) {
  var given = Buffer.from(hashPassword(password, user.salt), 'hex');
  var stored = Buffer.from(user.hash, 'hex');
  // constant-time comparison, so the response time does not leak how many bytes matched
  return given.length === stored.length && crypto.timingSafeEqual(given, stored);
}

// The first 2026 version stored the cart as a list of keys without quantities.
// Those carts are converted once at start-up, each product with quantity 1.
async function migrateOldCarts() {
  var old = await users.find({ cart: { $type: 'array' } }).toArray();
  for (var user of old) {
    var cart = {};
    user.cart.forEach(function (key) { if (products[key]) cart[key] = 1; });
    await users.updateOne({ _id: user._id }, { $set: { cart: cart } });
  }
}

// ---------- middleware ----------
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');
app.locals.categories = categories;
app.locals.formatPrice = formatPrice;

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-only-secret',
  resave: false,
  saveUninitialized: false,
  // lax: the cookie is not sent with form posts from other sites,
  // so another site cannot change the cart or log the user out
  cookie: { httpOnly: true, sameSite: 'lax' }
}));

// One-time message shown on the next page (replaces the old pop-up alerts).
// type is a Bootstrap alert type: success, info, warning or danger.
function flash(req, type, text) {
  req.session.message = { type: type, text: text };
}

app.use(function (req, res, next) {
  res.locals.message = req.session.message || null;
  res.locals.user = req.session.user || '';
  res.locals.cartCount = 0;
  res.locals.active = '';
  res.locals.keyword = '';
  delete req.session.message;
  next();
});

// Loads the logged-in user once per request, so that every page (the error
// page too) can show the cart count in the navbar.
app.use(handle(async function (req, res, next) {
  if (!req.session.user) return next();
  var user = await users.findOne({ name: req.session.user });
  if (!user) {
    // the account was deleted while the session was still open
    return req.session.destroy(function () { res.redirect('/login'); });
  }
  req.user = user;
  res.locals.cartCount = cartSummary(user.cart).count;
  next();
}));

// Pages behind the login.
function requireLogin(req, res, next) {
  if (req.user) return next();
  flash(req, 'info', 'Please log in first');
  res.redirect('/login');
}

// Express 4 does not catch errors from async handlers; this passes them on.
function handle(fn) {
  return function (req, res, next) { fn(req, res, next).catch(next); };
}

// ---------- accounts ----------
// Returns { field: message } for every problem with the registration form.
function validateRegistration(name, password, confirm) {
  var errors = {};
  if (!name) errors.username = 'Enter a username';
  else if (!/^[A-Za-z0-9_.-]{3,20}$/.test(name)) errors.username = 'Use 3 to 20 letters, digits, dots, dashes or underscores';
  if (!password) errors.password = 'Enter a password';
  else if (password.length < 6) errors.password = 'Use at least 6 characters';
  if (!errors.password && confirm !== password) errors.confirm = 'The two passwords are not the same';
  return errors;
}

app.get('/', function (req, res) { res.redirect(req.session.user ? '/home' : '/login'); });

app.get('/login', function (req, res) {
  if (req.session.user) return res.redirect('/home');
  res.render('login', { username: '', error: '' });
});

app.get('/registration', function (req, res) {
  if (req.session.user) return res.redirect('/home');
  res.render('registration', { username: '', errors: {} });
});

app.post('/register', handle(async function (req, res) {
  var name = String(req.body.username || '').trim();
  var password = String(req.body.password || '');
  var confirm = String(req.body.confirm || '');
  var errors = validateRegistration(name, password, confirm);
  if (!errors.username && await users.findOne({ name: name })) {
    errors.username = 'Username exists, please choose another one';
  }
  if (Object.keys(errors).length) {
    // the form is shown again with the username kept; passwords are never sent back
    return res.status(400).render('registration', { username: name, errors: errors });
  }
  var salt = crypto.randomBytes(16).toString('hex');
  try {
    await users.insertOne({ name: name, salt: salt, hash: hashPassword(password, salt), cart: {} });
  } catch (err) {
    // 11000 = duplicate key: someone registered the same name between the check and the insert
    if (err.code !== 11000) throw err;
    return res.status(400).render('registration', {
      username: name, errors: { username: 'Username exists, please choose another one' }
    });
  }
  flash(req, 'success', 'Account created, you can log in now');
  res.redirect('/login');
}));

app.post(['/login', '/'], handle(async function (req, res, next) {
  var name = String(req.body.username || '').trim();
  var user = await users.findOne({ name: name });
  if (!user || !passwordMatches(String(req.body.password || ''), user)) {
    // one message for both cases, so the form does not reveal which usernames exist
    return res.status(401).render('login', { username: name, error: 'Wrong username or password' });
  }
  // a fresh session id after login, so an id known before the login is useless afterwards
  req.session.regenerate(function (err) {
    if (err) return next(err);
    req.session.user = user.name;
    res.redirect('/home');
  });
}));

// POST, so that a link or an image on another page cannot log the user out
app.post('/logout', function (req, res) {
  req.session.destroy(function () { res.redirect('/login'); });
});

// ---------- shop ----------
app.get('/home', requireLogin, function (req, res) {
  res.render('home', { products: Object.values(products), productsIn: productsIn });
});

Object.keys(categories).forEach(function (key) {
  app.get('/' + key, requireLogin, function (req, res) {
    res.render('category', { category: categories[key], products: productsIn(key), active: key });
  });
});

Object.keys(products).forEach(function (key) {
  app.get('/' + key, requireLogin, function (req, res) {
    var product = products[key];
    res.render('product', {
      product: product,
      category: categories[product.category],
      inCart: (req.user.cart || {})[key] || 0,
      active: product.category
    });
  });
});

// ---------- cart ----------
app.get('/cart', requireLogin, function (req, res) {
  res.render('cart', { cart: cartSummary(req.user.cart), max: MAX_QUANTITY, active: 'cart' });
});

// Add one. The quantity is raised inside the database ($inc), so two requests
// at the same time cannot overwrite each other. The filter stops at MAX_QUANTITY.
app.post('/cart', requireLogin, handle(async function (req, res) {
  var key = String(req.body.product || '');
  if (!Object.prototype.hasOwnProperty.call(products, key)) return res.redirect('/home');
  var field = 'cart.' + key;
  var result = await users.updateOne(
    { name: req.session.user, [field]: { $not: { $gte: MAX_QUANTITY } } },
    { $inc: { [field]: 1 } }
  );
  if (result.modifiedCount) flash(req, 'success', products[key].name + ' was added to your cart');
  else flash(req, 'warning', 'You already have ' + MAX_QUANTITY + ' of ' + products[key].name + ' in your cart');
  res.redirect('/' + key);
}));

// Set the quantity of one product (the - and + buttons on the cart page). 0 removes it.
app.post('/cart/update', requireLogin, handle(async function (req, res) {
  var key = String(req.body.product || '');
  var quantity = parseInt(req.body.quantity, 10);
  if (!Object.prototype.hasOwnProperty.call(products, key) || isNaN(quantity)) return res.redirect('/cart');
  var field = 'cart.' + key;
  if (quantity <= 0) {
    await users.updateOne({ name: req.session.user }, { $unset: { [field]: '' } });
    flash(req, 'info', products[key].name + ' was removed from your cart');
  } else {
    await users.updateOne({ name: req.session.user }, { $set: { [field]: Math.min(quantity, MAX_QUANTITY) } });
  }
  res.redirect('/cart');
}));

app.post('/cart/remove', requireLogin, handle(async function (req, res) {
  var key = String(req.body.product || '');
  if (Object.prototype.hasOwnProperty.call(products, key)) {
    await users.updateOne({ name: req.session.user }, { $unset: { ['cart.' + key]: '' } });
    flash(req, 'info', products[key].name + ' was removed from your cart');
  }
  res.redirect('/cart');
}));

app.post('/cart/clear', requireLogin, handle(async function (req, res) {
  await users.updateOne({ name: req.session.user }, { $set: { cart: {} } });
  flash(req, 'info', 'Your cart was emptied');
  res.redirect('/cart');
}));

// ---------- search ----------
// Case-insensitive match on the product name. An empty keyword matches everything.
function search(keyword) {
  var word = String(keyword || '').trim().toLowerCase();
  return Object.values(products).filter(function (p) { return p.name.toLowerCase().includes(word); });
}

// GET, so that a result page can be reloaded and linked to
app.get('/search', requireLogin, function (req, res) {
  var keyword = String(req.query.q || '').trim();
  res.render('searchresults', { results: search(keyword), keyword: keyword });
});
// The 2021 form posted the field "Search"; old forms and links still work.
app.post('/search', requireLogin, function (req, res) {
  res.redirect('/search?q=' + encodeURIComponent(String(req.body.Search || req.body.q || '').trim()));
});
app.get('/searchresults', requireLogin, function (req, res) { res.redirect('/search'); });

// ---------- errors ----------
app.use(function (req, res) {
  res.status(404).render('error', { title: 'Page not found', text: 'There is no page at ' + req.path + '.' });
});
app.use(function (err, req, res, next) {
  console.error(err);
  res.status(500).render('error', { title: 'Something went wrong', text: 'The request could not be completed. Please try again.' });
});

async function start() {
  await client.connect();
  users = client.db().collection('users');
  await users.createIndex({ name: 1 }, { unique: true });
  await migrateOldCarts();
  var port = process.env.PORT || 3000;
  app.listen(port, function () { console.log('Server started on port ' + port); });
}

if (require.main === module) {
  start().catch(function (err) {
    console.error('Could not connect to MongoDB at ' + uri.replace(/\/\/.*@/, '//***@'));
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = {
  app: app, search: search, products: products, categories: categories,
  formatPrice: formatPrice, cartSummary: cartSummary, validateRegistration: validateRegistration
};
