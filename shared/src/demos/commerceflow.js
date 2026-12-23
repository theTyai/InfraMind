import { field, id, ts, ep, q, res, st, tr } from "./helpers.js";

/** CommerceFlow — multi-vendor e-commerce with checkout, payments and fulfilment. */
export default {
  schemaVersion: "3.0",
  project: {
    name: "CommerceFlow",
    summary: "A multi-vendor storefront where independent sellers list products, shoppers check out with one cart across vendors, and orders flow through payment, fulfilment and refunds.",
    problem: "Small sellers cannot afford their own storefront, payments and logistics stack, and shoppers do not want a separate checkout for every seller.",
    audience: ["Shoppers buying from several independent sellers", "Sellers managing catalogues and orders", "Operations staff resolving disputes"],
    valueProposition: "One cart, one payment, many sellers — with payouts, inventory and fulfilment handled by the platform.",
    scale: "50k daily active shoppers, 2k sellers, peaks of 300 orders/minute during sales",
    stack: { frontend: "React + Vite", backend: "Node.js + Express", database: "MongoDB Atlas", cache: "Redis", queue: "BullMQ", payments: "Stripe Connect" },
    integrations: ["Stripe Connect", "SendGrid", "Shippo"]
  },
  requirements: [
    { id: "REQ-1", kind: "functional", title: "Browse and search catalogue", description: "Shoppers search products by keyword, category and price, with facets.", priority: "must" },
    { id: "REQ-2", kind: "functional", title: "Multi-vendor cart and checkout", description: "A single cart can contain items from several sellers and is paid in one transaction.", priority: "must" },
    { id: "REQ-3", kind: "functional", title: "Seller catalogue management", description: "Sellers create, update and archive products and manage stock levels.", priority: "must" },
    { id: "REQ-4", kind: "functional", title: "Order tracking", description: "Shoppers see order status from payment to delivery; sellers see orders to fulfil.", priority: "must" },
    { id: "REQ-5", kind: "functional", title: "Refunds and disputes", description: "Operations staff can refund items and resolve disputes.", priority: "should" },
    { id: "REQ-6", kind: "functional", title: "Seller payouts", description: "Seller balances are paid out weekly minus platform fees.", priority: "should" },
    { id: "REQ-7", kind: "non_functional", title: "Checkout p95 under 800 ms", description: "Excluding the payment provider round-trip.", priority: "must" },
    { id: "REQ-8", kind: "non_functional", title: "No double charges", description: "Retries of payment and order creation never charge twice.", priority: "must" }
  ],
  actors: [
    { id: "ACT-1", name: "Shopper", kind: "human", description: "Browses, buys and tracks orders.", permissions: ["Read public catalogue", "Manage own cart and orders"] },
    { id: "ACT-2", name: "Seller", kind: "human", description: "Lists products and fulfils orders.", permissions: ["Manage own products", "Read orders containing own items"] },
    { id: "ACT-3", name: "Operations", kind: "human", description: "Platform staff handling refunds and disputes.", permissions: ["Read all orders", "Issue refunds"] },
    { id: "ACT-4", name: "Stripe", kind: "system", description: "Payment provider sending webhooks.", permissions: ["Call payment webhook"] }
  ],
  components: [
    { id: "CMP-web", name: "Storefront Web", kind: "frontend", technology: "React + Vite", description: "Shopper-facing SPA: search, cart, checkout and order history.", requirements: ["REQ-1", "REQ-2", "REQ-4"], responsibilities: ["Render catalogue", "Cart UI", "Checkout flow"] },
    { id: "CMP-seller", name: "Seller Console", kind: "frontend", technology: "React", description: "Seller dashboard for products, stock and orders.", requirements: ["REQ-3", "REQ-4"], responsibilities: ["Catalogue editing", "Order fulfilment"] },
    { id: "CMP-gw", name: "API Gateway", kind: "gateway", technology: "Express + rate limiter", description: "Single entry point; TLS termination, rate limiting and request routing.", requirements: ["REQ-7"], responsibilities: ["Routing", "Rate limiting"] },
    { id: "CMP-auth", name: "Auth Service", kind: "auth", technology: "JWT in HttpOnly cookies", description: "Sign-up, sign-in, sessions and role checks.", requirements: [], responsibilities: ["Issue sessions", "Verify roles"] },
    { id: "CMP-catalog", name: "Catalog Service", kind: "backend", technology: "Node.js + Express", description: "Products, categories, stock and search.", requirements: ["REQ-1", "REQ-3"], responsibilities: ["Product CRUD", "Stock reservations", "Search"] },
    { id: "CMP-orders", name: "Order Service", kind: "backend", technology: "Node.js + Express", description: "Carts, checkout orchestration, order lifecycle and refunds.", requirements: ["REQ-2", "REQ-4", "REQ-5", "REQ-8"], responsibilities: ["Cart", "Checkout saga", "Order state machine"] },
    { id: "CMP-pay", name: "Payment Service", kind: "backend", technology: "Node.js", description: "Wraps Stripe Connect: payment intents, webhooks, payouts.", requirements: ["REQ-2", "REQ-6", "REQ-8"], responsibilities: ["Payment intents", "Webhook verification", "Payouts"] },
    { id: "CMP-worker", name: "Fulfilment Worker", kind: "worker", technology: "BullMQ worker", description: "Creates shipping labels, sends emails and runs weekly payouts.", requirements: ["REQ-4", "REQ-6"], responsibilities: ["Label purchase", "Notifications", "Payout batches"] },
    { id: "CMP-queue", name: "Job Queue", kind: "queue", technology: "BullMQ on Redis", description: "Durable background jobs with retries.", requirements: [], responsibilities: [] },
    { id: "CMP-db", name: "MongoDB", kind: "database", technology: "MongoDB Atlas", description: "Primary store for users, products, carts, orders and payments.", requirements: [], responsibilities: [] },
    { id: "CMP-cache", name: "Redis Cache", kind: "cache", technology: "Redis", description: "Hot product pages, sessions and rate-limit counters.", requirements: ["REQ-7"], responsibilities: [] },
    { id: "CMP-stripe", name: "Stripe Connect", kind: "external", technology: "Stripe API", description: "Card payments, connected seller accounts and payouts.", requirements: [], responsibilities: [] },
    { id: "CMP-shippo", name: "Shippo", kind: "external", technology: "Shippo API", description: "Shipping rates and labels.", requirements: [], responsibilities: [] }
  ],
  connections: [
    { id: "CON-1", from: "CMP-web", to: "CMP-gw", kind: "http", label: "HTTPS REST" },
    { id: "CON-2", from: "CMP-seller", to: "CMP-gw", kind: "http", label: "HTTPS REST" },
    { id: "CON-3", from: "CMP-gw", to: "CMP-auth", kind: "auth", label: "Verify session" },
    { id: "CON-4", from: "CMP-gw", to: "CMP-catalog", kind: "http", label: "/products, /categories" },
    { id: "CON-5", from: "CMP-gw", to: "CMP-orders", kind: "http", label: "/cart, /orders" },
    { id: "CON-6", from: "CMP-orders", to: "CMP-catalog", kind: "http", label: "Reserve stock" },
    { id: "CON-7", from: "CMP-orders", to: "CMP-pay", kind: "http", label: "Create payment intent" },
    { id: "CON-8", from: "CMP-pay", to: "CMP-stripe", kind: "http", label: "Stripe API" },
    { id: "CON-9", from: "CMP-stripe", to: "CMP-pay", kind: "event", label: "Webhooks" },
    { id: "CON-10", from: "CMP-orders", to: "CMP-queue", kind: "event", label: "order.paid" },
    { id: "CON-11", from: "CMP-queue", to: "CMP-worker", kind: "event", label: "Jobs" },
    { id: "CON-12", from: "CMP-worker", to: "CMP-shippo", kind: "http", label: "Buy label" },
    { id: "CON-13", from: "CMP-catalog", to: "CMP-db", kind: "database", label: "products, categories" },
    { id: "CON-14", from: "CMP-orders", to: "CMP-db", kind: "database", label: "carts, orders" },
    { id: "CON-15", from: "CMP-pay", to: "CMP-db", kind: "database", label: "payments" },
    { id: "CON-16", from: "CMP-auth", to: "CMP-db", kind: "database", label: "users" },
    { id: "CON-17", from: "CMP-catalog", to: "CMP-cache", kind: "dataflow", label: "Cache product pages" },
    { id: "CON-18", from: "CMP-worker", to: "CMP-pay", kind: "http", label: "Trigger payouts" }
  ],
  collections: [
    { id: "COL-users", name: "users", component: "CMP-db", description: "Shoppers, sellers and operations staff.", fields: [id(), field("email", "String", { required: true, unique: true }), field("passwordHash", "String", { required: true, description: "bcrypt, never returned" }), field("role", "shopper|seller|ops", { required: true, index: true }), field("displayName", "String"), ...ts()], indexes: [] },
    { id: "COL-sellers", name: "sellers", component: "CMP-db", description: "Seller storefront profile and Stripe connected account.", fields: [id(), field("userId", "ObjectId", { required: true, unique: true, ref: "COL-users" }), field("storeName", "String", { required: true }), field("slug", "String", { required: true, unique: true }), field("stripeAccountId", "String"), field("feeBps", "Number", { required: true, description: "Platform fee in basis points" }), ...ts()], indexes: [] },
    { id: "COL-products", name: "products", component: "CMP-db", description: "Catalogue items owned by a seller.", fields: [id(), field("sellerId", "ObjectId", { required: true, index: true, ref: "COL-sellers" }), field("title", "String", { required: true }), field("sku", "String", { required: true }), field("priceCents", "Number", { required: true }), field("stock", "Number", { required: true }), field("category", "String", { index: true }), field("status", "active|archived", { required: true }), ...ts()], indexes: [{ fields: ["sellerId", "sku"], unique: true }, { fields: ["category", "priceCents"], unique: false }] },
    { id: "COL-carts", name: "carts", component: "CMP-db", description: "One open cart per shopper; items embedded.", fields: [id(), field("userId", "ObjectId", { required: true, unique: true, ref: "COL-users" }), field("items", "Array<{productId, qty, priceCents}>", { required: true }), field("expiresAt", "Date", { index: true, description: "TTL index clears abandoned carts" }), ...ts()], indexes: [] },
    { id: "COL-orders", name: "orders", component: "CMP-db", description: "Placed orders with per-seller line items and status history.", fields: [id(), field("userId", "ObjectId", { required: true, index: true, ref: "COL-users" }), field("lines", "Array<{productId, sellerId, qty, priceCents}>", { required: true }), field("totalCents", "Number", { required: true }), field("status", "pending|paid|fulfilling|shipped|delivered|cancelled|refunded", { required: true, index: true }), field("idempotencyKey", "String", { required: true, unique: true }), field("history", "Array<{status, at}>"), ...ts()], indexes: [] },
    { id: "COL-payments", name: "payments", component: "CMP-db", description: "Payment intents and refunds mirrored from Stripe.", fields: [id(), field("orderId", "ObjectId", { required: true, index: true, ref: "COL-orders" }), field("stripePaymentIntentId", "String", { required: true, unique: true }), field("amountCents", "Number", { required: true }), field("status", "requires_payment|succeeded|failed|refunded", { required: true }), ...ts()], indexes: [] },
    { id: "COL-payouts", name: "payouts", component: "CMP-db", description: "Weekly seller payout batches.", fields: [id(), field("sellerId", "ObjectId", { required: true, ref: "COL-sellers" }), field("amountCents", "Number", { required: true }), field("periodStart", "Date", { required: true }), field("status", "scheduled|paid|failed", { required: true }), ...ts()], indexes: [] }
  ],
  endpoints: [
    ep("EP-1", "POST", "/api/auth/signup", { summary: "Create account", component: "CMP-auth", auth: "public", rateLimited: true, collections: ["COL-users"], body: { email: "ada@example.com", password: "••••••••", displayName: "Ada" }, responses: [res(201, "Account created", { user: { id: "665f1c", email: "ada@example.com", role: "shopper" } }), res(409, "Email already registered", { error: "Email already registered" })] }),
    ep("EP-2", "POST", "/api/auth/login", { summary: "Sign in", component: "CMP-auth", auth: "public", rateLimited: true, collections: ["COL-users"], body: { email: "ada@example.com", password: "••••••••" }, responses: [res(200, "Signed in; session cookie set", { user: { id: "665f1c", email: "ada@example.com", role: "shopper" } }), res(401, "Invalid credentials", { error: "Invalid credentials" })] }),
    ep("EP-3", "GET", "/api/products", { summary: "Search catalogue", component: "CMP-catalog", auth: "public", collections: ["COL-products"], requirements: ["REQ-1"], query: [q("q", "string", "Keyword"), q("category"), q("minPrice", "integer"), q("maxPrice", "integer"), q("page", "integer")], response: { items: [{ id: "p_1", title: "Ceramic mug", priceCents: 1800, seller: "Clayworks" }], page: 1, total: 1 } }),
    ep("EP-4", "GET", "/api/products/:id", { summary: "Product detail", component: "CMP-catalog", auth: "public", collections: ["COL-products", "COL-sellers"], requirements: ["REQ-1"], responses: [res(200, "Product", { id: ":id", title: "Ceramic mug", priceCents: 1800, stock: 12 }), res(404, "Not found", { error: "Product not found" })] }),
    ep("EP-5", "POST", "/api/seller/products", { summary: "Create product", component: "CMP-catalog", collections: ["COL-products"], requirements: ["REQ-3"], body: { title: "Ceramic mug", sku: "MUG-01", priceCents: 1800, stock: 12, category: "kitchen" }, responses: [res(201, "Created", { id: "p_2", status: "active" }), res(422, "Validation failed")] }),
    ep("EP-6", "PATCH", "/api/seller/products/:id", { summary: "Update product or stock", component: "CMP-catalog", collections: ["COL-products"], requirements: ["REQ-3"], body: { priceCents: 1600, stock: 30 }, responses: [res(200, "Updated", { id: ":id", priceCents: 1600, stock: 30 }), res(403, "Not your product")] }),
    ep("EP-7", "GET", "/api/cart", { summary: "Get my cart", component: "CMP-orders", collections: ["COL-carts"], requirements: ["REQ-2"], response: { items: [{ productId: "p_1", qty: 2, priceCents: 1800 }], totalCents: 3600 } }),
    ep("EP-8", "PUT", "/api/cart/items/:productId", { summary: "Set quantity of a cart item", component: "CMP-orders", collections: ["COL-carts", "COL-products"], requirements: ["REQ-2"], body: { qty: 2 }, response: { items: [{ productId: ":productId", qty: 2 }] } }),
    ep("EP-9", "POST", "/api/checkout", { summary: "Place order and create payment intent", component: "CMP-orders", idempotent: true, collections: ["COL-orders", "COL-carts", "COL-payments"], requirements: ["REQ-2", "REQ-8"], body: { cartId: "c_1", shippingAddressId: "a_1" }, responses: [res(201, "Order created; client confirms payment", { orderId: "o_1", clientSecret: "pi_123_secret_abc", totalCents: 3600 }), res(409, "Stock changed", { error: "Some items are no longer available" })] }),
    ep("EP-10", "POST", "/api/webhooks/stripe", { summary: "Stripe webhook receiver", component: "CMP-pay", auth: "public", idempotent: true, collections: ["COL-payments", "COL-orders"], requirements: ["REQ-8"], body: { type: "payment_intent.succeeded", data: {} }, responses: [res(200, "Acknowledged", { received: true }), res(400, "Bad signature")] }),
    ep("EP-11", "GET", "/api/orders", { summary: "My orders", component: "CMP-orders", collections: ["COL-orders"], requirements: ["REQ-4"], query: [q("status"), q("page", "integer")], response: { items: [{ id: "o_1", status: "shipped", totalCents: 3600 }] } }),
    ep("EP-12", "GET", "/api/orders/:id", { summary: "Order detail with tracking", component: "CMP-orders", collections: ["COL-orders"], requirements: ["REQ-4"], responses: [res(200, "Order", { id: ":id", status: "shipped", history: [{ status: "paid" }, { status: "shipped" }] }), res(404, "Not found")] }),
    ep("EP-13", "GET", "/api/seller/orders", { summary: "Orders to fulfil", component: "CMP-orders", collections: ["COL-orders"], requirements: ["REQ-4"], response: { items: [{ id: "o_1", lineCount: 1, status: "paid" }] } }),
    ep("EP-14", "POST", "/api/seller/orders/:id/ship", { summary: "Mark shipped and buy label", component: "CMP-orders", collections: ["COL-orders"], requirements: ["REQ-4"], body: { carrier: "usps" }, responses: [res(200, "Shipped", { id: ":id", status: "shipped", trackingNumber: "9400..." })] }),
    ep("EP-15", "POST", "/api/admin/orders/:id/refund", { summary: "Refund an order", component: "CMP-orders", auth: "admin", idempotent: true, collections: ["COL-orders", "COL-payments"], requirements: ["REQ-5"], body: { amountCents: 1800, reason: "damaged" }, responses: [res(200, "Refund issued", { id: ":id", status: "refunded" })] }),
    ep("EP-16", "GET", "/api/admin/payouts", { summary: "List payout batches", component: "CMP-pay", auth: "admin", collections: ["COL-payouts"], requirements: ["REQ-6"], response: { items: [{ sellerId: "s_1", amountCents: 120000, status: "paid" }] } })
  ],
  workflows: [
    {
      id: "WF-1", name: "Checkout and payment", actor: "ACT-1", initial: "cart",
      description: "From a filled cart to a paid order, including stock conflicts and declined cards.",
      states: [st("cart", "Cart"), st("pending", "Order pending payment"), st("paid", "Paid"), st("stock_conflict", "Stock conflict"), st("declined", "Payment declined"), st("cancelled", "Cancelled", { failure: true }), st("fulfilling", "Fulfilling", { terminal: true })],
      transitions: [
        tr("cart", "pending", "checkout", { guard: "all items in stock", action: "Reserve stock, create order and payment intent", endpoint: "EP-9" }),
        tr("cart", "stock_conflict", "checkout", { guard: "an item is out of stock", action: "Return 409 with unavailable items", endpoint: "EP-9" }),
        tr("stock_conflict", "cart", "edit_cart", { action: "Shopper adjusts quantities", endpoint: "EP-8" }),
        tr("pending", "paid", "payment_succeeded", { action: "Webhook marks order paid", endpoint: "EP-10" }),
        tr("pending", "declined", "payment_failed", { action: "Webhook records failure", endpoint: "EP-10" }),
        tr("declined", "pending", "retry_payment", { guard: "attempts < 3" }),
        tr("declined", "cancelled", "give_up", { action: "Release reserved stock" }),
        tr("pending", "cancelled", "timeout", { guard: "30 minutes without payment", action: "Release reserved stock" }),
        tr("paid", "fulfilling", "enqueue_fulfilment", { action: "Publish order.paid job" })
      ],
      scenarios: [
        { name: "Happy path", events: ["checkout", "payment_succeeded", "enqueue_fulfilment"], expect: "fulfilling" },
        { name: "Card declined then abandoned", events: ["checkout", "payment_failed", "give_up"], expect: "cancelled" }
      ],
      requirements: ["REQ-2", "REQ-8"]
    },
    {
      id: "WF-2", name: "Order fulfilment and refund", actor: "ACT-2", initial: "paid",
      description: "Seller ships the order; operations may refund before or after delivery.",
      states: [st("paid", "Paid"), st("shipped", "Shipped"), st("delivered", "Delivered", { terminal: true }), st("refunded", "Refunded", { terminal: true }), st("lost", "Lost in transit")],
      transitions: [
        tr("paid", "shipped", "ship", { action: "Buy label via Shippo", endpoint: "EP-14" }),
        tr("shipped", "delivered", "carrier_delivered", { action: "Carrier webhook" }),
        tr("shipped", "lost", "carrier_exception", { guard: "no scan for 10 days" }),
        tr("lost", "refunded", "refund", { action: "Ops refunds the shopper", endpoint: "EP-15" }),
        tr("paid", "refunded", "refund", { guard: "seller cannot fulfil", endpoint: "EP-15" })
      ],
      scenarios: [{ name: "Delivered", events: ["ship", "carrier_delivered"], expect: "delivered" }, { name: "Lost parcel refunded", events: ["ship", "carrier_exception", "refund"], expect: "refunded" }],
      requirements: ["REQ-4", "REQ-5"]
    }
  ],
  modules: [
    {
      id: "MOD-orders-checkout-service", name: "CheckoutService", layer: "service", component: "CMP-orders", source: "specified",
      responsibility: "Turns a cart into an order: reserves stock, starts the payment and saves both.",
      rules: [
        "The price in the order is the price at checkout, even if the product changes later.",
        "Stock is reserved before the payment starts, and released if the payment never arrives.",
        "The order stays pending until Stripe confirms the payment. The browser is never trusted for that."
      ],
      patterns: [{ name: "Saga", why: "Stock, payment and order live in different services, so each step has a step that takes it back." }],
      methods: [
        {
          name: "checkout", endpoint: "EP-9",
          steps: ["Return the saved answer if this Idempotency-Key was used before", "Load the cart and work out the total from current prices", "Reserve stock for every item", "Create the payment intent with the order ID attached", "Save the order as pending and the payment next to it", "Answer with the client secret"],
          concurrency: "Stock is reserved with an update that only matches while enough is left, so two shoppers cannot buy the last item. A repeated Idempotency-Key gets the first answer.",
          transaction: "The order and the payment are saved in one MongoDB transaction. Stock is not part of it, because the Catalog Service owns it.",
          rollback: "If the payment intent or the save fails, release the reserved stock. If the release fails too, the 30 minute timeout does it.",
          edgeCases: ["The payment succeeds but the webhook is late. The order stays pending until it arrives or the regular check against Stripe finds it."]
        }
      ]
    }
  ],
  tests: [
    { id: "TST-1", name: "Search returns only active products with facets", kind: "integration", covers: ["EP-3", "REQ-1"], steps: ["Seed active and archived products", "GET /api/products?q=mug", "Expect only active items"] },
    { id: "TST-2", name: "Checkout is idempotent under retry", kind: "integration", covers: ["EP-9", "REQ-8"], steps: ["POST /api/checkout with key K", "Repeat with key K", "Expect one order and one payment intent"] },
    { id: "TST-3", name: "Seller cannot edit another seller's product", kind: "security", covers: ["EP-6", "REQ-3"], steps: ["Sign in as seller B", "PATCH seller A product", "Expect 403"] },
    { id: "TST-4", name: "Webhook rejects bad signatures", kind: "security", covers: ["EP-10"], steps: ["POST webhook with invalid signature", "Expect 400 and no state change"] },
    { id: "TST-5", name: "Order status timeline", kind: "e2e", covers: ["WF-2", "REQ-4"], steps: ["Place order", "Ship", "Deliver", "Expect history of 3 statuses"] },
    { id: "TST-6", name: "Checkout p95 latency", kind: "load", covers: ["REQ-7", "CMP-orders"], steps: ["300 checkouts/minute for 10 minutes", "Expect p95 < 800ms excluding Stripe"] }
  ],
  decisions: [
    { id: "ADR-1", title: "Embed cart items, reference order products", decision: "Cart items are embedded in the cart document; order lines snapshot price and seller.", reasoning: "Carts are read and written as a unit; orders must keep the price paid even if the product changes.", alternatives: ["Separate cart_items collection", "Reference live product price in orders"], tradeoffs: ["Large carts grow one document", "Order lines duplicate product data"] },
    { id: "ADR-2", title: "Stripe Connect for split payments", decision: "Use destination charges with Stripe Connect Express accounts.", reasoning: "One charge for the shopper, automatic fee split and seller KYC handled by Stripe.", alternatives: ["Collect then pay out manually", "Adyen for Platforms"], tradeoffs: ["Vendor lock-in", "Fees per payout"] },
    { id: "ADR-3", title: "Async fulfilment via job queue", decision: "Post-payment work (labels, emails, payouts) runs in BullMQ workers.", reasoning: "Keeps checkout fast and lets external calls retry safely.", alternatives: ["Do it inline in the webhook", "Serverless functions"], tradeoffs: ["Requires Redis", "Eventual consistency for order status"] }
  ],
  assumptions: [
    { id: "ASM-1", text: "Sellers ship their own goods; the platform does not hold inventory." },
    { id: "ASM-2", text: "Single currency (USD) at launch." },
    { id: "ASM-3", text: "Tax is calculated by Stripe Tax rather than in-house." }
  ],
  risks: [
    { id: "RSK-1", title: "Overselling during flash sales", impact: "Orders for stock that does not exist.", mitigation: "Atomic stock decrement with findOneAndUpdate and a reservation TTL." },
    { id: "RSK-2", title: "Webhook delivery gaps", impact: "Orders stuck in pending.", mitigation: "Reconcile pending orders against Stripe every 10 minutes." }
  ],
  roadmap: [
    { id: "MS-1", name: "Foundation", goals: ["Auth, catalogue and search"], deliverables: ["Signup/login", "Product CRUD", "Search API"] },
    { id: "MS-2", name: "Checkout", goals: ["Cart, checkout, Stripe payments"], deliverables: ["Idempotent checkout", "Webhook handler", "Order history"] },
    { id: "MS-3", name: "Fulfilment", goals: ["Seller fulfilment and shipping labels"], deliverables: ["Seller order queue", "Shippo integration"] },
    { id: "MS-4", name: "Money ops", goals: ["Refunds, disputes and payouts"], deliverables: ["Refund flow", "Weekly payouts"] }
  ]
};
