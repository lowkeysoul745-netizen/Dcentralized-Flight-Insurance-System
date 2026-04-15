const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 3000);
const ROOT = path.resolve(__dirname, "..");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

http
  .createServer((req, res) => {
    try {
      const urlPath = new URL(req.url, `http://${req.headers.host}`).pathname;
      const requestedPath = urlPath === "/" ? "/frontend/index.html" : urlPath;
      const safePath = path.normalize(requestedPath).replace(/^(\.\.[/\\])+/, "");
      const filePath = path.join(ROOT, safePath);

      if (!filePath.startsWith(ROOT)) {
        send(res, 403, "Forbidden");
        return;
      }

      fs.readFile(filePath, (error, data) => {
        if (error) {
          send(res, 404, `Not found: ${safePath}`);
          return;
        }

        const contentType =
          MIME_TYPES[path.extname(filePath).toLowerCase()] ||
          "application/octet-stream";

        res.writeHead(200, { "Content-Type": contentType });
        res.end(data);
      });
    } catch (error) {
      send(res, 500, error.message);
    }
  })
  .listen(PORT, () => {
    console.log(`Frontend available at http://127.0.0.1:${PORT}`);
  });

function send(res, statusCode, message) {
  res.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(message);
}
