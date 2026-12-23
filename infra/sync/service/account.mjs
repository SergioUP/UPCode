import * as NodeCrypto from "node:crypto";
import * as NodeUtil from "node:util";
import * as NodeFS from "node:fs";

const derive = (password, salt) =>
  NodeUtil.promisify(NodeCrypto.scrypt)(password, salt, 64, {
    N: 131072,
    r: 8,
    p: 1,
    maxmem: 192 * 1024 ** 2,
  });

export async function provision(password) {
  if (password.length < 14 || password.length > 256) throw Error("Use 14–256 characters.");
  const salt = NodeCrypto.randomBytes(16);
  const digest = await derive(password, salt);
  return salt.toString("hex") + "." + digest.toString("hex");
}

export function account(email, encoded) {
  if (!email?.includes("@") || !/^[a-f0-9]{32}\.[a-f0-9]{128}$/.test(encoded))
    throw Error("Configure SYNC_EMAIL and SYNC_PASSWORD_HASH.");
  const [salt, hash] = encoded.split(".").map((x) => Buffer.from(x, "hex"));
  let attempts = [];
  let busy = false;
  return async (input) => {
    attempts = attempts.filter((time) => Date.now() - time < 60000);
    if (busy || attempts.length >= 8) return 429;
    if (typeof input.password !== "string" || input.password.length > 256) return 401;
    busy = true;
    try {
      const match = NodeCrypto.timingSafeEqual(await derive(input.password, salt), hash);
      if (match && input.email?.trim().toLowerCase() === email.trim().toLowerCase()) return 200;
      attempts.push(Date.now());
      return 401;
    } finally {
      busy = false;
    }
  };
}

if (import.meta.main) {
  if (process.stdin.isTTY)
    throw Error("Pipe the password via stdin, without command-line arguments.");
  console.log(await provision(NodeFS.readFileSync(0, "utf8").replace(/\r?\n$/, "")));
}
