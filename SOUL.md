# SOUL.md - Project Documentation

## Project Overview

### Mission

complex-k8s is a full-stack web application deployed on Kubernetes, providing a scalable and modular architecture for modern cloud-native development. The project aims to deliver a robust platform with separate client, server, and worker components orchestrated through Kubernetes.

### Goals

- [ ] Build a scalable microservices architecture
- [ ] Implement secure and efficient API communication
- [ ] Deploy automated background job processing
- [ ] Ensure high availability through Kubernetes orchestration

---

## Architecture Overview

```
                    ┌─────────────┐
                    │    nginx    │
                    │ (Reverse    │
                    │   Proxy)    │
                    └──────┬──────┘
                           │
            ┌──────────────┼──────────────┐
            │              │              │
            ▼              ▼              ▼
     ┌────────────┐ ┌────────────┐ ┌────────────┐
     │  Client    │ │  Server    │ │  Worker    │
     │ (Next.js/  │ │ (Express   │ │ (Background│
     │   React)   │ │   API)     │ │   Jobs)    │
     └─────┬──────┘ └─────┬──────┘ └─────┬──────┘
           │              │              │
           └──────────────┼──────────────┘
                          │
                    ┌─────┴─────┐
                    │  Storage  │
                    │───────────│
                    │ Postgres  │
                    │   Redis   │
                    └───────────┘
```

### Components

| Component | Technology | Description |
|-----------|------------|-------------|
| **Client** | Next.js 14 / React 18 | Frontend application with TypeScript, handles UI rendering and user interactions |
| **Server** | Node.js / Express | RESTful API server with PostgreSQL database and Redis caching |
| **Worker** | Node.js | Background job processor for async tasks |
| **nginx** | nginx | Reverse proxy for routing traffic and load balancing |
| **Kubernetes** | k8s | Container orchestration for deployment, scaling, and management |

### Infrastructure

| Service | Port | Description |
|---------|------|-------------|
| Client | 3000 | Next.js development server (port 3000) |
| Server | 5000 | Express API server |
| Worker | - | Background job processor |
| nginx | 80/443 | Reverse proxy and load balancer |
| PostgreSQL | 5432 | Primary database |
| Redis | 6379 | Caching and message queue |

---

## Tech Stack

### Client
- **Framework**: Next.js 14.2.0
- **UI Library**: React 18.3.0
- **Language**: TypeScript 5.4.0
- **HTTP Client**: Axios 1.7.0

### Server
- **Runtime**: Node.js
- **Framework**: Express 4.16.3
- **Database**: PostgreSQL (via pg 8.0.3)
- **Cache**: Redis 2.8.0
- **Middleware**: CORS 2.8.4, Body Parser

### Worker
- **Runtime**: Node.js
- **Queue**: Redis 2.8.0

### Infrastructure
- **Container Runtime**: Docker
- **Orchestration**: Kubernetes
- **Reverse Proxy**: nginx
- **TLS**: Cert-manager with Let's Encrypt

---

## Team

See [team.md](team.md) for team member details.

### Roles

- **Lead Engineer**: Technical leadership and architecture decisions
- **Product Manager**: Requirements and prioritization
- **Developer**: Implementation and code review

---

## Project Metadata

| Field | Value |
|-------|-------|
| Name | complex-k8s |
| Status | Active |
| Created | 2026-02-05 |
| Updated | 2026-03-12 |
| Version | 0.1.0 |

---

## Quick Links

- [project.md](./project.md) - Project configuration and goals
- [team.md](./team.md) - Team member information
- [README.md](./README.md) - Agent navigation guide
- [k8s/](./k8s/) - Kubernetes deployment configurations
- [client/](./client/) - Frontend application
- [server/](./server/) - API server
- [worker/](./worker/) - Background job processor
- [nginx/](./nginx/) - Reverse proxy configuration