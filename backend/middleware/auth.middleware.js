import { authenticatedUserId } from "../services/session.service.js";
import User from "../models/user.model.js";

export async function protectRoute(req, res, next) {
	try {
		const userId = await authenticatedUserId(req.cookies.accessToken);
		const user = userId && await User.findById(userId).select("-password");
		if (!user) return res.status(401).json({ message: "Please sign in again." });
		req.user = user;
	} catch (error) {
		console.error("Session lookup failed", error.name, error.code);
		return res.status(503).json({ message: "Unable to check your session. Please try again." });
	}
	return next();
}

export const adminRoute = (req, res, next) => {
	if (req.user && (req.user.role === "admin" || req.user.role === "guest-admin")) {
		next();
	} else {
		return res.status(403).json({ message: "Access denied - Admin only", error: "Access denied - Admin only" });
	}
};

export const blockGuestAdmin = (req, res, next) => {
	if (req.user && req.user.role === "guest-admin") {
		return res.status(403).json({ message: "Access denied - Guest admin cannot modify data", error: "Access denied - Guest admin cannot modify data" });
	}
	next();
};