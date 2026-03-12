# ARCHITECT.md

## Overview

This is a Fibonacci calculator demo app demonstrating containerized multi-service architecture. Users submit integer indices via a Next.js frontend; the system asynchronously computes Fibonacci numbers and displays the results. The app consists of six services: a **Next.js frontend**, an **Express API**, a **Redis pub/sub worker**, **PostgreSQL** for persistence, an **Nginx reverse proxy**, and is deployable to **Kubernetes** in production.

The purpose is to illustrate a real-world microservices pattern where the API layer decouples from computation via an event bus, with separate data stores for different concerns (relational persistence vs. in-memory caching).

## Tech Stack

- **Client**: Next.js 14, React 18, TypeScript, Axios
- **Server**: Node.js, Express 4, node-postgres (pg 8), redis npm client 2.x, cors, body-parser
- **Worker**: Node.js, redis npm client 2.x
- **Proxy**: Nginx
- **Data Stores**: PostgreSQL (persistent storage of submitted indices), Redis (pub/sub message bus + computed result cache)
- **Infrastructure**: Docker, docker-compose (local development), Kubernetes (production)

## Architecture Pattern

This app follows a **microservices** pattern with **event-driven async processing** via Redis pub/sub.

Services communicate through Redis channels rather than direct HTTP calls, making them loosely coupled. When a user submits an index, the API server publishes an `insert` event to Redis and returns immediately — it does not wait for the Fibonacci result. The worker service independently subscribes to the `insert` channel, performs the computation, and stores the result back in Redis.

Nginx acts as the single reverse proxy entry point, routing all inbound traffic to either the frontend or the API depending on the URL path. This means services do not need to know each other's addresses directly.

## Project Structure

```
/client        — Next.js 14 frontend application
/server        — Express REST API (port 5000)
/worker        — Redis subscriber + Fibonacci computation
/nginx         — Nginx reverse proxy configuration
/k8s           — Kubernetes manifests (13 files: deployments, ClusterIP services, ingress, PVC, cert-manager)
/docker-compose.yml  — Local development orchestration (6 services)
```

## Key Components

- **client**: React/Next.js UI. Users enter a Fibonacci index via a form. The UI displays submitted indices (fetched from Postgres via the API) and computed Fibonacci results (fetched from the Redis hash via the API) by polling both endpoints.

- **server-api** (`server/index.js`): Express server listening on port 5000. Endpoints:
  - `POST /values` — validates that the index is ≤ 40, inserts it into the Postgres `values` table, and publishes the index to the Redis `insert` channel.
  - `GET /values/all` — queries Postgres and returns all submitted indices.
  - `GET /values/current` — fetches the Redis hash `values` and returns all computed results.

- **worker** (`worker/index.js`): Subscribes to the Redis `insert` channel. On each message, computes `fib(n)` recursively (base case: `index < 2` returns `1`), then stores the result in the Redis hash `values` keyed by the index.

- **nginx**: Routes `/api/*` requests to `server-api:5000` (stripping the `/api` prefix), and routes all other requests (`/*`) to `client:3000`.

- **postgres**: Stores all submitted indices persistently in the `values` table. Used by server-api via the `pg` client pool.

- **redis**: Serves a dual role — as a **pub/sub message bus** (the `insert` channel for triggering computation) and as a **key-value result cache** (the `values` hash mapping index → Fibonacci result).

## Data Flow

1. User submits an integer index via the frontend form → `POST /api/values`
2. Nginx receives the request and proxies it to `server-api:5000` (rewriting the path to `/values`)
3. server-api validates the index (returns 422 if > 40), writes the index to the Postgres `values` table, then publishes the index to the Redis `insert` channel
4. worker (subscribed to `insert`) receives the index, computes `fib(index)` recursively, and stores the result in the Redis hash `values` at key = index
5. Frontend polls `GET /api/values/current` (reads Redis hash for computed results) and `GET /api/values/all` (reads Postgres for submitted indices history) to display updated data

## Design Decisions

- **Redis dual role (pub/sub + cache)**: Using Redis for both messaging and result storage minimizes infrastructure components and allows the API to respond immediately without waiting for computation. The API writes a placeholder (`"Nothing yet!"`) to the hash on submit, and the worker overwrites it with the real result asynchronously.

- **Index cap at 40**: The worker uses recursive Fibonacci with exponential time complexity (O(2^n)). Capping at 40 prevents the worker from hanging or timing out on prohibitively large inputs (fib(40) ≈ 165 million recursive calls).

- **Nginx single entry point**: All traffic flows through Nginx, eliminating cross-origin (CORS) issues between the frontend and API during both development and production. Clients only ever talk to one host/port.

- **Dedicated worker service**: Offloading Fibonacci computation to a separate process prevents blocking the API server's Node.js event loop. The API remains responsive for other requests while long computations run in the worker.

- **Kubernetes for production**: The `k8s/` directory contains 13 manifests including a `PersistentVolumeClaim` for Postgres data durability across pod restarts, and cert-manager integration (`certificate.yaml`, `issuer.yaml`) for automated TLS certificate provisioning.
