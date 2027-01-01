import { randomUUID } from "node:crypto";
import User from "../models/user.model.js";
import { clearCookies, endSession, renewAccess, startSession, SESSION_SECONDS } from "../services/session.service.js";

function profile({ _id, name, email, role }) {
	return { _id, name, email, role };
}

function authError(res, error) {
	if (error.code === 11000) return res.status(409).json({ message: "Email is already registered." });
	if (error.name === "ValidationError") return res.status(400).json({ message: "Invalid account details." });
	console.error("Authentication unavailable", error.name, error.code);
	return res.status(503).json({ message: "Authentication is temporarily unavailable. Please try again." });
}

function credentials(body) {
	if (typeof body?.email !== "string" || typeof body.password !== "string") return null;
	const email = body.email.trim().toLowerCase();
	if (!/^[^\s@]+@[^\s@]+$/.test(email) || !body.password) return null;
	return { email, password: body.password };
}

async function createAccount(res, fields) {
	let user;
	try {
		user = await User.create(fields);
		await startSession(res, user._id);
		return res.status(201).json(profile(user));
	} catch (error) {
		if (user && !fields.guestCleanupAt) {
			return res.status(503).json({ message: "Account created. Please sign in when the service is available." });
		}
		return authError(res, error);
	}
}

export function signup(req, res) {
	const fields = credentials(req.body);
	const name = typeof req.body?.name === "string" && req.body.name.trim();
	if (!fields || !name || fields.password.length < 6) {
		return res.status(400).json({ message: "Enter a name, email and password of at least 6 characters." });
	}
	return createAccount(res, { ...fields, name });
}

export async function login(req, res) {
	const fields = credentials(req.body);
	if (!fields) return res.status(400).json({ message: "Enter your email and password." });
	try {
		const user = await User.findOne({ email: fields.email });
		if (!user || !(await user.comparePassword(fields.password))) {
			return res.status(401).json({ message: "Invalid email or password." });
		}
		await startSession(res, user._id);
		return res.json(profile(user));
	} catch (error) {
		return authError(res, error);
	}
}

export async function logout(req, res) {
	clearCookies(res);
	try {
		await endSession(req.cookies);
		return res.json({ message: "Logged out successfully." });
	} catch (error) {
		return authError(res, error);
	}
}

export async function refreshToken(req, res) {
	try {
		if (!(await renewAccess(res, req.cookies.refreshToken))) {
			return res.status(401).json({ message: "Session expired. Please sign in again." });
		}
		return res.json({ message: "Token refreshed successfully." });
	} catch (error) {
		return authError(res, error);
	}
}

function createGuest(res, role) {
	const id = randomUUID();
	return createAccount(res, {
		email: "guest_" + id + "@example.com",
		name: (role === "guest-admin" ? "Guest Admin " : "Guest ") + id.slice(0, 8),
		password: randomUUID(),
		role,
		guestCleanupAt: new Date(Date.now() + SESSION_SECONDS * 1000),
	});
}

export const loginGuest = (req, res) => createGuest(res, "customer");
export const loginGuestAdmin = (req, res) => createGuest(res, "guest-admin");
export const getProfile = (req, res) => res.json(profile(req.user));
