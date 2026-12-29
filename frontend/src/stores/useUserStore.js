import { create } from "zustand";
import axios from "../lib/axios";
import { toast } from "react-hot-toast";

export const useUserStore = create((set) => ({
	user: null,
	loading: false,
	checkingAuth: true,

	signup: async ({ name, email, password, confirmPassword }) => {
		set({ loading: true });

		if (password !== confirmPassword) {
			set({ loading: false });
			return toast.error("Passwords do not match");
		}

		try {
			const res = await axios.post("/auth/signup", { name, email, password });
			set({ user: res.data, loading: false });
		} catch (error) {
			set({ loading: false });
			toast.error(error.response.data.message || "An error occurred");
		}
	},
	login: async (email, password) => {
		set({ loading: true });

		try {
			const res = await axios.post("/auth/login", { email, password });

			set({ user: res.data, loading: false });
		} catch (error) {
			set({ loading: false });
			toast.error(error.response.data.message || "An error occurred");
		}
	},
	loginAsGuest: async () => {
		set({ loading: true });
		try {
			const res = await axios.post("/auth/guest");
			set({ user: res.data, loading: false });
			toast.success("Logged in as Guest");
		} catch (error) {
			set({ loading: false });
			toast.error(error.response?.data?.message || "An error occurred");
		}
	},
	loginAsGuestAdmin: async () => {
		set({ loading: true });
		try {
			const res = await axios.post("/auth/guest-admin");
			set({ user: res.data, loading: false });
			toast.success("Logged in as Guest Admin");
		} catch (error) {
			set({ loading: false });
			toast.error(error.response?.data?.message || "An error occurred");
		}
	},

	logout: async () => {
		try {
			await axios.post("/auth/logout");
			set({ user: null });
		} catch (error) {
			toast.error(error.response?.data?.message || "An error occurred during logout");
		}
	},

	checkAuth: async () => {
		set({ checkingAuth: true });
		try {
			const response = await axios.get("/auth/profile");
			set({ user: response.data, checkingAuth: false });
		} catch (error) {
			console.log(error.message);
			set({ checkingAuth: false, user: null });
		}
	},

	refreshToken: async () => {
		try {
			await axios.post("/auth/refresh-token");
		} catch (error) {
			set({ user: null });
			throw error;
		}
	},
}));

// A Stripe return can arrive after the access cookie expires.
let refreshPromise = null;
axios.interceptors.response.use(
	response => response,
	async error => {
		const request = error.config;
		if (error.response?.status !== 401 || !request || request._retry || request.url === "/auth/refresh-token") {
			throw error;
		}
		request._retry = true;
		refreshPromise ??= useUserStore.getState().refreshToken().finally(() => {
			refreshPromise = null;
		});
		await refreshPromise;
		return axios(request);
	}
);
