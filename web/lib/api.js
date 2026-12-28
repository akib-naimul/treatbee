const UNREACHABLE = "We could not reach Treatbee. Please try again.";

function makeError(code, message) {
  return Object.assign(new Error(message), { code });
}

// Call our API and read the JSON answer.
// Example: await api("/auth/code/send", { method: "POST", body: { email } })
export async function api(path, { method = "GET", body } = {}) {
  let res;
  let data;

  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return null; // done, and there is nothing to read
    data = await res.json();
  } catch {
    // No connection, or the answer is not JSON (like an error page from the host).
    throw makeError("UNREACHABLE", UNREACHABLE);
  }

  if (!res.ok) {
    throw makeError(data?.error?.code || "UNREACHABLE", data?.error?.message || UNREACHABLE);
  }
  return data;
}
