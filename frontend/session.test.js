import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import axios from "./src/lib/axios.js";
import { useUserStore } from "./src/stores/useUserStore.js";
import { useCartStore } from "./src/stores/useCartStore.js";

const auth = useUserStore.getState();
const user = { _id: "first", role: "customer" };
function rejectRequest(config, status) {
	throw Object.assign(new Error("HTTP " + status), { config, response: { status } });
}

beforeEach(() => {
	useUserStore.setState({ user, loading: false, checkingAuth: false, authUnavailable: false });
	useCartStore.setState({ cart: [{ quantity: 1 }], coupon: { code: "A" }, isCouponApplied: true, total: 25, subtotal: 30 });
});

test("duplicate profile checks and simultaneous requests share a refresh", async () => {
	const calls = [];
	axios.defaults.adapter = async config => {
		calls.push(config.url);
		if (!config._retry && config.url !== "/auth/refresh-token") rejectRequest(config, 401);
		return { config, data: user };
	};
	await Promise.all([auth.checkAuth(), auth.checkAuth(), axios.get("/orders/my-orders")]);
	assert.equal(calls.filter(url => url === "/auth/profile").length, 2);
	assert.equal(calls.filter(url => url === "/auth/refresh-token").length, 1);
	assert.equal(useUserStore.getState().checkingAuth, false);
	assert.deepEqual(useUserStore.getState().user, user);
});

test("rejected login never triggers token refresh", async () => {
	const calls = [];
	axios.defaults.adapter = async config => {
		calls.push(config.url);
		rejectRequest(config, 401);
	};
	await auth.login("wrong@example.org", "denied");
	assert.deepEqual(calls, ["/auth/login"]);
	assert.equal(useUserStore.getState().loading, false);
});

test("an expired refresh clears private data without recursive retries", async () => {
	let calls = 0;
	axios.defaults.adapter = async config => {
		calls++;
		rejectRequest(config, 401);
	};
	await assert.rejects(axios.get("/cart"));
	assert.equal(calls, 2);
	assert.equal(useUserStore.getState().user, null);
	const { cart, coupon, subtotal, total, isCouponApplied } = useCartStore.getState();
	assert.deepEqual([cart, coupon, subtotal, total, isCouponApplied], [[], null, 0, 0, false]);
});

test("an unavailable session service does not sign out an active user", async () => {
	axios.defaults.adapter = async config => rejectRequest(config, config.url === "/auth/refresh-token" ? 503 : 401);
	await assert.rejects(axios.get("/orders/my-orders"));
	assert.deepEqual(useUserStore.getState().user, user);
});

test("a late cart response cannot restore a previous account after logout", async () => {
	let complete;
	axios.defaults.adapter = config => {
		if (config.url === "/cart") return new Promise(resolve => {
			complete = () => resolve({ config, data: [{ price: 10, quantity: 2 }] });
		});
		return Promise.resolve({ config, data: { _id: "second" } });
	};
	const pending = useCartStore.getState().getCartItems();
	await new Promise(resolve => setImmediate(resolve));
	await auth.logout();
	await auth.loginAsGuest();
	complete();
	await pending;
	assert.equal(useUserStore.getState().user._id, "second");
	assert.deepEqual(useCartStore.getState().cart, []);
	assert.equal(useCartStore.getState().coupon, null);
});
