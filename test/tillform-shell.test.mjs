import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { buildServer } from "../server.mjs";

test("new shell routes and local artwork do not change API not-found semantics", async () => {
  const server = buildServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    for (const path of ["/", "/create", "/safety"]) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /<title>Tillform/);
      assert.match(response.headers.get("content-security-policy"), /img-src 'self'/);
      assert.match(response.headers.get("content-security-policy"), /default-src 'none'/);
    }
    for (const path of ["/tillform-skyline.webp", "/tillform-skyline-mobile.webp", "/tillform-mark.svg"]) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type"), /^image\//);
      assert((await response.arrayBuffer()).byteLength > 200);
    }
    const missing = await fetch(base + "/unknown", { headers: { Accept: "text/html" } });
    assert.equal(missing.status, 404);
    assert.match(await missing.text(), /<title>Tillform/);
    const api = await fetch(base + "/api/unknown", { headers: { Accept: "text/html" } });
    assert.equal(api.status, 404);
    assert.deepEqual(await api.json(), { error: "Page not found." });
  } finally { await new Promise(resolve => server.close(resolve)); }
});
