import React from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useUserStore } from "../stores/useUserStore";

export function ProtectedRoute({ adminOnly = false }) {
	const user = useUserStore(state => state.user);
	const location = useLocation();
	if (!user) {
		const from = location.pathname + location.search + location.hash;
		return <Navigate to="/login" replace state={{ from }} />;
	}
	if (adminOnly && !["admin", "guest-admin"].includes(user.role)) {
		return <Navigate to="/" replace />;
	}
	return <Outlet />;
}

export function SignedOutRoute() {
	const user = useUserStore(state => state.user);
	const { state } = useLocation();
	if (!user) return <Outlet />;
	const from = state?.from;
	const internal = typeof from === "string" && /^\/(cart|orders|purchase-success|secret-dashboard)([?#]|$)/.test(from);
	return <Navigate to={internal ? from : "/"} replace />;
}
