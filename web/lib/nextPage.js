import { api } from "@/lib/api";

const WAIT_AT_MOST = 4000;

// Get the data of the next page while the button still says "Saving...". The data is remembered,
// so the next page opens complete. Use it only after the server said that the change is saved.
// If this fails or takes too long, we go on: the next page loads its data by itself.
export function prepareData(...paths) {
  const answers = Promise.all(paths.map((path) => api(path))).catch(() => {});
  const tooLong = new Promise((resolve) => setTimeout(resolve, WAIT_AT_MOST));
  return Promise.race([answers, tooLong]);
}
