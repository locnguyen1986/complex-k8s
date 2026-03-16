const keys = require('./keys');

// Express App Setup
const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(bodyParser.json());

// Postgres Client Setup
const { Pool } = require('pg');
const pgClient = new Pool({
  user: keys.pgUser,
  host: keys.pgHost,
  database: keys.pgDatabase,
  password: keys.pgPassword,
  port: keys.pgPort,
});

pgClient.on('connect', () => {
  pgClient
    .query('CREATE TABLE values (number INT)')
    .catch((err) => console.log(err));
});

// Redis Client Setup
const redis = require('redis');
const redisClient = redis.createClient({
  host: keys.redisHost,
  port: keys.redisPort,
  retry_strategy: () => 1000,
});
const redisPublisher = redisClient.duplicate();

// Express route handlers

app.get('/', (req, res) => {
  res.send('Hi');
});

app.get('/values/all', async (req, res) => {
  const values = await pgClient.query('SELECT * from values');

  res.send(values.rows);
});

app.get('/values/current', async (req, res) => {
  redisClient.hgetall('values', (err, values) => {
    res.send(values);
  });
});

app.post('/values', async (req, res) => {
  const index = req.body.index;

  if (parseInt(index) > 40) {
    return res.status(422).send('Index too high');
  }

  redisClient.hset('values', index, 'Nothing yet!');
  redisPublisher.publish('insert', index);
  pgClient.query('INSERT INTO values(number) VALUES($1)', [index]);

  res.send({ working: true });
});

// Health check endpoint
app.get('/health', async (req, res) => {
  const dependencies = {
    postgres: 'disconnected',
    redis: 'disconnected',
  };

  // Check PostgreSQL connection
  try {
    await pgClient.query('SELECT 1');
    dependencies.postgres = 'connected';
  } catch (err) {
    dependencies.postgres = 'unavailable';
  }

  // Check Redis connection
  try {
    await new Promise((resolve, reject) => {
      redisClient.ping((err, result) => {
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

// Export app for testing
module.exports = app;

// Start server only when run directly
if (require.main === module) {
  app.listen(5000, (err) => {
    console.log('Listening');
  });
}
