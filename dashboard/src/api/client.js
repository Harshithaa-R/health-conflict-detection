import axios from "axios";

const api = axios.create({
  baseURL: process.env.REACT_APP_API_URL || "http://localhost:8000",
  withCredentials: true,
});

api.interceptors.response.use(
  response => response,
  error => {
    const requestUrl = error.config?.url || "";
    if (
      error.response?.status === 401 &&
      !requestUrl.startsWith("/auth/login") &&
      !requestUrl.startsWith("/auth/me") &&
      !requestUrl.startsWith("/auth/logout") &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(new Event("auth-expired"));
    }
    return Promise.reject(error);
  }
);

export default api;