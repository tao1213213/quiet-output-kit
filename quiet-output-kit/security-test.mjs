import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { readLimitedResponse, resolveRedirect, validateUrlPolicy } from "./server.mjs";

async function blocked(url, options, pattern) {
  await assert.rejects(() => validateUrlPolicy(url, options), pattern);
  console.log("PASS blocked: " + url);
}

await blocked("file:///etc/passwd", undefined, /BLOCKED_URL/);
await blocked("ftp://example.com/file", undefined, /BLOCKED_URL/);
await blocked("http://127.0.0.1:8080/", undefined, /BLOCKED_ADDRESS/);
await blocked("http://10.0.0.1/", undefined, /BLOCKED_ADDRESS/);
await blocked("http://172.16.0.1/", undefined, /BLOCKED_ADDRESS/);
await blocked("http://192.168.1.1/", undefined, /BLOCKED_ADDRESS/);
await blocked("http://169.254.169.254/latest/meta-data/", undefined, /BLOCKED_(HOST|ADDRESS)/);
await blocked("http://100.100.100.200/latest/meta-data/", undefined, /BLOCKED_(HOST|ADDRESS)/);
await blocked("http://metadata.google.internal/computeMetadata/v1/", undefined, /BLOCKED_HOST/);
await blocked("http://[::1]/", undefined, /BLOCKED_ADDRESS/);
await blocked("http://[fd00:ec2::254]/", undefined, /BLOCKED_(HOST|ADDRESS)/);
await blocked("https://github.com/", { allowHosts: ["example.com"] }, /BLOCKED_HOST/);
await blocked("https://github.com/", { denyHosts: ["github.com"] }, /BLOCKED_HOST/);
await blocked("https://sub.example.com/", { denyHosts: [".example.com"] }, /BLOCKED_HOST/);

const allowed = await validateUrlPolicy("https://8.8.8.8/", { allowHosts: ["8.8.8.8"] });
assert.equal(allowed.protocol, "https:");
console.log("PASS allowed public address with allowHosts");

const redirect = resolveRedirect(new URL("http://example.com/start"), "/next");
assert.equal(redirect.href, "http://example.com/next");
console.log("PASS relative redirect resolution");
assert.throws(() => resolveRedirect(new URL("https://example.com/start"), "http://example.com/next"), /REDIRECT_DOWNGRADE/);
console.log("PASS HTTPS downgrade redirect blocked");
await blocked("http://127.0.0.1/after-redirect", undefined, /BLOCKED_ADDRESS/);
console.log("PASS redirect target revalidated against private address");

const tooLarge = Readable.from([Buffer.alloc(2048)]);
tooLarge.headers = { "content-length": "2048" };
await assert.rejects(() => readLimitedResponse(tooLarge, 1024), /RESPONSE_TOO_LARGE/);
console.log("PASS oversized response rejected");

const exact = Readable.from([Buffer.from("ok")]);
exact.headers = {};
const body = await readLimitedResponse(exact, 2);
assert.equal(body.toString(), "ok");
console.log("PASS response at exact byte limit accepted");

console.log("SECURITY TEST OK: protocol, host lists, private/link-local/metadata, redirects, size limit");
