import React, { useEffect } from "react";
import { Route, Routes } from "react-router-dom";
import { Toaster } from "react-hot-toast";

import HomePage from "./pages/HomePage";
import SignUpPage from "./pages/SignUpPage";
import LoginPage from "./pages/LoginPage";
import AdminPage from "./pages/AdminPage";
import CategoryPage from "./pages/CategoryPage";
import OrderPage from "./pages/OrderPage";
import CartPage from "./pages/CartPage";
import PurchaseSuccessPage from "./pages/PurchaseSuccessPage";
import PurchaseCancelPage from "./pages/PurchaseCancelPage";
import Navbar from "./components/Navbar";
import LoadingSpinner from "./components/LoadingSpinner";
import { ProtectedRoute, SignedOutRoute } from "./components/AuthRoutes";
import { useUserStore } from "./stores/useUserStore";
import { useCartStore } from "./stores/useCartStore";

function App() {
	const { user, checkAuth, checkingAuth, authUnavailable } = useUserStore();
	const getCartItems = useCartStore(state => state.getCartItems);

	useEffect(() => {
		checkAuth();
	}, [checkAuth]);

	useEffect(() => {
		if (user) getCartItems();
	}, [getCartItems, user]);

	if (checkingAuth) return <LoadingSpinner />;

	return (
		<div className='min-h-screen bg-gray-900 text-white relative overflow-hidden'>
			<div className='absolute inset-0 overflow-hidden'>
				<div className='absolute inset-0'>
					<div className='absolute top-0 left-1/2 -translate-x-1/2 w-full h-full bg-[radial-gradient(ellipse_at_top,rgba(34,211,238,0.3)_0%,rgba(21,94,117,0.2)_45%,rgba(0,0,0,0.1)_100%)]' />
				</div>
			</div>
			<div className='relative z-50 pt-20'>
				<Navbar />
				{authUnavailable && (
					<div role="alert" className="text-center p-3 bg-gray-800">
						We couldn?t check your session.{" "}
						<button className="underline text-cyan-400" onClick={checkAuth}>Retry</button>
					</div>
				)}
				<Routes>
					<Route path="/" element={<HomePage />} />
					<Route path="/category/:category" element={<CategoryPage />} />
					<Route path="/purchase-cancel" element={<PurchaseCancelPage />} />
					<Route element={<SignedOutRoute />}>
						<Route path="/signup" element={<SignUpPage />} />
						<Route path="/login" element={<LoginPage />} />
					</Route>
					<Route element={<ProtectedRoute />}>
						<Route path="/cart" element={<CartPage />} />
						<Route path="/purchase-success" element={<PurchaseSuccessPage />} />
						<Route path="/orders" element={<OrderPage />} />
					</Route>
					<Route element={<ProtectedRoute adminOnly />}>
						<Route path="/secret-dashboard" element={<AdminPage />} />
					</Route>
				</Routes>
			</div>
			<Toaster />
		</div>
	);
}

export default App;
