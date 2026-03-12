# System Architecture

## 1. Overview

This project is a multi-service Fibonacci calculator. A user submits a numeric index via the web UI and the system asynchronously computes `fib(index)`, storing and returning the result. The application is composed of six services: a **client** (Next.js 14), a **server-api** (Express), a **worker** (Node.js), **nginx** (reverse proxy), **postgres** (relational storage), and **redis** (pub/sub messaging and result cache). Services communicate via HTTP (client ↔ server-api) and Redis pub/sub (server-api → worker), keeping computation decoupled from the API layer.

---

## 2. Architecture Diagram

```mermaid
graph TD
    Browser -->|HTTP| Nginx

    Nginx -->|/| Client["Client (Next.js :3000)"]
    Nginx -->|/sockjs-node| Client
    Nginx -->|/api/*| ServerAPI["Server API (Express :5000)"]

    Client -->|GET /values/current| ServerAPI
    Client -->|GET /values/all| ServerAPI

    ServerAPI -->|INSERT index| Postgres[(Postgres)]
    ServerAPI -->|PUBLISH 'insert'| Redis[(Redis)]

    Redis -->|SUBSCRIBE 'insert'| Worker["Worker (Node.js)"]
    Worker -->|HSET 'values' index result| Redis
```

---

## 3. Components

### **client/** — Next.js 14 (TypeScript, React 18)

- **Role:** Browser-facing UI. Lets users submit a Fibonacci index and displays results.
- **Key responsibilities:**
  - Renders a form for submitting an index (≤ 40).
  - Polls `GET /api/values/all` (Postgres) to list all submitted indices.
  - Polls `GET /api/values/current` (Redis hash) to display computed results.
  - Uses `axios` for HTTP requests.

### **server/** (server-api) — Node.js + Express, port 5000

- **Role:** REST API gateway. Validates input, persists indices, triggers async computation.
- **Key responsibilities:**
  - `GET /` — health check.
  - `GET /values/all` — queries Postgres for all submitted indices.
  - `GET /values/current` — reads Redis hash `values` for computed results.
  - `POST /values` — validates index ≤ 40, writes to Postgres, publishes to Redis `insert` channel, sets placeholder in Redis hash.
  - Dependencies: `pg`, `redis`, `cors`, `body-parser`.

### **worker/** — Node.js subscriber

- **Role:** Async computation engine. Decoupled from the API by Redis pub/sub.
- **Key responsibilities:**
  - Subscribes to Redis `insert` channel.
  - On each message, recursively computes `fib(index)`.
  - Stores the result in Redis hash `values` at key `index`.

### **nginx/** — Reverse proxy

- **Role:** Single entry point for all external traffic. Routes requests to the correct service.
- **Key responsibilities:**
  - Dev: listens on port `9090`; prod: port `80`.
  - Routes `/` and `/sockjs-node` (WebSocket) to `client:3000`.
  - Routes `/api/*` to `server-api:5000`, stripping the `/api` prefix.

### **postgres** — Relational database

- **Role:** Durable history store for submitted indices.
- **Key responsibilities:**
  - Stores all submitted indices in table `values`.
  - Enables queryable, persistent history independent of Redis state.

### **redis** — In-memory data store

- **Role:** Dual-purpose: async messaging and result cache.
- **Key responsibilities:**
  - **Pub/sub:** `insert` channel carries index values from server-api to worker.
  - **Hash cache:** `values` hash maps each index to its computed Fibonacci result for fast reads.

---

## 4. Technology Stack

| Technology | Version | Rationale |
|---|---|---|
| Next.js (TypeScript, React 18) | 14.x | SSR/static frontend with full type safety |
| Node.js + Express | 4.x | Lightweight, widely-used REST API layer |
| Redis | 2.x client | Low-latency pub/sub messaging and result caching |
| PostgreSQL | latest | Durable relational storage for submitted indices |
| Nginx | latest | Reverse proxy, request routing, WebSocket support |
| Docker Compose | 3 | Local development with hot-reload volume mounts |
| Kubernetes | - | Production orchestration with cert-manager TLS |

---

## 5. Data Flow

1. User enters a Fibonacci index (≤ 40) in the client UI and submits the form.
2. Client sends `POST /api/values` → Nginx receives the request, strips `/api` prefix, forwards `POST /values` to server-api.
3. Server-api validates that `index ≤ 40`; rejects the request with an error if not.
4. Server-api inserts the raw index into Postgres table `values`.
5. Server-api publishes the index to Redis pub/sub channel `insert` and writes a placeholder entry to Redis hash `values`.
6. Worker receives the `insert` message and recursively computes `fib(index)`.
7. Worker stores the result in Redis hash `values` at key `index`.
8. Client polls `GET /api/values/all` → Nginx → server-api → Postgres → returns all submitted indices.
9. Client polls `GET /api/values/current` → Nginx → server-api → Redis hash `values` → returns computed results.
10. UI renders the table of submitted indices alongside their computed Fibonacci values.

---

## 6. Architectural Patterns

- **Publisher/Subscriber** — Redis decouples the API from computation. The server publishes an index to the `insert` channel; the worker subscribes and computes independently. Neither service calls the other directly, enabling independent scaling and failure isolation.

- **Reverse Proxy** — Nginx provides a single, unified entry point for all external traffic. Clients interact with one host/port; internal service topology is hidden. Nginx also handles WebSocket upgrades for Next.js hot-module replacement in development.

- **Separation of Concerns** — Fibonacci computation is entirely offloaded to the worker service. The API server remains stateless and fast, focused solely on validation, persistence, and routing.

- **Dual-Store Pattern** — Redis serves as a low-latency cache for computed results (fast reads); PostgreSQL provides durable, queryable history of every submitted index (data integrity). Each store is used for what it does best.

---

## 7. Infrastructure

### Development (Docker Compose)

- **File:** `docker-compose.yml`
- All six services run as Docker containers on a shared network.
- Source directories (`./client`, `./server`, `./worker`) are volume-mounted into their containers, enabling hot reload without rebuilding images.
- Nginx is exposed externally on port `9090`; all other services are internal-only.
- The worker has no exposed port — it only communicates via Redis.

### Production (Kubernetes)

- **Manifests:** `k8s/`
- Each service has a **Deployment** and a **ClusterIP Service** for internal DNS-based routing.
- External traffic enters via an **Ingress** (`ingress-service.yaml`) routing `thelawyer.world` to the appropriate services.
- **TLS** is managed by cert-manager (Let's Encrypt) via `certificate.yaml` and `issuer.yaml`.
- **Postgres** uses a `PersistentVolumeClaim` (`database-persistent-volume-claim.yaml`) so database data survives pod restarts.
- The Postgres password is stored in a Kubernetes **Secret** (`pgpassword`), injected as an environment variable into server-api and postgres pods.
