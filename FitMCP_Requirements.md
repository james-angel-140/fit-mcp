# FitMCP
## AI-Powered Fitness Tracking MCP Server
### Requirements & Implementation Design

| | |
|---|---|
| **Version** | 0.2 — Revised MVP |
| **Date** | April 2026 |
| **Status** | In Design |
| **Author** | James |

---

## 1. Project Overview

FitMCP is a centralised, AI-native fitness tracking server exposed as an MCP (Model Context Protocol) tool. It gives any AI agent — Claude, Cursor, or any MCP-compatible client — a standard set of tools to read and write structured fitness data on behalf of a user, with full authentication and per-user data isolation.

The system is fully goal-agnostic. Whether a user wants to train for Hyrox, improve their cycling FTP, lose weight, or simply eat better, FitMCP provides the plumbing. The AI agent provides the coaching intelligence on top.

> **WHY:** Most fitness apps lock intelligence into a fixed product with a fixed data model. FitMCP inverts this — the data layer is open, user-defined, and AI-accessible. Any user can track any metric they care about. The coaching layer can be as smart or as personalised as the AI agent using it.

### 1.1 Core Design Principle

**The server is a dumb data layer + signal detector. The AI is the intelligence.**

The server is responsible for:
- Storing and retrieving user-defined data
- Detecting patterns in raw data (gaps, plateaus, frequency changes, potential PRs)
- Returning structured signals that the AI can act on

The AI is responsible for:
- Coaching decisions and recommendations
- Computing fitness scores using user-defined scoring config returned by the server
- Interpreting signals and deciding what to do with them
- Generating training recommendations and plans

This separation means scoring logic, coaching heuristics, and recommendation engines all live in the AI — not in custom server-side code. Any AI client gets the same quality of intelligence.

### 1.2 Goals

- Provide a small, well-defined set of MCP tools for logging and retrieving fitness data
- Support fully user-defined tracking categories and data structures — no fixed schema imposed
- Support fully user-defined scoring systems — users define the metrics, weights, and floors/ceilings; AI computes the scores
- Be accessible from any device through a hosted, authenticated API
- Require minimal setup from end users: conversational onboarding, no forms or dashboards
- Be cheap or free to run at MVP scale, with a clear path to production hosting

### 1.3 Non-Goals (MVP)

- No native mobile app — users interact via AI chat clients that support MCP
- No data visualisation dashboard in v1
- No social or sharing features
- No real-time wearable sync (Garmin, Whoop, etc.) — manual logging only initially
- No events or competitions tracking — out of scope for MVP
- No server-side score computation — scoring config is stored, but AI does the maths
- No automated training program generation — future scope (Phase 3)

---

## 2. Requirements

### 2.1 Functional Requirements

**FR-1: User Authentication**
- Users must authenticate before accessing any tool
- Authentication uses JWT tokens issued on login
- Tokens are passed as a Bearer header on every MCP tool call
- Tokens expire after 30 days; refresh tokens extend sessions silently

**FR-2: User Onboarding**
- First-time users are onboarded entirely through AI conversation — no web signup form
- The AI calls `create_profile` which scaffolds the user's data store
- Onboarding captures: name, tracking categories, scoring config, and any baseline metrics
- Profile creation returns a user token the client stores for future sessions

**FR-3: Fully User-Defined Data Structures**
- Each user defines their own tracking categories during onboarding
- Categories have a broad type: `workout | metric | nutrition | note`
- Within each category, users define their own fields — the server stores and returns whatever shape the user provides
- No fixed schema is enforced on entry data beyond: `id`, `categoryId`, `date`, `createdAt`, and a free-form `data{}` object
- Users can add new categories at any time via the AI calling `update_profile`

**FR-4: User-Defined Scoring System**
- Users define their own composite fitness score during onboarding
- Scoring config is stored as structured JSON in the user's profile
- Config specifies: score categories, weights per category, metrics per category, and normalisation parameters (floor, ceiling, direction)
- The server stores and returns this config — it never computes scores itself
- The AI reads the config via `get_profile`, pulls relevant history via `get_history`, and computes the score
- Users can update their scoring config at any time via `update_profile`

