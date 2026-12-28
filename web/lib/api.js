const UNREACHABLE = "We could not reach Treatbee. Please try again.";

// status is the server's number, like 404. It is 0 if we could not reach the server.
function makeError(code, message, status) {
  return Object.assign(new Error(message), { code, status });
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
    throw makeError("UNREACHABLE", UNREACHABLE, 0);
  }

  if (!res.ok) {
    const { code = "UNREACHABLE", message = UNREACHABLE } = data?.error || {};
    throw makeError(code, message, res.status);
  }
  return data;
}
