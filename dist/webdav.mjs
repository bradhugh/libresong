import { MAX_BACKUP_BYTES, createBackup, parseBackup } from "./backup.mjs";

export const BACKUP_FILENAME = "libresong_backup.json";

export function normalizeConfig({ url, username, password }) {
  let endpoint;
  try { endpoint = new URL(url.trim()); }
  catch { throw new Error("Enter a valid WebDAV folder URL."); }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if (endpoint.protocol !== "https:" && !(loopback && endpoint.protocol === "http:")) {
    throw new Error("Use an HTTPS WebDAV folder URL.");
  }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("Use a folder URL without embedded credentials, query parameters, or a fragment.");
  }
  if (!username?.trim() || !password) throw new Error("Enter your WebDAV username and app password.");
  if (username.includes(":")) throw new Error("The WebDAV username cannot contain a colon.");
  endpoint.pathname = endpoint.pathname.replace(/\/*$/, "/");
  return { url: endpoint.href, username: username.trim(), password };
}

function auth(config) {
  const bytes = new TextEncoder().encode(`${config.username}:${config.password}`);
  return "Basic " + btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}

function httpError(status, method) {
  if (status === 401) return new Error("Invalid WebDAV username or app password (401).");
  if (status === 403) return new Error("The WebDAV server denied access. Check this account’s folder permissions (403).");
  if (status === 404) return new Error(method === "GET"
    ? "No LibreSong backup was found in this folder. Back up from your other device first."
    : "WebDAV folder not found. Create the folder on your server and check its URL (404).");
  if (status === 507) return new Error("The WebDAV server has insufficient storage (507).");
  return new Error(`WebDAV request failed (HTTP ${status}).`);
}

export function createWebDavClient({ fetchImpl = globalThis.fetch, timeoutMs = 60000 } = {}) {
  async function request(input, method, { file = false, body, consume } = {}) {
    const config = normalizeConfig(input);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = { Authorization: auth(config) };
      if (method === "PROPFIND") headers.Depth = "0";
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetchImpl(config.url + (file ? BACKUP_FILENAME : ""), {
        method, headers, body, signal: controller.signal,
        cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw httpError(response.status, method);
      if (consume) return await consume(response);
      await response.body?.cancel();
      return config;
    } catch (error) {
      if (controller.signal.aborted) throw new Error("WebDAV timed out. Check the server and try again.");
      if (error instanceof TypeError) throw new Error("Could not reach WebDAV. Check the URL, HTTPS certificate, and server CORS permissions for this app’s address. Use the final folder URL without redirects.");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    testConnection: (config) => request(config, "PROPFIND"),
    async upload(config, songs, setlists) {
      const body = JSON.stringify(createBackup(songs, setlists), null, 2);
      // Never publish a backup that this version cannot restore.
      parseBackup(body);
      await request(config, "PUT", { file: true, body });
    },
    download: (config) => request(config, "GET", {
      file: true,
      consume: async (response) => {
        if (Number(response.headers.get("content-length")) > MAX_BACKUP_BYTES) {
          await response.body?.cancel();
          throw new Error("Backup is larger than 150 MB.");
        }
        if (!response.body) throw new Error("The WebDAV backup is empty or not valid JSON.");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const chunks = [];
        let bytes = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > MAX_BACKUP_BYTES) throw new Error("Backup is larger than 150 MB.");
            chunks.push(decoder.decode(value, { stream: true }));
          }
          chunks.push(decoder.decode());
        } finally {
          await reader.cancel();
        }
        return parseBackup(chunks.join(""));
      },
    }),
  };
}
