import { stripe } from "../lib/stripe.js";
import { CheckoutError, fulfillCheckout, startCheckout } from "../services/payment.service.js";

function paymentError(res, error) {
	if (error instanceof CheckoutError) return res.status(error.status).json({ message: error.message });
	console.error("Stripe checkout failed", error.name, error.code, error.requestId);
	return res.status(500).json({ message: "Checkout is temporarily unavailable. Please try again." });
}

export async function createCheckoutSession(req, res) {
	try {
		res.json(await startCheckout(req.user._id, req.body ?? {}));
	} catch (error) {
		paymentError(res, error);
	}
}

export async function checkoutSuccess(req, res) {
	const sessionId = req.body?.sessionId;
	if (typeof sessionId !== "string" || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
		return res.status(400).json({ message: "Invalid checkout session." });
	}
	try {
		const session = await stripe.checkout.sessions.retrieve(sessionId);
		const order = await fulfillCheckout(session, req.user._id);
		res.json({ orderId: order._id, totalAmount: order.totalAmount });
	} catch (error) {
		if (error.code === "resource_missing") return res.status(404).json({ message: "Checkout not found." });
		paymentError(res, error);
	}
}

export async function stripeWebhook(req, res) {
	const secret = process.env.STRIPE_WEBHOOK_SECRET;
	if (!secret) return res.sendStatus(503);
	let event;
	try {
		event = stripe.webhooks.constructEvent(req.body, req.get("stripe-signature"), secret);
	} catch {
		return res.sendStatus(400);
	}
	const session = event.data.object;
	if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type) &&
		session.metadata?.checkoutId && session.payment_status === "paid") {
		try {
			await fulfillCheckout(session);
		} catch (error) {
			console.error("Payment fulfillment failed", event.id, error.name, error.code);
			return res.sendStatus(500);
		}
	}
	return res.sendStatus(200);
}
