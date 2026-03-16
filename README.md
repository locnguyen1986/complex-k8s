# complex-k8s - Fibonacci Calculator

A distributed Fibonacci calculator application with Express API server, Next.js frontend, Redis worker for computation, nginx reverse proxy, and Kubernetes deployment support.

## Architecture

```
          ┌─────────────┐
          │    nginx    │ :9090
          │(reverse proxy)│
          └──────┬──────┘
                 │
      ┌──────────┴──────────┐
      │                     │
┌─────▼─────┐        ┌──────▼──────┐
│  client   │        │  server-api │
│ (Next.js) │        │  (Express)  │
│   :3000   │        │    :5000    │
└───────────┘        └──────┬──────┘
                            │
              ┌─────────────┴─────────────┐
              │                           │
       ┌──────▼──────┐            ┌───────▼───────┐
       │   worker    │            │   postgres    │
       │   (Redis)   │            │    :5432      │
       │   :6379     │            └───────────────┘
       └─────────────┘
```

## Directory Structure

```
/
├── client/              # Next.js frontend application
├── server/              # Express API server
├── worker/              # Redis worker for Fibonacci computation
├── nginx/               # nginx reverse proxy configuration
├── k8s/                 # Kubernetes deployment manifests
├── docker-compose.yml   # Docker Compose configuration
└── README.md
```

## Technologies

- **Express** - API server
- **Next.js** - Frontend framework
- **Redis** - Caching and message queue for worker communication
- **PostgreSQL** - Persistent storage for Fibonacci values
- **nginx** - Reverse proxy and load balancer
- **Docker** - Containerization
- **Kubernetes** - Container orchestration

## Services and Ports

| Service      | Port  | Description                          |
|--------------|-------|--------------------------------------|
| nginx        | 9090  | Reverse proxy (entry point)         |
| server-api   | 5000  | Express API server                  |
| client       | 3000  | Next.js frontend                    |
| redis        | 6379  | Redis cache and message queue       |
| postgres     | 5432  | PostgreSQL database                 |

## API Endpoints

| Method | Endpoint           | Description                              |
|--------|--------------------|------------------------------------------|
| GET    | `/`                | Health check                            |
| GET    | `/values/all`      | Get all Fibonacci values from PostgreSQL |
| GET    | `/values/current`  | Get current values from Redis           |
| POST   | `/values`          | Compute Fibonacci for index (max: 40)   |

### POST /values Request

```json
{
  "index": 10
}
```

**Response:**
```json
{
  "working": true
}
```

**Error:** Returns 422 if index > 40

## Local Development with Docker Compose

### Prerequisites

- Docker
- Docker Compose

### Setup

1. Clone the repository
2. Run Docker Compose:

```bash
docker-compose up --build
```

3. Access the application at `http://localhost:9090`

### Environment Variables

| Variable      | Default Value      | Description           |
|---------------|--------------------|-----------------------|
| REDIS_HOST    | redis              | Redis server hostname |
| REDIS_PORT    | 6379               | Redis server port     |
| PGHOST        | postgres           | PostgreSQL hostname   |
| PGPORT        | 5432               | PostgreSQL port       |
| PGUSER        | postgres_user      | PostgreSQL username   |
| PGPASSWORD    | postgres_password  | PostgreSQL password   |
| PGDATABASE    | postgres           | Database name         |

## Kubernetes Deployment

The `k8s/` directory contains Kubernetes manifests for deploying the application:

| File                               | Description                          |
|------------------------------------|--------------------------------------|
| `postgres-deployment.yaml`        | PostgreSQL deployment                |
| `postgres-cluster-ip-service.yaml`| PostgreSQL service                   |
| `redis-deployment.yaml`           | Redis deployment                     |
| `redis-cluster-ip-service.yaml`   | Redis service                        |
| `server-deployment.yaml`          | Express API server deployment        |
| `server-cluster-ip-service.yaml`  | API server service                   |
| `client-deployment.yaml`          | Next.js client deployment            |
| `client-cluster-ip-service.yaml`  | Client service                       |
| `worker-deployment.yaml`          | Redis worker deployment              |
| `ingress-service.yaml`            | Ingress configuration                |
| `certificate.yaml`                | TLS certificate                      |
| `issuer.yaml`                     | Certificate issuer                   |

### Deploy to Kubernetes

```bash
kubectl apply -f k8s/
```

## Application Flow

1. User submits a Fibonacci index via the Next.js frontend
2. Frontend sends POST request to `/values` endpoint
3. Express server stores the request in Redis and PostgreSQL
4. Redis worker subscribes to the `insert` channel
5. Worker computes the Fibonacci value and stores result in Redis
6. Frontend polls `/values/current` to display results

## License

MIT