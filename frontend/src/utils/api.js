import axios from "axios";

const api = axios.create({ baseURL: "/api", timeout: 90000 });

export const sendChat    = (body)  => api.post("/chat", body).then(r => r.data);
export const clearSession = (sid) => api.delete(`/chat/${sid}`).then(r => r.data);
export const fetchStats  = ()     => api.get("/store/stats").then(r => r.data);
export const fetchRegistry = ()   => api.get("/store/registry").then(r => r.data);
export const fetchHealth = ()     => api.get("/health").then(r => r.data);
