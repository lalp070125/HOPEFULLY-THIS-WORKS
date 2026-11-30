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

## Send dashboard tasks straight to Claude (System page)

Tasks you add on the System page can start a Claude session by themselves, and Claude's answer shows up under the task. It uses a Claude Code routine with an API trigger (runs on your plan; limit 30 runs per hour).

1. Open claude.ai/code/routines and create a routine. Turn on the dashboard connector for it.
2. Paste this as its instructions: "You work for Luis through his dashboard. Each run starts with one dashboard task. Use the dashboard connector tools: do the task, then call update_task with the task id, status done and a short note with the answer or what you did. If you need something from Luis, call update_task with status open and put your question in the note."
3. Edit the routine, add an **API** trigger, and tap **Generate token**. Copy the URL and the token (the token is shown once).
4. In Railway, add two variables: `ROUTINE_FIRE_URL` (the URL) and `ROUTINE_FIRE_TOKEN` (the token). Railway redeploys by itself.

The System page then says "Tasks go straight to Claude". If a send fails, the task shows the reason and a Retry button. A new token replaces the old one, so update `ROUTINE_FIRE_TOKEN` if you regenerate it.
