# Express E-commerce Store

A server-rendered online shop built with Node.js, Express, EJS and MongoDB.
Group project for the Computer Networks course at the German University in Cairo, Winter 2021.

![Home page with categories and products](docs/screenshots/home.jpg)

## Features

- Registration and login backed by MongoDB, with sessions
- Registration checks the username and password and shows the problem next to the field
- Passwords stored as salted scrypt hashes
- Three categories (phones, books, sports) and six products, rendered from one catalogue in `app.js`
- Per-user shopping cart saved in the database, with quantities, line totals and a total
- Product search by name, with result cards
- The same navbar on every page: categories, search, cart count, user name, logout
- Works on phone and desktop widths
- Pages other than login and registration require a login

The prices are sample data. There is no checkout: nothing can be ordered.

## Architecture

![Architecture: browser, Express app with session and login guard, routes, catalogue, EJS views and partials, MongoDB for users and carts](docs/architecture.drawio.svg)

## Screenshots

| Login | Registration with errors |
| --- | --- |
| ![Login page](docs/screenshots/login.jpg) | ![Registration form with validation messages](docs/screenshots/registration-errors.jpg) |

| Product page | Cart |
| --- | --- |
| ![Product page after adding to the cart](docs/screenshots/product.jpg) | ![Cart with quantities and total](docs/screenshots/cart.jpg) |

Cart on a phone, menu open:

<img src="docs/screenshots/mobile-cart.png" alt="Cart at phone width" width="300">

## Run

A MongoDB instance is needed. One way to get one locally:

```bash
docker run -d -p 27017:27017 mongo:7
```

Then:

```bash
npm install
npm start          # http://localhost:3000
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | `mongodb://localhost:27017/firstdb` | database connection |
| `SESSION_SECRET` | `dev-only-secret` | session cookie signing; set it in production |
| `PORT` | `3000` | HTTP port |

## Test

```bash
MONGODB_URI=mongodb://localhost:27017/store_test npm test
```

The test starts the server and walks through registration, login, the product pages, the cart and search over HTTP.
It checks the validation messages, the navbar on every page, the prices, cart quantities and totals.
It prints `smoke test passed` at the end and removes the account it registered.

## Layout

| Path | Purpose |
| --- | --- |
| `app.js` | catalogue, routes and database access |
| `views/` | EJS templates: one per kind of page |
| `views/partials/` | shared parts: head, navbar, message, footer, product card |
| `public/` | images, stylesheet and the script for the navbar menu |
| `test/smoke.js` | end-to-end test |
| `docs/screenshots/` | the screenshots above |

## Routes

| Route | Purpose |
| --- | --- |
| `GET /login`, `POST /login` | log in |
| `GET /registration`, `POST /register` | create an account |
| `POST /logout` | log out |
| `GET /home` | categories and all products |
| `GET /phones`, `/books`, `/sports` | category pages |
| `GET /galaxy`, `/iphone`, `/leaves`, `/sun`, `/boxing`, `/tennis` | product pages |
| `GET /cart` | the cart |
| `POST /cart` | add one of a product |
| `POST /cart/update` | set the quantity of a product, 0 removes it |
| `POST /cart/remove`, `POST /cart/clear` | remove a product, empty the cart |
| `GET /search?q=word` | search by product name |

## Notes

- The product images and descriptions (phones, book covers, the boxing stand) and the background photos are third-party material, used for demonstration only. The tennis racket picture is an illustration drawn for this project.
- Bootstrap 4 is loaded from a CDN, so the pages need internet access to look right.
- The 2021 product pages embedded YouTube videos. Three of the six videos no longer exist, so the players were replaced by links for the three that do.
- Sessions are kept in the server's memory. They are lost when the server restarts. The carts are not, they are in the database.
- Usernames are case-sensitive: `Sam` and `sam` are two accounts.
- There is no rate limiting and there are no CSRF tokens. The session cookie is `SameSite=Lax`, which keeps other sites from posting forms with it.

## History

The 2021 coursework had the pages, the product search and a first version of login and registration. It was deployed online on Heroku for the course submission (the deployment has since been taken down).
In 2026 the server was rewritten to finish it: the registration form reaches the server, sessions are used, the cart works and is stored per user, passwords are hashed, and the test was added.
Later in 2026 the pages were reworked: shared partials, one product template and one category template fed from the catalogue, prices, cart quantities and totals, form validation and a layout that works on small screens.
[CHANGELOG.md](CHANGELOG.md) has the full list.
