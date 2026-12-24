// Small helpers shared by every route.

export const now = () => Date.now();

export async function readBody(ctx) {
  try {
    const body = await ctx.request.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    return {};
  }
}

/** A prepared, bound D1 statement. */
export const sql = (ctx, text, ...args) => ctx.db.prepare(text).bind(...args);

/** Trims, drops control characters and caps the length of user text. */
export function clean(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export const id = () => crypto.randomUUID();

/** A uniform random number in [0, 1) from the platform's secure source. */
export function secureRandom() {
  return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
}
