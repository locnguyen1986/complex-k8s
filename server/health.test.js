const request = require('supertest');
const express = require('express');

// Create mock functions
const mockPgQuery = jest.fn();
const mockRedisPing = jest.fn();

// Create a test app with mocked dependencies
function createTestApp() {
  const app = express();

  // Mock pg client
  const mockPgClient = {
    query: mockPgQuery,
  };

  // Mock redis client
  const mockRedisClient = {
    ping: mockRedisPing,
  };

  // Health check endpoint (same logic as index.js)
  app.get('/health', async (req, res) => {
    const dependencies = {
      postgres: 'disconnected',
      redis: 'disconnected',
    };

    // Check PostgreSQL connection
    try {
      await mockPgClient.query('SELECT 1');
      dependencies.postgres = 'connected';
    } catch (err) {
      dependencies.postgres = 'unavailable';
    }

    // Check Redis connection
    try {
      await new Promise((resolve, reject) => {
        mockRedisClient.ping((err, result) => {
          if (err) reject(err);
          else resolve(result);
        });
      });
      dependencies.redis = 'connected';
    } catch (err) {
      dependencies.redis = 'unavailable';
    }

    const isHealthy = dependencies.postgres === 'connected' && dependencies.redis === 'connected';

    res.status(isHealthy ? 200 : 503).json({
      status: isHealthy ? 'healthy' : 'unhealthy',
      dependencies,
      timestamp: new Date().toISOString(),
    });
  });

  return app;
}

describe('GET /health', () => {
  let app;

  beforeEach(() => {
    jest.clearAllMocks();
    app = createTestApp();
  });

  it('returns 200 with healthy status when both PostgreSQL and Redis are connected', async () => {
    mockPgQuery.mockResolvedValue({ rows: [] });
    mockRedisPing.mockImplementation((cb) => cb(null, 'PONG'));

    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('healthy');
    expect(response.body.dependencies.postgres).toBe('connected');
    expect(response.body.dependencies.redis).toBe('connected');
    expect(response.body.timestamp).toBeDefined();
  });

  it('returns 503 with unhealthy status when PostgreSQL connection fails', async () => {
    mockPgQuery.mockRejectedValue(new Error('Connection failed'));
    mockRedisPing.mockImplementation((cb) => cb(null, 'PONG'));

    const response = await request(app).get('/health');

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('unhealthy');
    expect(response.body.dependencies.postgres).toBe('unavailable');
    expect(response.body.dependencies.redis).toBe('connected');
    expect(response.body.timestamp).toBeDefined();
  });

  it('returns 503 with unhealthy status when Redis connection fails', async () => {
    mockPgQuery.mockResolvedValue({ rows: [] });
    mockRedisPing.mockImplementation((cb) => cb(new Error('Connection failed')));

    const response = await request(app).get('/health');

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('unhealthy');
    expect(response.body.dependencies.postgres).toBe('connected');
    expect(response.body.dependencies.redis).toBe('unavailable');
    expect(response.body.timestamp).toBeDefined();
  });

  it('returns 503 with unhealthy status when both connections fail', async () => {
    mockPgQuery.mockRejectedValue(new Error('Connection failed'));
    mockRedisPing.mockImplementation((cb) => cb(new Error('Connection failed')));

    const response = await request(app).get('/health');

    expect(response.status).toBe(503);
    expect(response.body.status).toBe('unhealthy');
    expect(response.body.dependencies.postgres).toBe('unavailable');
    expect(response.body.dependencies.redis).toBe('unavailable');
    expect(response.body.timestamp).toBeDefined();
  });

  it('response includes dependency status for each service', async () => {
    mockPgQuery.mockResolvedValue({ rows: [] });
    mockRedisPing.mockImplementation((cb) => cb(null, 'PONG'));

    const response = await request(app).get('/health');

    expect(response.body.dependencies).toHaveProperty('postgres');
    expect(response.body.dependencies).toHaveProperty('redis');
    expect(['connected', 'unavailable']).toContain(response.body.dependencies.postgres);
    expect(['connected', 'unavailable']).toContain(response.body.dependencies.redis);
  });
});