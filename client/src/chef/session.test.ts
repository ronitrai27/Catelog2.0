/** Offline: only a token signed by the auth server's key is accepted. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { verifySessionToken } from "./session";

const ALGORITHM = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) };
const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

test("a signed token is accepted; forged, altered, expired and unsigned ones are not", async () => {
  const pair = await crypto.subtle.generateKey(ALGORITHM, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "k1" };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ keys: [jwk] })) as typeof fetch;
  try {
    const sign = async (claims: object, head: object = { alg: "RS256", kid: "k1" }) => {
      const data = `${b64(head)}.${b64(claims)}`;
      const signature = await crypto.subtle.sign(ALGORITHM, pair.privateKey, Buffer.from(data));
      return `${data}.${Buffer.from(signature).toString("base64url")}`;
    };
    const exp = Math.floor(Date.now() / 1000) + 600;
    const good = await sign({ sub: "u1", email: "a@b.co", emailVerified: true, exp });
    assert.deepEqual(await verifySessionToken(good), { userId: "u1", email: "a@b.co", emailVerified: true });

    const [head, , signature] = good.split(".");
    assert.equal(await verifySessionToken(`${head}.${b64({ sub: "someone-else", exp })}.${signature}`), null, "altered");
    assert.equal(await verifySessionToken(`${b64({ alg: "RS256", kid: "k1" })}.${b64({ sub: "u1", exp })}.${b64("made-up")}`), null, "forged");
    assert.equal(await verifySessionToken(`${b64({ alg: "none", kid: "k1" })}.${b64({ sub: "u1", exp })}.`), null, "unsigned");
    assert.equal(await verifySessionToken(await sign({ sub: "u1", exp: exp - 3600 })), null, "expired");
    assert.equal(await verifySessionToken("not-a-token"), null);
  } finally {
    globalThis.fetch = realFetch;
  }
});
