import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import { redis } from "../lib/redis.js";

const ACCESS_SECONDS = 15 * 60;
export const SESSION_SECONDS = 7 * 24 * 60 * 60;

function cookieOptions() {
	return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" };
}

function setAccessCookie(res, claims) {
	const token = jwt.sign(claims, process.env.ACCESS_TOKEN_SECRET, { expiresIn: ACCESS_SECONDS });
	res.cookie("accessToken", token, { ...cookieOptions(), maxAge: ACCESS_SECONDS * 1000 });
}

export function clearCookies(res) {
	res.clearCookie("accessToken", cookieOptions());
	res.clearCookie("refreshToken", cookieOptions());
}

function verify(token, secret) {
	if (!token) return null;
	if (!secret) throw new Error("Missing session secret");
	try {
		const { userId, sid } = jwt.verify(token, secret, { algorithms: ["HS256"] });
		return typeof userId === "string" && /^[a-f0-9]{24}$/.test(userId) ? { userId, sid } : null;
	} catch (error) {
		if (error instanceof jwt.JsonWebTokenError) return null;
		throw error;
	}
}

// Existing sessions used one Redis key per account. Let them expire normally.
function key({ userId, sid }) {
	return sid ? "session:" + sid : "refresh_token:" + userId;
}

export async function startSession(res, userId) {
	const claims = { userId: String(userId), sid: randomUUID() };
	const refresh = jwt.sign(claims, process.env.REFRESH_TOKEN_SECRET, { expiresIn: SESSION_SECONDS });
	await redis.set(key(claims), claims.userId, "EX", SESSION_SECONDS);
	setAccessCookie(res, claims);
	res.cookie("refreshToken", refresh, { ...cookieOptions(), maxAge: SESSION_SECONDS * 1000 });
}

export async function authenticatedUserId(token) {
	const claims = verify(token, process.env.ACCESS_TOKEN_SECRET);
	if (!claims) return null;
	const stored = await redis.get(key(claims));
	if (claims.sid) return stored === claims.userId ? claims.userId : null;
	return stored ? claims.userId : null;
}

export async function renewAccess(res, token) {
	const claims = verify(token, process.env.REFRESH_TOKEN_SECRET);
	if (!claims) return false;
	const stored = await redis.get(key(claims));
	if (stored !== (claims.sid ? claims.userId : token)) return false;
	setAccessCookie(res, claims);
	return true;
}

export async function endSession(cookies) {
	const claims = verify(cookies.refreshToken, process.env.REFRESH_TOKEN_SECRET)
		?? verify(cookies.accessToken, process.env.ACCESS_TOKEN_SECRET);
	if (!claims) return;
	if (claims.sid) {
		await redis.del(key(claims));
	} else if (cookies.refreshToken) {
		// Do not let an old device revoke a newer legacy login.
		await redis.eval('if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) end return 0',
			1, key(claims), cookies.refreshToken);
	}
}
