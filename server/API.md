# API Documentation

## Endpoints

### Health Check

**GET** `/health`

Performs health checks on PostgreSQL and Redis connections.

#### Response

```json
{
  "status": "healthy",
  "dependencies": {
    "postgres": "connected",
    "redis": "connected"
  },
  "timestamp": "2024-01-01T00:00:00.000Z"
}
```

#### Status Codes

| Code | Description |
|------|-------------|
| 200  | All dependencies are connected (healthy) |
| 503  | One or more dependencies are unavailable (unhealthy) |

#### Dependency Status Values

| Value       | Description                    |
|-------------|--------------------------------|
| `connected`   | Successfully connected         |
| `unavailable` | Connection failed or error     |
| `disconnected`| Initial state (before checks)  |

#### Example

```bash
curl http://localhost:5000/health
```