import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import Checkout from "../models/checkout.model.js";
import Coupon from "../models/coupon.model.js";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import User from "../models/user.model.js";
import { stripe } from "../lib/stripe.js";

export class CheckoutError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

export async function startCheckout(user, { products, couponCode, expectedAmount }) {
	if (!Array.isArray(products) || !products.length || products.length > 100) {
		throw new CheckoutError(400, "Select between 1 and 100 products.");
	}
	const quantities = new Map();
	for (const item of products) {
		const { productId, quantity } = item ?? {};
		if (typeof productId !== "string" || !/^[a-f0-9]{24}$/.test(productId) ||
			quantities.has(productId) || !Number.isSafeInteger(quantity) || quantity < 1) {
			throw new CheckoutError(400, "Invalid product or quantity.");
		}
		quantities.set(productId, quantity);
	}

	const catalog = await Product.find({ _id: { $in: [...quantities.keys()] } });
	if (catalog.length !== quantities.size) {
		throw new CheckoutError(409, "A product is no longer available. Refresh your cart.");
	}

	let subtotal = 0;
	const snapshot = [];
	const lineItems = catalog.map(({ _id, name, image, price }) => {
		const quantity = quantities.get(String(_id));
		const unit = Math.round(price * 100);
		subtotal += unit * quantity;
		if (!Number.isSafeInteger(subtotal) || unit < 0) {
			throw new CheckoutError(400, "Invalid cart amount.");
		}
		snapshot.push({ product: _id, quantity, price: unit / 100 });
		return {
			quantity,
			price_data: {
				currency: "inr",
				unit_amount: unit,
				product_data: { name, images: [image] },
			},
		};
	});

	let discount = 0;
	if (couponCode != null) {
		if (typeof couponCode !== "string" || !couponCode.trim()) {
			throw new CheckoutError(400, "Invalid coupon.");
		}
		const coupon = await Coupon.findOne({
			code: couponCode, userId: user, isActive: true, expirationDate: { $gt: new Date() },
		});
		if (!coupon) throw new CheckoutError(409, "Coupon unavailable. Remove it and try again.");
		discount = Math.round(subtotal * coupon.discountPercentage / 100);
	}
	const amountPaise = subtotal - discount;
	if (amountPaise < 1) throw new CheckoutError(400, "This cart requires a positive payment.");
	if (expectedAmount !== amountPaise) {
		throw new CheckoutError(409, "The total changed. Refresh your cart and review the price.");
	}

	const discounts = [];
	if (discount) {
		// Apply the exact rounded discount displayed in the cart.
		const coupon = await stripe.coupons.create({ amount_off: discount, currency: "inr", duration: "once" });
		discounts.push({ coupon: coupon.id });
	}
	const checkout = await Checkout.create({ user, products: snapshot, couponCode, amountPaise });
	const session = await stripe.checkout.sessions.create({
		payment_method_types: ["card"],
		line_items: lineItems,
		mode: "payment",
		success_url: process.env.CLIENT_URL + "/purchase-success?session_id={CHECKOUT_SESSION_ID}",
		cancel_url: process.env.CLIENT_URL + "/purchase-cancel",
		discounts,
		metadata: { checkoutId: String(checkout._id), userId: String(user) },
	}, { idempotencyKey: String(checkout._id) });
	return { url: session.url };
}

export function remainingCart(cart, products) {
	const purchased = new Map(products.map(item => [String(item.product), item.quantity]));
	return cart.flatMap(item => {
		// Legacy carts use the embedded document ID as the product reference.
		const quantity = item.quantity - (purchased.get(String(item.product ?? item._id)) ?? 0);
		return quantity > 0 ? [{ ...item, quantity }] : [];
	});
}

async function applyPurchase(checkout, transaction) {
	const { user, products, amountPaise, couponCode } = checkout;
	const customer = await User.findById(user).session(transaction).lean();
	if (customer) {
		await User.updateOne({ _id: user }, {
			$set: { cartItems: remainingCart(customer.cartItems, products) },
			// Preserve the owner of a paid guest order after their session expires.
			$unset: { guestCleanupAt: 1 },
		}, { session: transaction });
	}
	// Preserve the existing reward threshold of 20,000 paise and one coupon per user.
	if (amountPaise >= 20000) {
		await Coupon.updateOne({ userId: user }, { $set: {
			code: "GIFT" + randomBytes(6).toString("hex").toUpperCase(),
			discountPercentage: 10,
			expirationDate: new Date(Date.now() + 30 * 86400000),
			isActive: true,
		} }, { session: transaction, upsert: true });
	} else if (couponCode) {
		await Coupon.updateOne({ userId: user, code: couponCode }, { $set: { isActive: false } },
			{ session: transaction });
	}
}

export async function fulfillCheckout(session, customerId) {
	const { userId, checkoutId } = session.metadata ?? {};
	if (customerId && userId !== String(customerId)) {
		throw new CheckoutError(403, "This checkout belongs to another account.");
	}
	if (session.payment_status !== "paid" || session.status !== "complete") {
		throw new CheckoutError(409, "Payment has not been confirmed yet.");
	}
	const filter = { stripeSessionId: session.id };
	const existing = await Order.findOne(filter);
	if (existing && String(existing.user) === userId) return existing;
	if (!mongoose.isObjectIdOrHexString(checkoutId)) {
		throw new CheckoutError(400, "Missing checkout details.");
	}

	try {
		return await mongoose.connection.transaction(async transaction => {
			// Claim the snapshot and commit all side effects together, even on webhook retries.
			const checkout = await Checkout.findOneAndDelete({ _id: checkoutId, user: userId },
				{ session: transaction });
			if (!checkout) {
				const order = await Order.findOne({ ...filter, user: userId }).session(transaction);
				if (order) return order;
				throw new CheckoutError(409, "Checkout details unavailable.");
			}
			if (session.mode !== "payment" || session.currency !== "inr" ||
				session.amount_total !== checkout.amountPaise) {
				throw new CheckoutError(409, "Payment details do not match the checkout.");
			}
			const order = await new Order({
				...filter, user: checkout.user, products: checkout.products,
				totalAmount: checkout.amountPaise / 100,
			}).save({ session: transaction });
			await applyPurchase(checkout, transaction);
			return order;
		});
	} catch (error) {
		if (error.code === 11000) {
			const order = await Order.findOne({ ...filter, user: userId });
			if (order) return order;
		}
		throw error;
	}
}