**Scoring Config Schema:**
```json
{
  "scoreConfig": {
    "categories": [
      {
        "name": "Cardio",
        "weight": 0.35,
        "metrics": [
          {
            "field": "vo2_max",
            "sourceCategory": "stats",
            "floor": 35,
            "ceiling": 60,
            "direction": "higher_better"
          },
          {
            "field": "resting_hr",
            "sourceCategory": "stats",
            "floor": 38,
            "ceiling": 80,
            "direction": "lower_better"
          }
        ]
      },
      {
        "name": "Consistency",
        "weight": 0.20,
        "metrics": [
          {
            "field": "sessions_per_week",
            "sourceCategory": "workouts",
            "floor": 0,
            "ceiling": 5,
            "direction": "higher_better"
          }
        ]
      }
    ]
  }
}
```

**FR-5: Core Tool Operations**
- `log_entry` — save a new data point for a given category and date
- `get_history` — retrieve past entries, filterable by category, date range, or limit
- `get_summary` — return aggregated stats and coaching signals for a given period
- `set_goal` — define or update a goal with a target value and deadline
- `get_profile` — retrieve the user's full profile: categories, scoring config, and active goals
- `update_profile` — modify categories, scoring config, or preferences
- `delete_entry` — remove a specific log entry by ID

**FR-6: Coaching Signals**
- `get_summary` returns a structured `signals[]` array alongside aggregated stats
- Signals are computed by the server from raw data patterns — no AI judgement required to detect them
- The AI receives signals and decides how to present or act on them
- Signal types (MVP):

| Signal Type | Trigger Condition |
|---|---|
| `logging_gap` | A category has not had a new entry in N days (threshold configurable per category) |
| `frequency_drop` | Session count in current period is down >25% vs previous period |
| `plateau` | A tracked numeric field has not improved across the last N entries |
| `potential_pr` | A new entry value exceeds the stored best for that field in that category |
| `goal_at_risk` | A goal's deadline is within 14 days and current progress is below 70% of target |

**FR-7: Security & Privacy**
- All data is isolated per user — no cross-user data access is possible
- All API traffic is over HTTPS
- Passwords are hashed with bcrypt; plaintext is never stored
- Sensitive fields are stored but never written to server logs

### 2.2 Non-Functional Requirements

| Requirement | Target |
|---|---|
| Performance | Tool calls must respond within 500ms under normal load |
| Availability | 99% uptime target for MVP; Railway restarts handle crashes automatically |
| Scalability | JSON file store supports up to ~500 users; Postgres migration triggered beyond that |
| Portability | MCP tool interface must not change when switching storage backends |
| Observability | Structured logs for every tool call (tool name, user ID, duration, success/fail) |

---

## 3. System Architecture

### 3.1 Core Design

```
AI Client (Claude, Cursor, etc.)
        │
        │  MCP tool calls (Bearer token)
        ▼
┌─────────────────────────────────┐
│         Express.js Server        │
│                                  │
│  ┌──────────────────────────┐   │
│  │   MCP Transport Layer     │   │  — Validates JWT, routes to handlers
│  └──────────────────────────┘   │
│  ┌──────────────────────────┐   │
│  │   Business Logic Layer    │   │  — Tool handlers, signal detection
│  └──────────────────────────┘   │
│  ┌──────────────────────────┐   │
│  │   Storage Layer           │   │  — Per-user JSON files (MVP)
│  └──────────────────────────┘   │
└─────────────────────────────────┘
        │
        ▼
  /data/users/{userId}/
    ├── profile.json     ← categories, scoring config, goals
    └── entries.json     ← append-only log of all entries
```

The MCP transport and business logic are co-located in a single Express.js server for MVP simplicity.

### 3.2 Technology Stack

| Component | Choice |
|---|---|
| Runtime | Node.js 20 LTS |
| Framework | Express.js |
| MCP SDK | `@modelcontextprotocol/sdk` — official TypeScript SDK |
| Auth | JWT (`jsonwebtoken`) + bcrypt for password hashing |
| Storage (MVP) | Per-user JSON files on Railway persistent disk |
| Storage (v2) | SQLite via `better-sqlite3` |
| Storage (v3) | Postgres via Railway add-on |
| Hosting | Railway — persistent disk, HTTPS, auto-deploy from GitHub |
| Language | TypeScript throughout |

### 3.3 Hosting & Deployment

Railway is the recommended hosting platform for MVP:

