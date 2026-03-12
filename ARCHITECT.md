# ARCHITECT.md — System Architecture: Fibonacci Calculator

## Overview

This application is a **Fibonacci calculator** built to demonstrate a multi-service, production-grade architecture. A user submits an integer index via a React frontend; the system asynchronously computes the corresponding Fibonacci number and displays all previously seen indices alongside their computed results.

The computation is deliberately decoupled: an Express API accepts submissions and immediately returns a response, while a separate Node.js worker processes the calculation in the background. Results are stored in Redis and persisted in PostgreSQL so that history survives restarts.

Two deployment modes are supported:
- **Docker Compose** — for local development (services reachable at `localhost:9090`)
- **Kubernetes + cert-manager** — for production (TLS-terminated Ingress, persistent volume for Postgres)

---

## Architecture Diagram (Text)

```
                         ┌──────────────────────────────────────────┐
                         │                  Browser                  │
                         └───────────────────┬──────────────────────┘
                                             │ HTTP / WebSocket
                         ┌───────────────────▼──────────────────────┐
                         │           Nginx (port 80)                 │
                         │  /          → client:3000                 │
                         │  /api/*     → server-api:5000             │
                         │  /sockjs-node → client:3000 (WS)         │
                         └──────────┬────────────────┬──────────────┘
                                    │                │
               ┌────────────────────▼──┐    ┌────────▼─────────────┐
               │   React Client        │    │  Express API (5000)  │
               │   (client:3000)       │    │  (server-api:5000)   │
               └────────────────────┬──┘    └────────┬─────────────┘
                         polls      │                │ INSERT + hset + publish
                                    │       ┌────────┴──────────────┐
                                    │       │                       │
                          ┌─────────▼────┐  ▼                       ▼
                          │  PostgreSQL  │  Redis hash         Redis pub/sub
                          │  (values     │  (values key)       (insert channel)
                          │   table)     │                           │
                          └─────────────┘                   ┌───────▼──────────┐
                                                             │  Node.js Worker  │
                                                             │  fib(index)      │
                                                             │  → Redis hset    │
                                                             └──────────────────┘
```

---

## Technologies

| Technology | Role |
|---|---|
| **React** | Client-side UI; form submission and result polling |
| **Next.js (TypeScript scaffolding)** | `client/next-env.d.ts` present; TypeScript type declarations for Next.js |
| **Node.js + Express** | REST API server on port 5000 |
| **Node.js (worker)** | Background Fibonacci computation service |
| **Nginx** | Reverse proxy and single entry point (dev); routes `/api/*` and `/` |
| **PostgreSQL** | Persistent storage of all submitted indices (`values` table) |
| **Redis** | Dual-role: pub/sub message broker (`insert` channel) + result cache (`values` hash) |
| **Docker Compose** | Dev environment orchestration (all services, volumes, env vars) |
| **Kubernetes** | Production orchestration (Deployments, ClusterIP Services, PVC, Ingress) |
| **cert-manager** | Automatic TLS provisioning via Let's Encrypt `ClusterIssuer` and `Certificate` resources |

---

## Components

### `client/`
- **Technology**: React (with Next.js TypeScript scaffolding via `next-env.d.ts`)
- **Responsibility**: Renders the UI. Provides a form for the user to submit a Fibonacci index. Polls `GET /api/values/all` (Postgres) and `GET /api/values/current` (Redis) to display all previously seen indices and their computed values.

### `server/`
- **Technology**: Node.js + Express, listening on port 5000
- **Responsibility**: REST API with three routes:
  - `POST /values` — validates that the submitted index is ≤ 40 (returns HTTP 422 if exceeded), inserts the index into the Postgres `values` table, sets a `"Nothing yet!"` placeholder in the Redis `values` hash, and publishes the index to the Redis `insert` pub/sub channel.
  - `GET /values/all` — queries Postgres and returns all seen indices.
  - `GET /values/current` — reads the Redis `values` hash and returns all computed results.

