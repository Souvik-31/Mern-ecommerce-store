import React, { useEffect, useState } from "react";
import { CheckCircle, Clock, Loader } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useCartStore } from "../stores/useCartStore";
import axios from "../lib/axios";

export default function PurchaseSuccessPage() {
	const [params] = useSearchParams();
	const sessionId = params.get("session_id");
	const [attempt, setAttempt] = useState(0);
	const [order, setOrder] = useState(null);
	const [error, setError] = useState("");
	const getCartItems = useCartStore(state => state.getCartItems);

	useEffect(() => {
		setOrder(null);
		setError("");
		if (!sessionId) {
			setError("The checkout link is missing its session ID.");
			return;
		}
		const controller = new AbortController();
		axios.post("/payments/checkout-success", { sessionId }, {
			signal: controller.signal, timeout: 15000,
		}).then(({ data }) => {
			if (controller.signal.aborted) return;
			if (!data.orderId) throw new Error("Missing order");
			setOrder(data);
			useCartStore.setState({ coupon: null, isCouponApplied: false });
			getCartItems();
		}).catch(err => {
			if (controller.signal.aborted) return;
			setError(err.response?.status === 401 ? "Sign in to view your order." :
				err.response?.data?.message || "We could not verify your order yet.");
		});
		return () => controller.abort();
	}, [sessionId, attempt, getCartItems]);

	const Icon = order ? CheckCircle : error ? Clock : Loader;
	return (
		<main className="min-h-[75vh] flex items-center justify-center px-4">
			<section aria-live="polite" className="w-full max-w-md rounded-xl bg-gray-800 p-8 shadow-xl text-center space-y-5">
				<Icon className={"mx-auto h-14 w-14 text-cyan-400 " + (!error && !order ? "animate-spin" : "")} />
				<h1 className="text-2xl font-bold">
					{order ? "Payment confirmed" : error ? "Order unconfirmed" : "Verifying payment…"}
				</h1>
				{order && (
					<div className="rounded-lg bg-gray-700 p-4 space-y-2">
						<p className="break-all">Order #{order.orderId}</p>
						<p className="text-cyan-400 font-semibold">Paid ₹{order.totalAmount.toFixed(2)}</p>
					</div>
				)}
				{error && (
					<>
						<p>{error} Check your orders before paying again.</p>
						{sessionId && <button onClick={() => setAttempt(n => n + 1)}
							className="text-cyan-400 underline">Retry verification</button>}
					</>
				)}
				<Link to="/orders" className="block rounded-lg bg-cyan-600 py-3 font-bold hover:bg-cyan-700">
					View my orders
				</Link>
				<Link to="/" className="block text-gray-300 hover:underline">Continue shopping</Link>
			</section>
		</main>
	);
}
