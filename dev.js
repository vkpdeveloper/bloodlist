import app from "./api/index.ts";
const url = new URL(process.env.APP_URL);
const server = Bun.serve({
  hostname: url.hostname,
  port: Number(url.port),
  maxRequestBodySize: 2 * 1024 * 1024,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (/^\/(fonts\/)?[\w.-]+\.(css|js|woff2|webp|png)$/.test(path)) {
      const file = Bun.file("public" + path);
      if (await file.exists()) return new Response(file);
    }
    return app.fetch(request);
  },
});
console.log(server.url.href);
