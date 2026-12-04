# Changelog

The 2021 coursework had the pages (one EJS file per page), the product search and a first version of login and registration. It was deployed online on Heroku for the course submission (the deployment has since been taken down).
Everything below was added or fixed on top of that.

## 2026-12, before publication

- `public/tennis.jpg` is now an illustration drawn for this project. The old product photo showed a person. The racket description was shortened.
- The test removes the account it registers.
- The home, cart and phone screenshots were taken again.
- README: note on third-party images and descriptions, on missing rate limiting and CSRF tokens, and a screenshot under the introduction.
- The Heroku `Procfile` of the 2021 deployment was removed.

## 2026-12-04

### Added

- Prices for all products (sample data), shown on cards, product pages and in the cart.
- Quantities in the cart: adding a product again raises its quantity, the cart page has - and + buttons, and a quantity of 0 removes the product. The limit is 99 per product.
- Line totals and a cart total. An "Empty cart" button.
- The navbar is the same on every logged-in page: links to the three categories, search, cart with item count, the user's name and a logout button. It opens and closes on small screens.
- Shared EJS partials: `head`, `navbar`, `flash`, `foot` and `product-card`.
- One `product.ejs` for all six product pages and one `category.ejs` for the three category pages. Name, image, description and price come from the catalogue in `app.js`.
- The home page lists the categories and all products.
- Search results are product cards with image and price. The search is now `GET /search?q=...`, so a result page can be reloaded. The old `POST /search` redirects to it.
- Registration checks the username (3 to 20 letters, digits, dots, dashes, underscores), the password length (6 or more) and a repeated password. Problems are shown next to the field and the username is kept.
- One stylesheet (`public/stylesheets/style.css`) for all pages, with a layout that works on phone and desktop widths.
- A styled error page for 404 and 500.
- Screenshots in `docs/screenshots/`.
- More checks in `test/smoke.js`: validation messages, navbar on every page, prices, quantities, totals, the quantity limit, bad cart input, product images, escaping of the search keyword, logout.

### Changed

- The cart is stored as `{ productKey: quantity }` instead of a list of keys. Carts in the old format are converted when the server starts.
- A wrong login shows the form again with the username kept (status 401) instead of redirecting.
- Logout is `POST /logout` instead of a `GET` link.
- A new session id is issued at login. The session cookie is `SameSite=Lax`.
- Password hashes are compared in constant time.
- The embedded YouTube players were removed. Three of the six videos no longer exist and showed an error box. The three that still exist are plain links.
- `sun.jpg` was scaled down from 1461x2287 to 575x900 (733 KB to 162 KB).

### Fixed

- Pages were laid out with fixed pixel positions, so content was cut off or overlapped on small screens, and the login page was wider than the window.
- The navbar menu button did nothing on small screens, which also hid the search field there.
- The background image did not cover tall pages.
- The cart page failed with a server error if the logged-in account no longer existed in the database. The session is now closed and the login page is shown.
- Two registrations of the same name at the same moment caused a server error for one of them. It now gets the "Username exists" message.

### Removed

- The six product templates and three category templates (replaced by `product.ejs` and `category.ejs`).
- `views/index.ejs` and the default `style.css` from the Express generator, both unused.

## 2026, first pass

- The server (`app.js`) was rewritten.
- The registration form reaches the server.
- Sessions: pages other than login and registration require a login.
- The cart works and is stored per user in MongoDB.
- Passwords are stored as salted scrypt hashes.
- One-time messages on the page replace the pop-up alerts.
- `test/smoke.js` was added.
