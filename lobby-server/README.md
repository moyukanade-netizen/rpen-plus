# RPEN lobby server

Independent Node.js 24+ ESM HTTP/WebSocket backend. SQLite uses Node's built-in `node:sqlite` `DatabaseSync`. This server provides accounts, a permanent lobby, durable private/public rooms, chat, and member-only collaboration invitation messages. The actual collaboration service runs separately; this backend does not implement peer-to-peer collaboration or redeem native collaboration tokens.

## Local setup

```powershell
cd rpen-mod/lobby-server
npm ci
npm test
$env:PUBLIC_URL = 'http://127.0.0.1:4191'
$env:COLLAB_PUBLIC_URL = 'wss://collab.example.com/ws'
npm start
```

The default listener is `127.0.0.1:4191`; data lives in `./data/lobby.sqlite`. Guests can create rooms and chat without SMTP. Keep their returned token to restore their identity and joined rooms across restarts. Guest sessions expire after 7 days; account sessions after 30 days. Sessions use random bearer tokens; only SHA-256 digests are stored. Passwords use salted scrypt. SQLite files, backup copies, SMTP credentials, and invitation history must be protected as private server data.

## Configuration

| Variable | Meaning |
| --- | --- |
| `HOST`, `PORT` | Listener; defaults `127.0.0.1`, `4191` |
| `DATABASE_PATH` | SQLite file; default `./data/lobby.sqlite` |
| `PUBLIC_URL` | Public lobby HTTP(S) URL; its origin is allowed for browser requests |
| `CORS_ORIGINS` | Additional exact allowed origins, comma-separated; no wildcard matching |
| `TRUSTED_PROXIES` | Exact direct peer IP addresses allowed to reach the listener and supply X-Forwarded-For |
| `COLLAB_PUBLIC_URL` | Exact public `wss:` collaboration URL accepted in invitations; no credentials, query, or fragment |
| `SMTP_HOST` | SMTP server; required for account email delivery |
| `SMTP_PORT` | Default `587` |
| `SMTP_SECURE` | `true` for implicit TLS, usually port 465; default `false` |
| `SMTP_USER`, `SMTP_PASS` | Optional SMTP authentication |
| `SMTP_FROM` | Sender address; required for account email delivery |

Configure SMTP through deployment environment variables or a secret manager. No credentials are bundled. Missing SMTP returns HTTP 503 `SMTP_UNCONFIGURED`; delivery errors return sanitized HTTP 503 `SMTP_UNAVAILABLE`. Email codes are never returned by the API or logged. Tests inject mail delivery only when `NODE_ENV=test`.

Place an HTTPS reverse proxy in front of the loopback listener for production, with WebSocket upgrade support and a request size/time limit. Direct HTTP connections must be loopback or an exact `TRUSTED_PROXIES` peer. X-Forwarded-For is ignored for all other peers. The proxy must **replace**, rather than append to an untrusted incoming X-Forwarded-For header. Only explicitly configured origins plus `rpe://app` and `null` (the desktop mod origin) are allowed; origin is not authentication. Requests without Origin still require bearer authentication. CORS never allows credentials or arbitrary reflected origins. Do not log Authorization headers, request bodies, email codes, or invitation tokens at the proxy.

## HTTP contract

All paths begin `/api/v1`. JSON POST bodies require `Content-Type: application/json` and are capped at 16 KiB. Success: `{ "ok": true, "data": ... }`. Errors: `{ "ok": false, "error": { "code": "...", "message": "..." } }`. Internal errors never expose exception details. Authenticated routes require `Authorization: Bearer <token>`.

| Method and path | Body / result data |
| --- | --- |
| `POST /auth/guest` | `{nickname}` → `{token,user}` |
| `POST /auth/register` | `{email,password,nickname}` → `{verificationRequired:true}`; sends code, no token |
| `POST /auth/verify` | `{email,code}` → `{token,user}` |
| `POST /auth/login` | `{email,password}` → `{token,user}`; verified accounts only |
| `POST /auth/password/request` | `{email}` → `{sent:true}`; unknown addresses have the same successful response |
| `POST /auth/password/reset` | `{email,code,password}` → `{token,user}`; revokes every previous session |
| `POST /auth/logout` | `{}` and bearer token → `{loggedOut:true}`; revokes this session |
| `GET /rooms` | `{joined:[],public:[]}`; summaries `{id,name,ownerId,memberCount}` |
| `POST /rooms` | `{name,password?}` → room summary; creator joins automatically |
| `POST /rooms/:id/join` | `{password?}` → room summary |
| `POST /rooms/:id/leave` | `{}` → `{left:true}`; lobby cannot be left |
| `GET /rooms/:id/messages?before=123` | Array of up to 50 messages, oldest first; `before` is an exclusive numeric message ID |
| `POST /rooms/:id/messages` | `{text}` → message; 1–2000 characters of plain text |
| `POST /rooms/:id/invites` | `{server,room,token}` → message with typed `invite` |

`user` is `{id,nickname,guest}`. `message` is `{id,roomId,user,text,createdAt,invite?}`. IDs are strings; timestamps are Unix milliseconds. `invite` is `{id,server,room,token,expiresAt}` and expires in 10 minutes. The `server` input must exactly match `COLLAB_PUBLIC_URL`. Expired invitation fields are omitted from history; original sensitive data remains in SQLite until message retention deletes it. The native collaboration service must enforce invitation redemption, room authorization and token expiry independently. Treat all message text as text in clients, never HTML.

Private rooms are absent from `public`, and only current members can read history, send messages, or access invites. Room owner transfers to a remaining member when leaving; empty rooms are deleted. `lobby` exists permanently and every new session joins it. Membership persists alongside tokens.

Default quotas: 1000 total rooms including lobby, 200 members per joined room, 30 joined rooms per user, 1000 retained messages per room, 30-day message retention. Public-room discovery is capped at 1000. HTTP/WebSocket ingress is limited to 180 requests per minute per IP, authenticated operations to 120 per minute per user, and auth requests to 20 per minute per IP. Rate buckets cap at 10,000 entries and expire. Email codes expire after 10 minutes, allow five attempts, enforce a 60-second resend cooldown, and are consumed once. Passwords require 10–128 characters and nicknames 1–40.

## WebSocket contract

Connect to `/ws` with no query string, then send `{ "type":"auth", "token":"..." }` within 5 seconds. The server replies `{ "type":"ready" }`. Tokens in query parameters are rejected. Subsequent traffic is server events; send chat through HTTP.

- `{type:"message",message}` is sent only to authenticated current room members.
- `{type:"rooms"}` tells authenticated clients to refresh `GET /rooms` and carries no room secrets.
- Heartbeat ping/pong runs every 30 seconds. Revoked/expired sessions close. Maximum payload is 16 KiB; slow consumers close above a 64 KiB queue. Limits are 1000 total sockets, 20 per direct peer IP, and 5 per user.

## Tests

`npm test` runs local HTTP/WebSocket integration tests, with injected SMTP delivery and temporary SQLite files. Coverage includes two-client room isolation, private history, chat and invitation events, durable guest identity and memberships, verification/reset replay and attempts, logout and reset token revocation, expiry, origin checks, room/message quotas, and request limits. Tests never contact a real SMTP server. Node may print a built-in SQLite experimental warning depending on its version.
