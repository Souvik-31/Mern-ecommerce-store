import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Product from "../models/product.model.js";
import Checkout from "../models/checkout.model.js";
import Order from "../models/order.model.js";
import Coupon from "../models/coupon.model.js";
import User from "../models/user.model.js";

process.env.STRIPE_SECRET_KEY = "sk_test_offline";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_offline";
process.env.CLIENT_URL = "http://localhost:5173";
const { stripe } = await import("../lib/stripe.js");
const { startCheckout, fulfillCheckout, remainingCart } = await import("../services/payment.service.js");
const { stripeWebhook, checkoutSuccess } = await import("../controllers/payment.controller.js");

const id = () => new mongoose.Types.ObjectId().toString();
const user = id(), productId = id(), checkoutId = id();
const products = [{ productId, quantity: 2, price: 1 }];
const catalog = [{ _id: productId, name: "Shoes", image: "https://example.org/item", price: 125.55 }];
const session = {
	id: "cs_test_123", mode: "payment", status: "complete", currency: "inr",
	payment_status: "paid", amount_total: 25110, metadata: { userId: user, checkoutId },
};

test("checkout uses catalog prices and stores a snapshot without issuing a reward", async t => {
	t.mock.method(Product, "find", async () => catalog);
	const save = t.mock.method(Checkout, "create", async () => ({ _id: checkoutId }));
	const create = t.mock.method(stripe.checkout.sessions, "create", async () => ({ url: "https://checkout.stripe.com/test" }));
	const reward = t.mock.method(Coupon, "updateOne", async () => {});
	const result = await startCheckout(user, { products, expectedAmount: 25110 });
	assert.equal(result.url, "https://checkout.stripe.com/test");
	const request = create.mock.calls[0].arguments[0];
	assert.equal(request.line_items[0].price_data.unit_amount, 12555);
	assert.equal(request.line_items[0].price_data.currency, "inr");
	assert.equal(save.mock.calls[0].arguments[0].amountPaise, 25110);
	assert.equal(reward.mock.callCount(), 0);
});

test("reject invalid quantities, duplicate, missing and repriced products", async t => {
	t.mock.method(Product, "find", async () => catalog);
	for (const quantity of [-1, 0, 0.5, "1", null]) {
		await assert.rejects(startCheckout(user, { products: [{ productId, quantity }] }), { status: 400 });
	}
	await assert.rejects(startCheckout(user, { products: products.concat(products) }), { status: 400 });
	await assert.rejects(startCheckout(user, { products, expectedAmount: 2 }), { status: 409 });
	await assert.rejects(startCheckout(user, { products: [...products, { productId: id(), quantity: 1 }] }), { status: 409 });
});

test("validate coupon ownership and expiry, round discounts once in paise", async t => {
	t.mock.method(Product, "find", async () => catalog);
	t.mock.method(Coupon, "findOne", async query => {
		assert.equal(query.userId, user);
		assert.ok(query.expirationDate.$gt instanceof Date);
		assert.equal(query.isActive, true);
		return query.code === "VALID" ? { discountPercentage: 10 } : null;
	});
	const cart = { products: [{ productId, quantity: 1 }], expectedAmount: 11299 };
	await assert.rejects(startCheckout(user, { ...cart, couponCode: "EXPIRED" }), { status: 409 });
	t.mock.method(Checkout, "create", async () => ({ _id: checkoutId }));
	t.mock.method(stripe.checkout.sessions, "create", async () => ({ url: "test" }));
	const discount = t.mock.method(stripe.coupons, "create", async () => ({ id: "cp" }));
	await startCheckout(user, { ...cart, couponCode: "VALID" });
	assert.equal(discount.mock.calls[0].arguments[0].amount_off, 1256);
});

test("reject wrong owner and unpaid session before creating an order", async () => {
	await assert.rejects(fulfillCheckout(session, id()), { status: 403 });
	await assert.rejects(fulfillCheckout({ ...session, payment_status: "unpaid" }, user), { status: 409 });
});

test("reject incorrect currency or amount within the transaction", async t => {
	t.mock.method(Order, "findOne", async () => null);
	t.mock.method(mongoose.connection, "transaction", callback => callback({}));
	t.mock.method(Checkout, "findOneAndDelete", async () => ({ amountPaise: 25110 }));
	for (const mismatch of [{ amount_total: 1 }, { currency: "usd" }]) {
		await assert.rejects(fulfillCheckout({ ...session, ...mismatch }), { status: 409 });
	}
});

test("preserve additional quantities and other products in both cart formats", () => {
	const other = { product: id(), quantity: 1 };
	assert.deepEqual(remainingCart([{ _id: productId, quantity: 3 }, other], [{ product: productId, quantity: 2 }]),
		[{ _id: productId, quantity: 1 }, other]);
	assert.deepEqual(remainingCart([{ product: productId, quantity: 1 }], [{ product: productId, quantity: 2 }]), []);
});

function webhook(object, invalid = false) {
	const payload = JSON.stringify({ id: "evt_test", type: "checkout.session.completed", data: { object } });
	const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET });
	return stripeWebhook({ body: Buffer.from(payload + (invalid ? " " : "")), get: () => signature },
		{ sendStatus: status => status });
}

test("verify the raw signature, skip unrelated events and retry database errors", async t => {
	assert.equal(await webhook(session, true), 400);
	assert.equal(await webhook({ metadata: {} }), 200);
	t.mock.method(Order, "findOne", async () => { throw new Error("offline"); });
	t.mock.method(console, "error", () => {});
	assert.equal(await webhook(session), 500);
});

test("signed webhook alone creates one order, repeated webhook and browser return reuse it", async t => {
	let saved;
	const transaction = {};
	t.mock.method(Order, "findOne", async () => saved);
	t.mock.method(mongoose.connection, "transaction", callback => callback(transaction));
	t.mock.method(Checkout, "findOneAndDelete", async () => ({
		user, amountPaise: 25110, products: [{ product: productId, quantity: 2, price: 125.55 }],
	}));
	const save = t.mock.method(Order.prototype, "save", async function (opts) {
		assert.equal(opts.session, transaction);
		await this.validate();
		saved = this;
		return this;
	});
	t.mock.method(User, "findById", () => ({ session: () => ({ lean: async () => ({ cartItems: [] }) }) }));
	const cart = t.mock.method(User, "updateOne", async () => {});
	const reward = t.mock.method(Coupon, "updateOne", async () => {});
	t.mock.method(stripe.checkout.sessions, "retrieve", async () => session);
	assert.equal(await webhook(session), 200);
	assert.equal(await webhook(session), 200);
	let response;
	await checkoutSuccess({ body: { sessionId: session.id }, user: { _id: user } }, { json: body => response = body });
	assert.equal(response.orderId, saved._id);
	assert.equal(response.totalAmount, 251.1);
	assert.deepEqual(cart.mock.calls[0].arguments[1].$unset, { guestCleanupAt: 1 });
	for (const method of [save, reward, cart]) assert.equal(method.mock.callCount(), 1);
});
