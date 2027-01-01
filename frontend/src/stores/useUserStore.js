import { CanceledError, isCancel } from "axios";
import { create } from "zustand";
import { toast } from "react-hot-toast";
import axios from "../lib/axios.js";
import { useCartStore } from "./useCartStore.js";

let profileRequest;
let refreshRequest;
let sessionVersion = 0;
const authOptions = { timeout: 12000, skipRefresh: true };

function changeUser(user) {
	sessionVersion++;
	useCartStore.getState().clearCart();
	useUserStore.setState({ user, authUnavailable: false });
}

export const useUserStore = create((set, get) => {
	async function signIn(path, body, message) {
		if (get().loading || get().checkingAuth) return;
		set({ loading: true });
		try {
			const { data } = await axios.post(path, body, authOptions);
			changeUser(data);
			if (message) toast.success(message);
		} catch (error) {
			toast.error(error.response?.data?.message || "Unable to sign in. Please try again.");
		} finally {
			set({ loading: false });
		}
	}

	return {
		user: null,
		loading: false,
		checkingAuth: true,
		authUnavailable: false,

		signup: ({ name, email, password, confirmPassword }) => {
			if (password !== confirmPassword) return toast.error("Passwords do not match");
			return signIn("/auth/signup", { name, email, password });
		},
		login: (email, password) => signIn("/auth/login", { email, password }),
		loginAsGuest: () => signIn("/auth/guest", undefined, "Logged in as Guest"),
		loginAsGuestAdmin: () => signIn("/auth/guest-admin", undefined, "Logged in as Guest Admin"),

		logout: async () => {
			if (get().loading) return;
			set({ loading: true });
			changeUser(null);
			try {
				// Allow a pending refresh to finish before the server clears its cookies.
				await refreshRequest?.catch(() => {});
				await axios.post("/auth/logout", {}, authOptions);
			} catch {
				toast.error("Could not confirm sign-out. Reconnect and sign out again.");
			} finally {
				set({ loading: false });
			}
		},

		checkAuth: () => {
			if (profileRequest) return profileRequest;
			set({ checkingAuth: true, authUnavailable: false });
			profileRequest = axios.get("/auth/profile", { timeout: 12000 })
				.then(({ data }) => changeUser(data))
				.catch(error => {
					if (error.response?.status !== 401 && !isCancel(error)) set({ authUnavailable: true });
				})
				.finally(() => {
					profileRequest = null;
					set({ checkingAuth: false });
				});
			return profileRequest;
		},
	};
});

// A late response from an earlier login must never populate a different user's cart.
axios.interceptors.request.use(config => {
	config.sessionVersion = sessionVersion;
	return config;
});

axios.interceptors.response.use(
	response => {
		const { sessionVersion: version, url } = response.config;
		if (version !== sessionVersion && /^\/(cart|coupons|orders|payments)(\/|$)/.test(url)) {
			throw new CanceledError("Session changed");
		}
		return response;
	},
	async error => {
		const request = error.config;
		if (error.response?.status !== 401 || !request || request.skipRefresh ||
			request.sessionVersion !== sessionVersion || request.signal?.aborted) throw error;
		if (request._retry) {
			changeUser(null);
			throw error;
		}

		refreshRequest ??= axios.post("/auth/refresh-token", {}, authOptions)
			.catch(refreshError => {
				if (refreshError.response?.status === 401 && request.sessionVersion === sessionVersion) {
					changeUser(null);
				}
				throw refreshError;
			})
			.finally(() => { refreshRequest = null; });
		await refreshRequest;
		if (request.sessionVersion !== sessionVersion) throw error;
		return axios({ ...request, _retry: true });
	}
);
