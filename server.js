
import http from "node:http";

const PORT = process.env.PORT || 10000;
const AGNES_API_KEY = process.env.AGNES_API_KEY;
const MODEL = "agnes-video-2.5-flash";
const AGNES_BASE = "https://apihub.agnes-ai.com";

const ALLOWED_ORIGIN = "https://lumenix-ai-app-2026.pages.dev";

function send(res, status, data, origin) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": origin || ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  });

  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";

    req.on("data", chunk => {
      data += chunk;

      if (data.length > 1000000) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });

    req.on("end", () => {
      try {
        resolve(JSON.parse(data || "{}"));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });

    req.on("error", reject);
  });
}

async function readUpstream(response) {
  const text = await response.text();

  try {
    return JSON.parse(text);
  } catch {
    return {
      error: "Agnes returned a non-JSON response",
      upstreamStatus: response.status,
      details: text.slice(0, 1500)
    };
  }
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || "";

  if (origin && origin !== ALLOWED_ORIGIN) {
    return send(res, 403, { error: "Origin not allowed" }, ALLOWED_ORIGIN);
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin"
    });
    return res.end();
  }

  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === "GET" && url.pathname === "/health") {
    return send(res, 200, {
      app: "Lumenix Agnes Proxy",
      status: "Online",
      agnesKeyConfigured: Boolean(AGNES_API_KEY)
    }, ALLOWED_ORIGIN);
  }

  if (!AGNES_API_KEY) {
    return send(res, 500, {
      error: "AGNES_API_KEY is missing in Render environment"
    }, ALLOWED_ORIGIN);
  }

  try {
    if (req.method === "POST" && url.pathname === "/agnes/video/start") {
      const body = await readBody(req);

      const prompt = String(body.prompt || "").trim();
      const ratio = String(body.aspectRatio || "9:16");
      const seconds = Number(body.seconds || 5);

      if (!prompt) {
        return send(res, 400, { error: "Prompt is required" }, ALLOWED_ORIGIN);
      }

      if (!["9:16", "16:9", "1:1"].includes(ratio)) {
        return send(res, 400, { error: "Invalid aspect ratio" }, ALLOWED_ORIGIN);
      }

      if (!Number.isInteger(seconds) || seconds < 4 || seconds > 12) {
        return send(res, 400, { error: "Duration must be 4 to 12 seconds" }, ALLOWED_ORIGIN);
      }

      const response = await fetch(`${AGNES_BASE}/v1/videos`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${AGNES_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: MODEL,
          prompt,
          mode: "text",
          seconds: String(seconds),
          size: "720P",
          aspect_ratio: ratio,
          n: 1
        })
      });

      const result = await readUpstream(response);

      return send(res, response.status, result, ALLOWED_ORIGIN);
    }

    if (req.method === "GET" && url.pathname === "/agnes/video/job") {
      const videoId = url.searchParams.get("id");

      if (!videoId) {
        return send(res, 400, { error: "Video ID is required" }, ALLOWED_ORIGIN);
      }

      const endpoint = new URL(`${AGNES_BASE}/agnesapi`);
      endpoint.searchParams.set("video_id", videoId);
      endpoint.searchParams.set("model_name", MODEL);

      const response = await fetch(endpoint, {
        headers: {
          "Authorization": `Bearer ${AGNES_API_KEY}`
        }
      });

      const result = await readUpstream(response);

      return send(res, response.status, result, ALLOWED_ORIGIN);
    }

    return send(res, 404, { error: "Route not found" }, ALLOWED_ORIGIN);

  } catch (error) {
    return send(res, 500, {
      error: "Proxy request failed",
      details: String(error.message || error)
    }, ALLOWED_ORIGIN);
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Lumenix Agnes Proxy listening on ${PORT}`);
});
