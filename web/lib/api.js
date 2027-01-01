import { forgetAll, forgetGroup, lastAnswer, remember } from "@/lib/answers";
import { removeDraft } from "@/lib/draft";

const UNREACHABLE = "We could not reach Treatbee. Please try again.";

const running = new Map(); // path -> the GET request that is on its way
let changing = 0; // how many changes (POST, PATCH, DELETE) are on their way
let changesDone = 0; // goes up after every change
let waiting = []; // functions to call when no change is on its way any more

// Other tabs of this browser have their own memory, so we tell them about every change too.
// typeof: this file also runs on the server, and there are no tabs.
const otherTabs = typeof window !== "undefined" && window.BroadcastChannel
  ? new BroadcastChannel("treatbee")
  : null;
if (otherTabs) otherTabs.onmessage = afterChange;

// Call our API and read the JSON answer. The answer of a GET request is remembered (answers.js).
// Example: await api("/auth/code/send", { method: "POST", body: { email } })
export function api(path, { method = "GET", body } = {}) {
  return method === "GET" ? ask(path) : change(path, method, body);
}

// ---------- GET ----------

// Two parts of a page that ask for the same path at the same moment send one request.
function ask(path) {
  if (!running.has(path)) {
    const request = askServer(path).finally(() => {
      if (running.get(path) === request) running.delete(path);
    });
    running.set(path, request);
  }
  return running.get(path);
}

async function askServer(path) {
  const doneBefore = changesDone;
  let data;
  try {
    data = await send(path, "GET");
  } catch (problem) {
    if (problem.code === "NOT_SIGNED_IN") forgetAll();
    if (problem.code === "GROUP_NOT_FOUND") {
      // Deleted, or I am not in it any more: nothing of the group stays on this phone.
      forgetGroup(path);
      removeDraft(path.split("/")[2]); // "/groups/ID/link" -> "ID"
    }
    throw problem;
  }
  // We changed something while we waited, so this answer can be from before the change.
  // Never use it: take a newer answer, or ask again.
  if (doneBefore !== changesDone) return lastAnswer(path)?.data || ask(path);
  remember(path, data);
  return data;
}

// ---------- Changes ----------

// After a change every old answer can be wrong, also if the change failed: maybe only the answer
// of the server got lost. We forget before it too, so nobody sees old numbers while it is running.
async function change(path, method, body) {
  forgetAll();
  changing += 1;
  try {
    return await send(path, method, body);
  } finally {
    changing -= 1;
    afterChange();
    otherTabs?.postMessage("changed");
  }
}

function afterChange() {
  changesDone += 1;
  forgetAll();
  running.clear(); // these started before the change, so nobody new may wait for them
  if (changing > 0) return;
  const functions = waiting;
  waiting = [];
  functions.forEach((run) => run());
}

export const isChanging = () => changing > 0;

// Call `run` once, when no change is on its way any more.
export function whenChanged(run) {
  waiting.push(run);
}

// ---------- One request ----------

// status is the server's number, like 404. It is 0 if we could not reach the server.
function makeError(code, message, status) {
  return Object.assign(new Error(message), { code, status });
}

async function send(path, method, body) {
  let res;
  let data;

  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      // Not the cache of the browser: with it, Chrome lets a second request for the same path wait
      // until the first one is done. After saving, that would be a wait for an old answer.
      cache: "no-store",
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
