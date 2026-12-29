# MERN E-Commerce Store

A full-stack e-commerce application built with the MERN stack (MongoDB, Express.js, React, Node.js). This project is organized as a monorepo, with separate `backend` and `frontend` directories.

<img width="1895" height="856" alt="Screenshot 2026-08-25 011454" src="https://github.com/user-attachments/assets/d0af6746-f7d4-45e0-bf70-f08dd0e3e782" />
<img width="1896" height="856" alt="Screenshot 2026-08-25 011546" src="https://github.com/user-attachments/assets/355176e6-c34c-490e-a7e2-3169b30d8ae7" />
<img width="1612" height="776" alt="Screenshot 2026-08-25 011619" src="https://github.com/user-attachments/assets/eefdc207-29b4-4452-b221-66d5091614e9" />
<img width="1892" height="776" alt="Screenshot 2026-08-25 011636" src="https://github.com/user-attachments/assets/e7c1ae75-0022-4a0a-9dda-83a1d852380a" />


![alt text](<screenshots\Screenshot 2026-08-25 011546.png>)
![alt text](<screenshots\Screenshot 2026-08-25 011619.png>)
![alt text](<screenshots\Screenshot 2026-08-25 011636.png>)

## Features

- User authentication and authorization
- Product management (CRUD)
- Shopping cart and checkout
- Order management
- Stripe payment integration
- Admin dashboard
- Modern React UI with TailwindCSS
- RESTful API design

## Tech Stack

### Frontend
- React 19
- Vite
- TailwindCSS
- Zustand (state management)
- React Router DOM
- Axios
- Stripe-hosted Checkout
- Framer Motion
- Recharts (analytics)
- Lucide React (icons)

### Backend
- Node.js
- Express.js
- MongoDB (via Mongoose)
- JWT Authentication
- Stripe (server-side)
- Cloudinary (media uploads)
- Redis (ioredis)
- Bcrypt.js (password hashing)
- Dotenv
- Cookie-parser

## Directory Structure

```
.
├── backend
│   ├── controllers
│   ├── lib
│   ├── middleware
│   ├── models
│   ├── routes
│   └── server.js
├── frontend
│   ├── public
│   ├── src
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── README.md
├── package.json
└── package-lock.json
```

## Getting Started

### Prerequisites

- Node.js >= 18
- npm or yarn
- MongoDB instance (local or cloud)
- Stripe account (for payments)
- Cloudinary account (for media uploads)
- Redis server for sessions and caching

### 1. Clone the repository

```bash
git clone https://github.com/Souvik-31/Mern-ecommerce-store.git
cd Mern-ecommerce-store
```

### 2. Setup Environment Variables

- Copy `.env.example` to `.env` in the project root and fill in the values.

```
MONGO_URI=your_mongo_connection_string
ACCESS_TOKEN_SECRET=your_access_secret
REFRESH_TOKEN_SECRET=your_refresh_secret
CLIENT_URL=http://localhost:5173
STRIPE_SECRET_KEY=your_stripe_secret
STRIPE_WEBHOOK_SECRET=your_endpoint_signing_secret
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
UPSTASH_REDIS_URL=your_redis_url
```

### 3. Install Dependencies

```bash
# Install backend dependencies
npm install

# Install frontend dependencies
cd frontend
npm install
cd ..
```

### 4. Run the Application

#### Development

```bash
# In the project root, start backend (with nodemon)
npm run dev

# In another terminal, start frontend
cd frontend
npm run dev
```

- Backend runs on [http://localhost:5000](http://localhost:5000)
- Frontend runs on [http://localhost:5173](http://localhost:5173) (default Vite port)

## Stripe Checkout

Use a MongoDB replica set or sharded cluster with transaction support. The order, cart and coupon changes commit together. Pending checkout snapshots expire after 30 days. Complete any old checkout sessions before deploying this version.

For local testing, use a Stripe test secret key. Sign in to the Stripe CLI and run the following command in a separate terminal.

~~~bash
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded --forward-to localhost:5000/api/payments/webhook
~~~

Set STRIPE_WEBHOOK_SECRET in the root .env to the signing secret printed by the listener and restart the backend. Keep the listener running. The webhook returns 503 without a signing secret. The signed-in return page can still confirm payment independently.

For deployment, register the same two events at the public HTTPS endpoint /api/payments/webhook. Use that endpoint's own signing secret and set CLIENT_URL to the frontend origin. Never put Stripe secrets in frontend environment variables.

Run npm test from the root for offline payment tests. To check the full integration, place an order from the cart in Stripe test mode. Check that the order appears once after reloading the confirmation page and resending the event. Verify that cancellation leaves the cart and coupon unchanged. A generic Stripe CLI fixture lacks the store's checkout metadata and will be ignored.

## Scripts

- `npm run dev` - Start backend with nodemon
- `npm start` - Start backend
- `npm run build` - Install and build the frontend

Frontend scripts (from the `frontend` directory):
- `npm run dev` - Start frontend (Vite)
- `npm run build` - Build frontend
- `npm run preview` - Preview production build

## License

ISC

---

> Developed by [Souvik-31](https://github.com/Souvik-31)