1. Create a Railway account and connect the GitHub repo
2. Railway auto-detects Node.js and sets the start command
3. Add a persistent disk volume (mount at `/data`) — user JSON files live here
4. Set environment variables: `JWT_SECRET`, `NODE_ENV=production`
5. Railway provides a public HTTPS URL automatically
6. Push to `main` → Railway deploys automatically

---

## 4. MCP Tool Specification

### 4.1 Authentication Flow

All tools except `auth_login` and `auth_register` require a valid JWT in the `Authorization` header:

```json
{
  "mcpServers": {
    "fitmcp": {
      "url": "https://your-app.railway.app/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

### 4.2 Tool Reference

| Tool | Description | Key Parameters |
|---|---|---|
| `auth_register` | Create a new user account. Returns a JWT token. | `email`, `password`, `name` |
| `auth_login` | Log in and receive a JWT token. | `email`, `password` |
| `create_profile` | Scaffold a user's fitness profile: categories, scoring config, and baseline metrics. | `categories[]`, `scoreConfig{}`, `baseline_metrics{}` |
| `get_profile` | Return the full user profile including categories, scoring config, and active goals. | *(user from token)* |
| `update_profile` | Add or modify categories, scoring config, or goal weights. | `categories[]?`, `scoreConfig{}?` |
| `log_entry` | Save any data point for any category and date. | `categoryId`, `date`, `data{}` |
| `get_history` | Retrieve past entries with optional filters. | `categoryId?`, `from_date?`, `to_date?`, `limit?` |
| `get_summary` | Return aggregated stats + structured coaching signals. | `period: 'week'|'month'|'all'` |
| `set_goal` | Create or update a goal with a target value and deadline. | `categoryId`, `field`, `target`, `deadline` |
| `delete_entry` | Remove a specific log entry by ID. | `entry_id` |

### 4.3 get_summary Response Shape

```json
{
  "period": "week",
  "entryCount": 12,
  "byCategory": {
    "cat_001": { "count": 5, "lastEntry": "2026-04-08" }
  },
  "signals": [
    {
      "type": "potential_pr",
      "categoryId": "cat_002",
      "field": "ftp_watts",
      "newValue": 285,
      "previousBest": 271,
      "date": "2026-04-07"
    },
    {
      "type": "logging_gap",
      "categoryId": "cat_003",
      "daysSinceLast": 6,
      "categoryName": "Nutrition"
    },
    {
      "type": "goal_at_risk",
      "goalId": "goal_001",
      "field": "weekly_sessions",
      "target": 5,
      "currentProgress": 3,
      "daysRemaining": 10
    }
  ]
}
```

---

## 5. Data Model

### 5.1 User Profile

Stored at `/data/users/{userId}/profile.json`:

```json
{
  "id": "usr_abc123",
  "name": "James",
  "email": "james@example.com",
  "passwordHash": "...",
  "createdAt": "2026-04-10T09:00:00Z",
  "categories": [
    { "id": "cat_001", "name": "Strength Training", "type": "workout" },
    { "id": "cat_002", "name": "Cycling", "type": "workout" },
    { "id": "cat_003", "name": "Nutrition", "type": "nutrition" },
    { "id": "cat_004", "name": "Body Stats", "type": "metric" }
  ],
  "goals": [
    {
      "id": "goal_001",
      "categoryId": "cat_002",
      "field": "ftp_watts",
      "target": 300,
      "deadline": "2026-07-01"
    }
  ],
  "scoreConfig": {
    "categories": [
      {
        "name": "Cardio",
        "weight": 0.35,
        "metrics": [
          { "field": "vo2_max", "sourceCategory": "cat_004", "floor": 35, "ceiling": 60, "direction": "higher_better" },
          { "field": "resting_hr", "sourceCategory": "cat_004", "floor": 38, "ceiling": 80, "direction": "lower_better" }
        ]
      },
      {
        "name": "Consistency",
        "weight": 0.20,
        "metrics": [
          { "field": "sessions_per_week", "sourceCategory": "cat_001", "floor": 0, "ceiling": 5, "direction": "higher_better" }
        ]
      }
    ]
  }
}
```

### 5.2 Log Entry

Entries are stored in `/data/users/{userId}/entries.json` as an append-only array:

| Field | Description |
|---|---|
| `id` | UUID generated on creation |
| `categoryId` | References a category in the user's profile |
| `date` | ISO 8601 date string (`YYYY-MM-DD`) |
| `data` | Free-form key-value object — any shape the user defines |
| `createdAt` | Server timestamp |

**Example entries from two different users:**

```json
[
  {
    "id": "ent_001",
    "categoryId": "cat_001",
    "date": "2026-04-07",
    "data": {
      "exercises": [
        { "name": "Bench Press", "sets": [{ "reps": 5, "weight_kg": 80 }] }
      ],
      "duration_min": 55,
      "energy_rating": 4
    },
    "createdAt": "2026-04-07T18:30:00Z"
  },
  {
    "id": "ent_002",
    "categoryId": "cat_002",
    "date": "2026-04-06",
    "data": {
      "duration_min": 90,
      "distance_km": 35,
      "avg_power_watts": 210,
      "ftp_watts": 285
    },
    "createdAt": "2026-04-06T07:15:00Z"
  }
]
```

---

## 6. Onboarding Flow

Users are onboarded entirely through the AI — no web form or dashboard needed:

| Step | Action |
|---|---|
| 1 | AI calls `get_profile` — receives 404 (no profile exists) |
| 2 | AI asks: *"What do you want to track, and what does progress look like for you?"* |
| 3 | User describes their goals in natural language |
| 4 | AI proposes tracking categories and a scoring system based on what the user described |
| 5 | User confirms or adjusts |
| 6 | AI calls `create_profile` with the agreed categories and scoring config |
| 7 | Server creates the user's data store and returns confirmation |
| 8 | AI summarises the new profile and explains what it can now track |
| 9 | Every future session: AI calls `get_profile` on startup to load full context |

> **UX intent:** A user's first interaction with FitMCP should feel like talking to a personal trainer, not filling in a form. The AI gathers everything it needs conversationally, then calls `create_profile` once at the end.

---

## 7. Phased Roadmap

### Phase 1 — MVP (Weeks 1–4)
- Express.js server with MCP SDK integration
- JWT auth: register, login, token validation middleware
- JSON file storage on Railway persistent disk
- Core tools: `create_profile`, `get_profile`, `update_profile`, `log_entry`, `get_history`, `get_summary`, `set_goal`, `delete_entry`
- Coaching signals in `get_summary`: `logging_gap`, `frequency_drop`, `plateau`, `potential_pr`, `goal_at_risk`
- Conversational onboarding tested end-to-end with Claude desktop
- Deploy to Railway with HTTPS and persistent volume

### Phase 2 — Hardening (Weeks 5–8)
- Migrate storage from JSON files to SQLite (same interface, better concurrency)
- Add refresh token support for seamless mobile sessions
- Rate limiting per user to prevent abuse
- Structured JSON logging and error tracking
- Scoring config validation on `create_profile` and `update_profile`

### Phase 3 — Scale & Intelligence (Weeks 9–16)
- Postgres migration via Railway add-on
- MCP OAuth 2.0 support (when Claude mobile adds remote MCP auth)
- AI-generated training program suggestions stored and retrievable via MCP
- Wearable data import (Garmin Connect, Strava) via webhook
- Optional web dashboard for data visualisation

---

## 8. Risks & Mitigations

| Risk | Mitigation |
|---|---|
| MCP mobile auth not yet stable | Build as REST API first; MCP is a transport layer. Core logic unaffected. |
| JSON file storage is not concurrent-safe | Acceptable for MVP. SQLite migration in Phase 2 resolves this. |
| User data is sensitive (health metrics) | JWT auth, bcrypt passwords, HTTPS-only, no sensitive fields in server logs. |
| Scoring config set during onboarding may not reflect user intent | AI proposes config conversationally and confirms before calling `create_profile`. Config is always editable via `update_profile`. |
| Free-form `data{}` makes querying hard | Coaching signals operate on patterns (counts, gaps, field comparisons) not on arbitrary query shapes — this is intentional and keeps the server simple. |

---

## 9. Open Questions

- Should `potential_pr` signals track the best value per field per category automatically, or should the user explicitly designate which fields to track as bests?
- Do we want a simple web page for token retrieval so non-technical users can copy their JWT without editing config files?
- Should entries be truly append-only, or should editing be allowed (with an audit trail)?
- What is the data retention policy? Should old entries auto-archive after 12 months?
