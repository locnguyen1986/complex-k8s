# Implement /healthz endpoint (phase-1)

**Date**: 2026-03-16

## Task 1.1: Add GET /healthz endpoint to Express server and configure Kubernetes livenessProbe
**Status**: in_progress
**Summary**: Added a `GET /healthz` health check endpoint to the Express server and configured a Kubernetes `livenessProbe` to poll it. The endpoint is synchronous, dependency-free, and returns `{"status":"healthy"}` with HTTP 200.

**Files Changed**:
- k8s/server-deployment.yaml (+7, -1)
- server/index.js (+4, -0)
