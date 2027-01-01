import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import auth from "../routes/auth.route.js";
import User from "../models/user.model.js";
import { redis } from "../lib/redis.js";
import { SESSION_SECONDS } from "../services/session.service.js";

process.env.ACCESS_TOKEN_SECRET = "access-test";
process.env.REFRESH_TOKEN_SECRET = "refresh-test";
const app = express();
app.use(express.json(), cookieParser(), auth);
let server;
before(async () => {
	server = app.listen(0, "127.0.0.1");
	await once(server, "listening");
});
after(() => server.close());

const profile = { _id: "0123456789abcdef01234567", name: "Mary", email: "mary@example.org", role: "customer" };
const credentials = { email: " Mary@example.org ", password: "sample-password" };
const records = new Map();
beforeEach(t => {
	records.clear();
	t.mock.method(redis, "set", async (key, value, mode, seconds) => {
		assert.equal(mode, "EX");
		assert.equal(seconds, SESSION_SECONDS);
		records.set(key, value);
	});
	t.mock.method(redis, "get", async key => records.get(key));
	t.mock.method(redis, "del", async key => records.delete(key));
	t.mock.method(User, "findById", id => ({ select: () => id === profile._id ? profile : null }));
	t.mock.method(User, "findOne", async () => ({ ...profile, comparePassword: async p => p === credentials.password }));
});

async function request(path, body, cookie = "") {
	const response = await fetch("http://127.0.0.1:" + server.address().port + path, {
		method: path === "/profile" ? "GET" : "POST",
		headers: { "Content-Type": "application/json", cookie },
		body: JSON.stringify(body),
	});
	const headers = response.headers.getSetCookie();
	return {
		status: response.status, data: await response.json(), headers,
		cookie: headers.map(value => value.split(";")[0]).join("; "),
	};
}

test("signup returns one safe profile and ignores privileged input", async t => {
	const create = t.mock.method(User, "create", async fields => ({ ...profile, ...fields }));
	const result = await request("/signup", { ...credentials, name: " Mary ", role: "admin", guestCleanupAt: new Date() });
	assert.equal(result.status, 201);
	assert.deepEqual(result.data, profile);
	assert.deepEqual(create.mock.calls[0].arguments[0], { ...credentials, email: profile.email, name: profile.name });
	assert.equal(result.headers.length, 2);
	for (const cookie of result.headers) assert.match(cookie, /HttpOnly; SameSite=Lax/);
});

test("bad input, invalid login and duplicate account return client errors", async t => {
	t.mock.method(User, "create", async () => { throw Object.assign(new Error(), { code: 11000 }); });
	assert.equal((await request("/login", { ...credentials, email: {} })).status, 400);
	assert.equal((await request("/login", { ...credentials, password: "wrong" })).status, 401);
	assert.equal((await request("/signup", { ...credentials, name: "Mary" })).status, 409);
	assert.equal(records.size, 0);
});

test("profile requires access, refresh restores access and logout revokes only this device", async () => {
	assert.equal((await request("/profile")).status, 401);
	const first = await request("/login", credentials);
	const second = await request("/login", credentials);
	assert.equal(records.size, 2);
	const refreshed = await request("/refresh-token", {}, first.cookie.split("; ")[1]);
	assert.equal(refreshed.status, 200);
	assert.deepEqual((await request("/profile", undefined, refreshed.cookie)).data, profile);
	const logout = await request("/logout", {}, first.cookie);
	assert.equal(logout.headers.length, 2);
	assert.equal((await request("/profile", undefined, first.cookie)).status, 401);
	assert.equal((await request("/refresh-token", {}, first.cookie)).status, 401);
	assert.equal((await request("/profile", undefined, second.cookie)).status, 200);
});

test("malformed and expired credentials never block logout or cause a server error", async () => {
	const expired = jwt.sign({ userId: profile._id }, process.env.REFRESH_TOKEN_SECRET, { expiresIn: -1 });
	for (const cookie of ["", "refreshToken=invalid", "refreshToken=" + expired]) {
		assert.equal((await request("/refresh-token", {}, cookie)).status, 401);
		assert.equal((await request("/logout", {}, cookie)).status, 200);
	}
});

test("Redis outage is distinct from expired credentials", async t => {
	const { cookie } = await request("/login", credentials);
	t.mock.method(redis, "get", async () => { throw new Error("offline"); });
	t.mock.method(console, "error", () => {});
	assert.equal((await request("/profile", undefined, cookie)).status, 503);
	assert.equal((await request("/refresh-token", {}, cookie)).status, 503);
});

test("guest roles are server assigned and only new guests receive a TTL", async t => {
	const create = t.mock.method(User, "create", async fields => new User(fields));
	const start = Date.now();
	for (const [route, role] of [["/guest", "customer"], ["/guest-admin", "guest-admin"]]) {
		const result = await request(route, { role: "admin" });
		assert.equal(result.status, 201);
		assert.equal(result.data.role, role);
		const expiry = create.mock.calls.at(-1).arguments[0].guestCleanupAt.getTime();
		assert.ok(expiry >= start + SESSION_SECONDS * 1000 && expiry <= Date.now() + SESSION_SECONDS * 1000);
	}
	assert.equal(new User(profile).guestCleanupAt, undefined);
	assert.ok(User.schema.indexes().some(([keys, options]) => keys.guestCleanupAt && options.expireAfterSeconds === 0));
});

test("production cookies use HTTPS and legacy sessions can still refresh", async t => {
	const previous = process.env.NODE_ENV;
	process.env.NODE_ENV = "production";
	t.after(() => {
		if (previous === undefined) delete process.env.NODE_ENV;
		else process.env.NODE_ENV = previous;
	});
	const result = await request("/login", credentials);
	for (const cookie of result.headers) assert.match(cookie, /; Secure;/);
	const legacy = jwt.sign({ userId: profile._id }, process.env.REFRESH_TOKEN_SECRET, { expiresIn: 60 });
	records.set("refresh_token:" + profile._id, legacy);
	const renewed = await request("/refresh-token", {}, "refreshToken=" + legacy);
	assert.equal(renewed.status, 200);
	assert.equal((await request("/profile", undefined, renewed.cookie)).status, 200);
});

test("signup explains when the account was saved but login failed", async t => {
	t.mock.method(User, "create", async () => profile);
	t.mock.method(redis, "set", async () => { throw new Error("offline"); });
	const result = await request("/signup", { ...credentials, name: "Mary" });
	assert.equal(result.status, 503);
	assert.match(result.data.message, /Account created/);
	assert.equal(result.headers.length, 0);
});
