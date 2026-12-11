"use strict";

var http = require("node:http");
var fs = require("node:fs");
var path = require("node:path");

var MAX_BODY_BYTES = 1024 * 1024;

var MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon"
};

// ---------- HTTP Response & Body Helpers ----------

function sendJson(res, statusCode, payload) {
  var body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(body);
}

function sendText(res, statusCode, contentType, text) {
  res.writeHead(statusCode, {
    "Content-Type": contentType
  });
  res.end(text);
}

// Reads and parses a JSON request body up to 1 MB, rejecting invalid JSON with status 400.
function readJsonBody(req) {
  return new Promise(function (resolve, reject) {
    var chunks = [];
    var totalBytes = 0;
    var aborted = false;

    req.on("data", function (chunk) {
      if (aborted) {
        return;
      }
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        aborted = true;
        var sizeErr = new Error("Payload te groot (limiet is 1 MB)");
        sizeErr.statusCode = 400;
        req.destroy();
        reject(sizeErr);
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", function () {
      if (aborted) {
        return;
      }
      var raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        var emptyErr = new Error("Lege JSON-body");
        emptyErr.statusCode = 400;
        reject(emptyErr);
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        var parseErr = new Error("Ongeldige JSON-body");
        parseErr.statusCode = 400;
        reject(parseErr);
      }
    });

    req.on("error", function (err) {
      if (!aborted) {
        err.statusCode = 400;
        reject(err);
      }
    });
  });
}

// ---------- Static File Handler ----------

function serveStatic(req, res, staticRoot) {
  var rawPath = (req.url || "/").split("?")[0].split("#")[0];
  var decodedPath;

  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch (e) {
    sendJson(res, 400, { error: "Ongeldig URL-pad" });
    return;
  }

  if (decodedPath.indexOf("\0") !== -1 || decodedPath.indexOf("\\") !== -1) {
    sendJson(res, 403, { error: "Verboden pad" });
    return;
  }

  var segments = decodedPath.split("/");
  for (var i = 0; i < segments.length; i += 1) {
    if (segments[i] === "..") {
      sendJson(res, 403, { error: "Pad-traversal niet toegestaan" });
      return;
    }
  }

  var relPath = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  var targetPath = path.resolve(staticRoot, relPath);

  if (targetPath !== staticRoot && targetPath.indexOf(staticRoot + path.sep) !== 0) {
    sendJson(res, 403, { error: "Pad buiten werkmap" });
    return;
  }

  fs.stat(targetPath, function (statErr, stats) {
    if (statErr || !stats.isFile()) {
      sendText(res, 404, "text/plain; charset=utf-8", "Niet gevonden");
      return;
    }

    var ext = path.extname(targetPath).toLowerCase();
    var contentType = MIME_TYPES[ext] || "application/octet-stream";

    fs.readFile(targetPath, function (readErr, data) {
      if (readErr) {
        sendText(res, 500, "text/plain; charset=utf-8", "Leesfout");
        return;
      }
      res.writeHead(200, { "Content-Type": contentType });
      res.end(data);
    });
  });
}

// ---------- Server Factory ----------

// Creates the zero-dependency HTTP server wiring REST endpoints and static assets.
function createServer(options) {
  var opts = options || {};
  var staticRoot = path.resolve(opts.staticRoot || __dirname);
  var engine = opts.engine;

  if (!engine) {
    var apiEngineMod = require("./js/api-engine.js");
    engine = apiEngineMod.createApiEngine();
  }

  var server = http.createServer(async function (req, res) {
    var method = (req.method || "GET").toUpperCase();
    var urlObj;
    try {
      urlObj = new URL(req.url || "/", "http://127.0.0.1");
    } catch (e) {
      sendJson(res, 400, { error: "Ongeldige URL" });
      return;
    }

    var pathname = urlObj.pathname;

    if (pathname.indexOf("/api/") === 0) {
      if (method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        });
        res.end();
        return;
      }

      try {
        if (method === "GET" && pathname === "/api/events") {
          var q = urlObj.searchParams.get("q") || "";
          var theme = urlObj.searchParams.get("theme") || "all";
          var driver = urlObj.searchParams.get("driver") || "all";
          var period = urlObj.searchParams.get("period") || "all";
          sendJson(res, 200, engine.getEvents({ q: q, theme: theme, driver: driver, period: period }));
          return;
        }

        if (method === "GET" && pathname === "/api/dashboard") {
          sendJson(res, 200, engine.getDashboard());
          return;
        }

        if (method === "GET" && pathname === "/api/timeline") {
          sendJson(res, 200, engine.getTimeline());
          return;
        }

        if (method === "GET" && pathname === "/api/schema") {
          sendJson(res, 200, engine.getSchema());
          return;
        }

        if (method === "POST" && pathname === "/api/votes") {
          var voteBody = await readJsonBody(req);
          sendJson(res, 200, engine.postVote(voteBody));
          return;
        }

        if (method === "POST" && pathname === "/api/pipeline/classify") {
          var pipelineBody = await readJsonBody(req);
          var pipelineResult = await engine.classifyArticles(pipelineBody);
          sendJson(res, 200, pipelineResult);
          return;
        }

        if (method === "POST" && pathname === "/api/pipeline/reset") {
          sendJson(res, 200, engine.reset());
          return;
        }

        sendJson(res, 404, { error: "API-endpoint niet gevonden" });
        return;
      } catch (err) {
        var status = err && (err.statusCode || err.status) ? (err.statusCode || err.status) : 500;
        sendJson(res, status, { error: err && err.message ? err.message : "Interne serverfout" });
        return;
      }
    }

    if (method !== "GET" && method !== "HEAD") {
      sendText(res, 405, "text/plain; charset=utf-8", "Methode niet toegestaan");
      return;
    }

    serveStatic(req, res, staticRoot);
  });

  server.engine = engine;
  return server;
}

if (require.main === module) {
  var port = Number(process.env.PORT) || 3030;
  var server = createServer();
  server.listen(port, function () {
    console.log("p-doom.be API & UI server actief op http://localhost:" + port);
  });
}

module.exports = {
  createServer: createServer
};
