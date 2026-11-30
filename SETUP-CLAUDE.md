# Connect Claude to the dashboard

Your server exposes `POST /mcp` (a remote MCP endpoint) and `POST /api/claude-log`. Both need your PIN.

## A. Claude connector (Claude saves chats, reads lights/spend, controls lights)
1. Claude app -> Settings -> Connectors -> Add custom connector.
2. URL: `https://YOUR-RAILWAY-DOMAIN/mcp` (no port number).
3. Under advanced / request headers add: name `x-pin`, value your PIN. (If there is only a bearer-token field, put the PIN there; the server accepts both.)
4. In a chat, tap + -> Connectors and switch it on.
5. Add the `dashboard` skill (propose_skills card) so Claude knows when to use the tools.

Tools: `log_conversation`, `get_dashboard`, `set_light`, `update_car`, `list_cars`, `list_tasks`, `update_task`. To use the System page tasks, say "check my dashboard tasks". After an update, refresh the connector in Claude's settings so new tools show up.

## B. Action button Shortcut (Atajos)
1. Atajos -> + -> new shortcut.
2. Action "Dictar texto".
3. Action "Preguntar a Claude" (Ask Claude), prompt = Dictated Text.
4. Action "Obtener contenido de URL":
   - URL: `https://YOUR-RAILWAY-DOMAIN/api/claude-log`
   - Method: POST
   - Headers: `x-pin` = your PIN
   - Request body: JSON with `question` = Dictated Text, `answer` = Claude's response
5. Ajustes -> Botón de acción -> Atajo -> choose this shortcut.

Optional "session started" ping: add an earlier "Obtener contenido de URL" with the same URL and header and JSON `kind` = `start`.

Not verified yet: that the Ask Claude action returns its reply to the Shortcut. Test it first.
