/** Sign-in names: short, lowercase, no spaces and no "@" (so they never look like an email). */
export const USERNAME_RULE = "A username is 3 to 30 letters, numbers, dots, dashes or underscores, with no spaces.";

export const cleanUsername = (value) => String(value || "").trim().toLowerCase();
export const isUsername = (value) => /^[a-z0-9._-]{3,30}$/.test(cleanUsername(value));

/** A free username made from an email or a name, for logins created without one. */
export async function freeUsername(client, from) {
  const base = String(from || "").split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 26) || "user";
  const padded = base.length < 3 ? `${base}user` : base;
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? padded : `${padded}${n}`;
    if (!(await client.user.findUnique({ where: { username: candidate }, select: { id: true } }))) return candidate;
  }
}
