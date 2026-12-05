package id.jammasjid.digital

import fi.iki.elonen.NanoHTTPD
import org.json.JSONObject

class MasjidRemoteServer(
    port: Int = 8081,
    private val pairingPin: String = "1234",
    private val onRemoteCommand: (action: String, payload: String) -> String = { action, payload ->
        "{\"ok\":true,\"action\":\"$action\",\"payload\":\"$payload\"}"
    }
) : NanoHTTPD(port) {

    override fun serve(session: IHTTPSession): Response {
        val uri = session.uri ?: "/"
        val method = session.method
        val params = session.parms ?: emptyMap()

        if (method == Method.OPTIONS) {
            return corsResponse(newFixedLengthResponse(Response.Status.OK, MIME_PLAINTEXT, ""))
        }

        return when {
            uri == "/" || uri == "/remot" || uri == "/remote" || uri == "/remot/" || uri == "/remote/" -> {
                corsResponse(newFixedLengthResponse(Response.Status.OK, "text/html; charset=utf-8", buildRemotePageHtml()))
            }

            uri == "/api/status" -> {
                val json = JSONObject().apply {
                    put("ok", true)
                    put("app", "Jam Masjid Digital")
                    put("package", "id.jammasjid.digital")
                    put("endpoint", "/remot")
                    put("pairingRequired", true)
                }
                corsResponse(newFixedLengthResponse(Response.Status.OK, "application/json; charset=utf-8", json.toString()))
            }

            uri == "/api/pair" || uri == "/pair" -> {
                val pin = params["pin"]?.trim() ?: ""
                if (pin == pairingPin) {
                    val json = JSONObject().apply {
                        put("ok", true)
                        put("paired", true)
                        put("message", "Pairing berhasil dengan TV Jam Masjid Digital")
                    }
                    corsResponse(newFixedLengthResponse(Response.Status.OK, "application/json; charset=utf-8", json.toString()))
                } else {
                    val json = JSONObject().apply {
                        put("ok", false)
                        put("paired", false)
                        put("message", "PIN pairing salah")
                    }
                    corsResponse(newFixedLengthResponse(Response.Status.UNAUTHORIZED, "application/json; charset=utf-8", json.toString()))
                }
            }

            uri.startsWith("/api/command") || uri == "/command" -> {
                val pin = params["pin"]?.trim() ?: ""
                if (pin != pairingPin) {
                    return corsResponse(
                        newFixedLengthResponse(
                            Response.Status.UNAUTHORIZED,
                            "application/json; charset=utf-8",
                            "{\"ok\":false,\"message\":\"PIN tidak valid\"}"
                        )
                    )
                }
                val action = params["action"] ?: "ping"
                val value = params["value"] ?: ""
                val resultJson = onRemoteCommand(action, value)
                corsResponse(newFixedLengthResponse(Response.Status.OK, "application/json; charset=utf-8", resultJson))
            }

            else -> {
                val json = JSONObject().apply {
                    put("ok", false)
                    put("message", "Endpoint tidak ditemukan: $uri. Gunakan /remot atau /api/pair")
                }
                corsResponse(newFixedLengthResponse(Response.Status.NOT_FOUND, "application/json; charset=utf-8", json.toString()))
            }
        }
    }

    private fun corsResponse(response: Response): Response {
        response.addHeader("Access-Control-Allow-Origin", "*")
        response.addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        response.addHeader("Access-Control-Allow-Headers", "Content-Type")
        return response
    }

    private fun buildRemotePageHtml(): String = """
        <!doctype html>
        <html lang="id">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Remote Pairing Smart Masjid</title>
          <style>
            body { font-family: sans-serif; background: #0b192c; color: #f8fafc; padding: 20px; }
            .card { background: #13294b; border-radius: 12px; padding: 16px; margin-bottom: 14px; }
            input, button { width: 100%; padding: 10px; margin-top: 8px; border-radius: 8px; border: none; font-size: 15px; }
            button { background: #facc15; color: #0f172a; font-weight: bold; cursor: pointer; }
          </style>
        </head>
        <body>
          <div class="card">
            <h2>Remote Pairing Smart Masjid</h2>
            <p>Server TV aktif di endpoint <b>/remot</b> &amp; <b>/api/pair</b></p>
            <label>PIN Pairing</label>
            <input id="pin" value="1234" />
            <button onclick="pairNow()">Hubungkan &amp; Pairing</button>
            <pre id="out">Siap terhubung...</pre>
          </div>
          <script>
            async function pairNow() {
              const pin = encodeURIComponent(document.getElementById('pin').value.trim());
              const res = await fetch('/api/pair?pin=' + pin);
              const txt = await res.text();
              document.getElementById('out').textContent = txt;
            }
          </script>
        </body>
        </html>
    """.trimIndent()
}
