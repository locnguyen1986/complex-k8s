# Architecture

This repository implements a Fibonacci calculator as a multi-service web application. A React frontend (with an ongoing migration to Next.js/TypeScript) communicates with an Express API server, which persists submitted indices to PostgreSQL and publishes computation requests to Redis. A dedicated Node.js worker subscribes to Redis, computes Fibonacci values recursively, and caches results. Nginx acts as a reverse proxy, routing browser requests to the appropriate service in both development and production deployments.

## High-Level Overview

Five application services sit behind an Nginx reverse proxy:

```
Browser
  │
  ▼
Nginx (port 9090 dev / port 80 prod)
  ├── GET  /            → Client (React/Next.js, :3000)
  └── POST/GET /api/*   → Server (Express, :5000)
                              │
                    ┌─────────┴──────────┐
                    ▼                    ▼
              PostgreSQL (:5432)    Redis (:6379)
                                         │
                                         ▼
                                    Worker (Node.js)
                                  (pub/sub subscriber)
```

## Tech Stack

| Service    | Technology                              | Port         | Notes                                                                 |
|------------|-----------------------------------------|--------------|-----------------------------------------------------------------------|
| Client     | React (JS), Next.js/TS migration in progress | 3000    | Served via Nginx in production                                        |
| Server     | Node.js + Express                       | 5000         | Uses `pg` and `redis` npm packages                                    |
| Worker     | Node.js                                 | -            | Redis pub/sub subscriber; computes Fibonacci recursively              |
| Nginx      | nginx:alpine                            | 80 (dev), 9090 (docker-compose) | Reverse proxy; routes `/api/*` to server, `/` to client |
| PostgreSQL | postgres:latest                         | 5432         | Stores submitted indices in `values` table                            |
| Redis      | redis:latest                            | 6379         | Pub/sub broker and Fibonacci result cache                             |

## Data Flow

The full request lifecycle for a Fibonacci calculation:

1. User submits index N via the React UI.
2. Client POSTs to `/api/values` on the Express server.
3. Server inserts index N into the PostgreSQL `values` table.
4. Server publishes a message to the Redis `insert` channel.
5. Worker (subscribed to the `insert` channel) receives the message.
6. Worker computes `fib(N)` recursively and stores the result in the Redis hash under key `values`.
7. Client polls `GET /api/values/current` — server reads the Redis hash and returns all computed results.
8. Client polls `GET /api/values/all` — server reads the PostgreSQL `values` table and returns all submitted indices.

## Deployment

### Development

Start all services with:

```bash
docker-compose up
```

Each service has a `Dockerfile.dev` with bind-mount volumes for hot-reload. Nginx is exposed on port `9090` locally. The compose file is `docker-compose.yml` at the repository root.

### Production (Kubernetes)

Kubernetes manifests live in `/k8s/`. Apply them to a cluster with `kubectl apply -f k8s/`. CI/CD is handled by `.travis.yml`, which builds Docker images, runs tests, and invokes `deploy.sh` on commits to `master`.

| Manifest                              | Purpose                                                      |
|---------------------------------------|--------------------------------------------------------------|
| `client-deployment.yaml`              | Deploys the React/Next.js frontend                           |
| `client-cluster-ip-service.yaml`      | Internal ClusterIP service for the client                    |
| `server-deployment.yaml`              | Deploys the Express API server                               |
| `server-cluster-ip-service.yaml`      | Internal ClusterIP service for the server                    |
| `worker-deployment.yaml`              | Deploys the Node.js Fibonacci worker                         |
| `postgres-deployment.yaml`            | Deploys the PostgreSQL database                              |
| `postgres-cluster-ip-service.yaml`    | Internal ClusterIP service for PostgreSQL                    |
| `database-persistent-volume-claim.yaml` | PersistentVolumeClaim for PostgreSQL data                  |
| `redis-deployment.yaml`               | Deploys the Redis instance                                   |
| `redis-cluster-ip-service.yaml`       | Internal ClusterIP service for Redis                         |
| `ingress-service.yaml`                | Nginx ingress; routes `/api` to server and `/` to client     |
| `certificate.yaml`                    | TLS certificate configuration via cert-manager               |
| `issuer.yaml`                         | Let's Encrypt certificate issuer                             |