### `worker/`
- **Technology**: Node.js
- **Responsibility**: Subscribes to the Redis `insert` pub/sub channel. When a message arrives, it computes `fib(index)` recursively and stores the result in the Redis `values` hash via `hset`. Holds no local state.

### `nginx/`
- **Technology**: Nginx
- **Responsibility**: Acts as the single entry point for all HTTP traffic on port 80. Three routing rules:
  - `/` → proxies to `client:3000`
  - `/api/*` → rewrites the path (strips `/api` prefix) and proxies to `server-api:5000`
  - `/sockjs-node` → proxies WebSocket connections to `client:3000` for Hot Module Replacement (HMR) during development

### `k8s/`
- **Technology**: Kubernetes manifests (YAML)
- **Responsibility**: Production deployment descriptors covering:
  - `Deployment` + `ClusterIP Service` for each of: `client`, `server`, `worker`, `postgres`, `redis`
  - `PersistentVolumeClaim` for Postgres data durability
  - `Ingress` resource (nginx ingress class) with path-based routing to `client-cluster-ip-service` and `server-cluster-ip-service`
  - `ClusterIssuer` and `Certificate` resources for automated TLS via Let's Encrypt (cert-manager)

---

## Data Flow

1. **User submits a Fibonacci index** via the React UI form.
2. **Client sends `POST /api/values`** to Nginx.
3. **Nginx rewrites the path** (strips `/api`) and proxies the request to Express at `server-api:5000`.
4. **Server validates** that `index ≤ 40`; if exceeded, returns HTTP 422. Otherwise:
   - Inserts the index into the Postgres `values` table.
   - Sets a `"Nothing yet!"` placeholder in the Redis `values` hash (`hset values <index> "Nothing yet!"`).
   - Publishes the index to the Redis `insert` pub/sub channel.
   - Returns `{ working: true }` to the client immediately.
5. **Worker** (subscribed to `insert`) receives the message, computes `fib(index)` via the recursive function, and stores the result in the Redis `values` hash (`hset values <index> <result>`).
6. **Client polls** `GET /api/values/all` (reads Postgres — all seen indices) and `GET /api/values/current` (reads Redis hash — computed results) and updates the UI to display them.

---

## Design Decisions

- **Redis dual-role**: Redis is used as both a pub/sub message broker (the `insert` channel triggers the worker) and as a result cache (the `values` hash stores computed Fibonacci numbers). This simplifies the stack by avoiding the need for a separate message queue service.

- **PostgreSQL for durability**: All submitted indices are written to Postgres so that the history of seen indices survives service restarts. Redis is treated as an ephemeral cache; Postgres is the source of truth for the index list.

- **Index cap at 40**: The recursive `fib()` function has O(2ⁿ) time complexity — no memoization. Capping the index at 40 prevents runaway CPU usage that would block the worker process for an unacceptably long time.

- **Nginx as single entry point (dev)**: During local development, Nginx is the sole port exposed to the host (`9090:80`). All routing (UI vs. API) is handled by a single `default.conf`, which simplifies browser CORS behaviour and local development.

- **Kubernetes Ingress + cert-manager (prod)**: In production, the Nginx-in-a-container proxy is replaced by a Kubernetes `Ingress` resource (using the nginx ingress controller). TLS is handled automatically by cert-manager's `ClusterIssuer` and `Certificate` resources, which provision certificates from Let's Encrypt.

- **Stateless worker**: The worker service holds no local state — all results go directly to Redis. This means multiple worker replicas can be run without coordination, enabling horizontal scaling.

- **Async decoupling**: The API server returns `{ working: true }` immediately after publishing to Redis, without waiting for the computation to complete. Long-running recursive Fibonacci computations happen entirely in the worker process and never block API response times.

---

## Directory Structure

```
client/             # React frontend application
server/             # Express REST API (port 5000)
worker/             # Node.js Fibonacci computation worker
nginx/              # Nginx reverse proxy config and Dockerfiles
k8s/                # Kubernetes manifests (deployments, services, ingress, TLS)
docker-compose.yml  # Dev environment orchestration
```
