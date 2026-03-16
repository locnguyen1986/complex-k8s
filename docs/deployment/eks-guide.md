# EKS Deployment Guide

> **Estimated time:** 60–90 minutes
> **Difficulty:** Intermediate (familiarity with Docker and basic Kubernetes concepts recommended)

---

## Table of Contents

1. [Overview](#1-overview)
2. [Prerequisites](#2-prerequisites)
3. [ECR Repository Setup](#3-ecr-repository-setup)
4. [EKS Cluster Creation](#4-eks-cluster-creation)
5. [Build and Push Docker Images](#5-build-and-push-docker-images)
6. [Update Kubernetes Manifests](#6-update-kubernetes-manifests)
7. [Secrets and ConfigMaps](#7-secrets-and-configmaps)
8. [Install nginx Ingress Controller](#8-install-nginx-ingress-controller)
9. [Install cert-manager (Optional TLS)](#9-install-cert-manager-optional-tls)
10. [Deploy the Application](#10-deploy-the-application)
11. [Verification Steps](#11-verification-steps)
12. [Troubleshooting](#12-troubleshooting)
13. [Cleanup](#13-cleanup)

---

## 1. Overview

This application is a multi-service web app composed of six components deployed on Kubernetes:

| Service      | Technology          | Port | Role                              |
|--------------|---------------------|------|-----------------------------------|
| `client`     | Next.js             | 3000 | Frontend web application          |
| `server`     | Node.js / Express   | 5000 | REST API backend                  |
| `worker`     | Node.js             | —    | Background job processor          |
| `nginx`      | nginx               | 80   | Reverse proxy (in-cluster router) |
| `postgres`   | PostgreSQL          | 5432 | Relational database               |
| `redis`      | Redis               | 6379 | Cache and job queue               |

### Request Flow

```
Internet
    │
    ▼
AWS Load Balancer (NLB/CLB)
    │
    ▼
nginx Ingress Controller (Kubernetes)
    │
    ├─── / (all paths)   ──────────► client pod  (port 3000)
    │
    └─── /api/ (API paths) ────────► server pod  (port 5000)
                                         │
                                         ├──► postgres pod (port 5432)
                                         └──► redis pod    (port 6379)

worker pod subscribes to Redis queue independently
```

All inter-service communication happens over Kubernetes ClusterIP services. The nginx ingress controller is the single entry point from the internet.

---

## 2. Prerequisites

### Required Tools

Install the following tools before proceeding:

- **AWS CLI v2** — [Install guide](https://docs.aws.amazon.com/cli/latest/userguide/install-cliv2.html)
  ```bash
  # Linux
  curl "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o "awscliv2.zip"
  unzip awscliv2.zip && sudo ./aws/install

  # macOS
  brew install awscli
  ```

- **eksctl** — [Install guide](https://eksctl.io/installation/)
  ```bash
  # Linux/macOS
  brew tap weaveworks/tap
  brew install weaveworks/tap/eksctl
  ```

- **kubectl** — [Install guide](https://kubernetes.io/docs/tasks/tools/)
  ```bash
  # Linux
  curl -LO "https://dl.k8s.io/release/$(curl -L -s https://dl.k8s.io/release/stable.txt)/bin/linux/amd64/kubectl"
  sudo install -o root -g root -m 0755 kubectl /usr/local/bin/kubectl

  # macOS
  brew install kubectl
  ```

- **Helm** — [Install guide](https://helm.sh/docs/intro/install/)
  ```bash
  brew install helm
  ```

- **Docker** — [Install guide](https://docs.docker.com/get-docker/)

- **git** — [Install guide](https://git-scm.com/downloads)

### IAM Requirements

Your AWS IAM user or role must have the following managed policies attached:

- `AmazonEKSFullAccess`
- `AmazonEC2ContainerRegistryFullAccess`
- `AmazonEC2FullAccess`
- `IAMFullAccess`

### Configure AWS CLI

Run the following and enter your credentials when prompted:

```bash
aws configure
```

```
AWS Access Key ID [None]: <YOUR_ACCESS_KEY_ID>
AWS Secret Access Key [None]: <YOUR_SECRET_ACCESS_KEY>
Default region name [None]: us-east-1
Default output format [None]: json
```

Verify the configuration:

```bash
aws sts get-caller-identity
```

---

## 3. ECR Repository Setup

### Set Shell Variables

Export these variables — they are reused throughout the guide:

```bash
AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
AWS_REGION=us-east-1
```

### Create ECR Repositories

Create one repository per Docker image:

```bash
aws ecr create-repository --repository-name docker-k8s-client --region $AWS_REGION
aws ecr create-repository --repository-name docker-k8s-server --region $AWS_REGION
aws ecr create-repository --repository-name docker-k8s-worker --region $AWS_REGION
aws ecr create-repository --repository-name docker-k8s-nginx  --region $AWS_REGION
```

### Authenticate Docker to ECR

```bash
aws ecr get-login-password --region $AWS_REGION | \
  docker login --username AWS --password-stdin \
  $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com
```

You should see `Login Succeeded` if authentication was successful.

> **Note:** ECR authentication tokens expire after 12 hours. Re-run this command if you get authentication errors later.

---

## 4. EKS Cluster Creation

### Create the Cluster

```bash
eksctl create cluster \
  --name docker-k8s-cluster \
  --region $AWS_REGION \
  --nodegroup-name standard-workers \
  --node-type t3.medium \
  --nodes 2 \
  --nodes-min 1 \
  --nodes-max 4 \
  --managed
```

This provisions a managed EKS cluster with auto-scaling node group. Cluster creation typically takes 15–20 minutes.

### Update kubeconfig

Once the cluster is ready, configure `kubectl` to connect to it:

```bash
aws eks update-kubeconfig --name docker-k8s-cluster --region $AWS_REGION
```

### Verify Cluster Connectivity

```bash
kubectl get nodes
```

Expected output (both nodes should be `Ready`):

```
NAME                          STATUS   ROLES    AGE   VERSION
ip-192-168-X-X.ec2.internal   Ready    <none>   2m    v1.28.x
ip-192-168-Y-Y.ec2.internal   Ready    <none>   2m    v1.28.x
```

---

## 5. Build and Push Docker Images

Make sure you are in the root of the repository and that `AWS_ACCOUNT_ID` and `AWS_REGION` are still set.

### Client (Next.js, port 3000)

```bash
docker build -t docker-k8s-client -f client/Dockerfile client/

docker tag docker-k8s-client:latest \
  $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/docker-k8s-client:latest

docker push \
  $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/docker-k8s-client:latest
```

### Server (Express API, port 5000)

```bash
docker build -t docker-k8s-server -f server/Dockerfile server/

docker tag docker-k8s-server:latest \
  $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/docker-k8s-server:latest

docker push \
  $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/docker-k8s-server:latest
```

### Worker (Node.js background processor)

```bash
docker build -t docker-k8s-worker -f worker/Dockerfile worker/

docker tag docker-k8s-worker:latest \
  $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/docker-k8s-worker:latest

docker push \
  $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/docker-k8s-worker:latest
```

### nginx (Reverse proxy)

```bash
docker build -t docker-k8s-nginx -f nginx/Dockerfile nginx/

docker tag docker-k8s-nginx:latest \
  $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/docker-k8s-nginx:latest

docker push \
  $AWS_ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com/docker-k8s-nginx:latest
```

---

## 6. Update Kubernetes Manifests

The existing deployment manifests in `k8s/` reference Docker Hub images under the `locnguyen1986` account:

| File                          | Current Image                          |
|-------------------------------|----------------------------------------|
| `k8s/client-deployment.yaml`  | `locnguyen1986/docker-k8s-client`      |
| `k8s/server-deployment.yaml`  | `locnguyen1986/docker-k8s-server`      |
| `k8s/worker-deployment.yaml`  | `locnguyen1986/docker-k8s-worker`      |

You must update these to point to your ECR repositories.

### Option A: sed (quick, in-place update)

```bash
sed -i 's|locnguyen1986/docker-k8s-client:latest|'$AWS_ACCOUNT_ID'.dkr.ecr.'$AWS_REGION'.amazonaws.com/docker-k8s-client:latest|' k8s/client-deployment.yaml
sed -i 's|locnguyen1986/docker-k8s-client|'$AWS_ACCOUNT_ID'.dkr.ecr.'$AWS_REGION'.amazonaws.com/docker-k8s-client:latest|' k8s/client-deployment.yaml

sed -i 's|locnguyen1986/docker-k8s-server:latest|'$AWS_ACCOUNT_ID'.dkr.ecr.'$AWS_REGION'.amazonaws.com/docker-k8s-server:latest|' k8s/server-deployment.yaml
sed -i 's|locnguyen1986/docker-k8s-server|'$AWS_ACCOUNT_ID'.dkr.ecr.'$AWS_REGION'.amazonaws.com/docker-k8s-server:latest|' k8s/server-deployment.yaml

sed -i 's|locnguyen1986/docker-k8s-worker:latest|'$AWS_ACCOUNT_ID'.dkr.ecr.'$AWS_REGION'.amazonaws.com/docker-k8s-worker:latest|' k8s/worker-deployment.yaml
sed -i 's|locnguyen1986/docker-k8s-worker|'$AWS_ACCOUNT_ID'.dkr.ecr.'$AWS_REGION'.amazonaws.com/docker-k8s-worker:latest|' k8s/worker-deployment.yaml
```

### Option B: Manual edit

Open each file and update the `image:` field. For example, `k8s/client-deployment.yaml` should look like:

```yaml
spec:
  containers:
    - name: client
      image: <AWS_ACCOUNT_ID>.dkr.ecr.<AWS_REGION>.amazonaws.com/docker-k8s-client:latest
      ports:
        - containerPort: 3000
```

And `k8s/server-deployment.yaml`:

```yaml
spec:
  containers:
    - name: server
      image: <AWS_ACCOUNT_ID>.dkr.ecr.<AWS_REGION>.amazonaws.com/docker-k8s-server:latest
      ports:
        - containerPort: 5000
```

And `k8s/worker-deployment.yaml`:

```yaml
spec:
  containers:
    - name: worker
      image: <AWS_ACCOUNT_ID>.dkr.ecr.<AWS_REGION>.amazonaws.com/docker-k8s-worker:latest
```

### Verify the change

```bash
grep "image:" k8s/client-deployment.yaml k8s/server-deployment.yaml k8s/worker-deployment.yaml
```

Each line should now show your ECR registry URI, not `locnguyen1986/...`.

---

## 7. Secrets and ConfigMaps

### Create the pgpassword Secret

The `server-deployment` and `postgres-deployment` both read `PGPASSWORD` from a Kubernetes Secret named `pgpassword`. Create it before deploying:

```bash
kubectl create secret generic pgpassword --from-literal=PGPASSWORD=<YOUR_STRONG_PASSWORD>
```

Replace `<YOUR_STRONG_PASSWORD>` with a secure password of your choosing.

Verify the secret was created:

```bash
kubectl get secret pgpassword
```

### Environment Variables Summary

| Variable       | Source                    | Used by              |
|----------------|---------------------------|----------------------|
| `PGPASSWORD`   | Secret `pgpassword`       | server, postgres     |
| `PGUSER`       | Hardcoded (`postgres`)    | server               |
| `PGHOST`       | Hardcoded (`postgres-cluster-ip-service`) | server |
| `PGPORT`       | Hardcoded (`5432`)        | server               |
| `PGDATABASE`   | Hardcoded (`postgres`)    | server               |
| `REDIS_HOST`   | Hardcoded (`redis-cluster-ip-service`) | server, worker |
| `REDIS_PORT`   | Hardcoded (`6379`)        | server, worker       |

The service names (`postgres-cluster-ip-service`, `redis-cluster-ip-service`) are the Kubernetes ClusterIP service names defined in `k8s/` — these act as DNS hostnames within the cluster.

---

## 8. Install nginx Ingress Controller

The ingress controller creates an AWS Network Load Balancer (NLB) that receives external traffic and routes it into the cluster.

```bash
helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx
helm repo update

helm install ingress-nginx ingress-nginx/ingress-nginx \
  --set controller.service.type=LoadBalancer
```

Wait for the controller to receive an external hostname:

```bash
kubectl get svc ingress-nginx-controller --watch
```

Once the `EXTERNAL-IP` column shows a hostname (it may take a few minutes), the load balancer is ready:

```
NAME                       TYPE           CLUSTER-IP      EXTERNAL-IP                       PORT(S)
ingress-nginx-controller   LoadBalancer   10.100.x.x      <hash>.elb.amazonaws.com   80:31234/TCP,443:31235/TCP
```

> **Note:** On EKS the external IP will be an AWS ELB/NLB DNS hostname, not an IP address.

---

## 9. Install cert-manager (Optional TLS)

Skip this section if you do not need HTTPS / TLS.

### Install cert-manager

```bash
helm repo add jetstack https://charts.jetstack.io
helm repo update

helm install cert-manager jetstack/cert-manager \
  --namespace cert-manager \
  --create-namespace \
  --set installCRDs=true
```

Wait for cert-manager pods to be running:

```bash
kubectl get pods -n cert-manager
```

### Apply Issuer and Certificate

```bash
kubectl apply -f k8s/issuer.yaml
kubectl apply -f k8s/certificate.yaml
```

The `issuer.yaml` creates a `ClusterIssuer` named `letsencrypt-prod` using Let's Encrypt ACME HTTP-01 challenge. The `certificate.yaml` requests a TLS certificate for `thelawyer.world` and `www.thelawyer.world`.

### Update Domain Name

> **Important:** `k8s/ingress-service.yaml` is hardcoded to `thelawyer.world`. Before applying, replace every occurrence with your own domain:

```bash
sed -i 's|thelawyer.world|<YOUR_DOMAIN>|g' k8s/ingress-service.yaml
sed -i 's|thelawyer.world|<YOUR_DOMAIN>|g' k8s/certificate.yaml
```

Also update the `email` field in `k8s/issuer.yaml` to your own email address (used by Let's Encrypt for expiry notifications).

### Configure DNS

Create a DNS **A record** (or **CNAME** if the load balancer gives a hostname) pointing your domain to the ingress controller's external IP/hostname:

```
<YOUR_DOMAIN>     CNAME   <hash>.elb.amazonaws.com
www.<YOUR_DOMAIN> CNAME   <hash>.elb.amazonaws.com
```

---

## 10. Deploy the Application

Apply all Kubernetes manifests in the `k8s/` directory:

```bash
kubectl apply -f k8s/
```

This applies all 13 manifest files and creates the following resources:

| File                                    | Resource(s) Created                              |
|-----------------------------------------|--------------------------------------------------|
| `client-deployment.yaml`                | Deployment `client-deployment` (3 replicas)      |
| `client-cluster-ip-service.yaml`        | Service `client-cluster-ip-service`              |
| `server-deployment.yaml`                | Deployment `server-deployment` (1 replica)       |
| `server-cluster-ip-service.yaml`        | Service `server-cluster-ip-service`              |
| `worker-deployment.yaml`                | Deployment `worker-deployment` (3 replicas)      |
| `postgres-deployment.yaml`              | Deployment `postgres-deployment` (1 replica)     |
| `postgres-cluster-ip-service.yaml`      | Service `postgres-cluster-ip-service`            |
| `redis-deployment.yaml`                 | Deployment `redis-deployment` (1 replica)        |
| `redis-cluster-ip-service.yaml`         | Service `redis-cluster-ip-service`               |
| `database-persistent-volume-claim.yaml` | PersistentVolumeClaim `database-persistent-volume-claim` (2Gi) |
| `ingress-service.yaml`                  | Ingress `ingress-service`                        |
| `issuer.yaml`                           | ClusterIssuer `letsencrypt-prod`                 |
| `certificate.yaml`                      | Certificate `k8s-the-lawyer-world-tls`           |

### Expected Output

```
deployment.apps/client-deployment created
service/client-cluster-ip-service created
deployment.apps/server-deployment created
service/server-cluster-ip-service created
deployment.apps/worker-deployment created
deployment.apps/postgres-deployment created
service/postgres-cluster-ip-service created
deployment.apps/redis-deployment created
service/redis-cluster-ip-service created
persistentvolumeclaim/database-persistent-volume-claim created
ingress.networking.k8s.io/ingress-service created
clusterissuer.cert-manager.io/letsencrypt-prod created
certificate.cert-manager.io/k8s-the-lawyer-world-tls created
```

---

## 11. Verification Steps

### Check Pod Status

```bash
kubectl get pods
```

All pods should reach `Running` status. Example output:

```
NAME                                   READY   STATUS    RESTARTS   AGE
client-deployment-7d4f8b9c5-abc12      1/1     Running   0          2m
client-deployment-7d4f8b9c5-def34      1/1     Running   0          2m
client-deployment-7d4f8b9c5-ghi56      1/1     Running   0          2m
server-deployment-6c8b7f9d4-jkl78      1/1     Running   0          2m
worker-deployment-5f6d8e9c3-mno90      1/1     Running   0          2m
worker-deployment-5f6d8e9c3-pqr12      1/1     Running   0          2m
worker-deployment-5f6d8e9c3-stu34      1/1     Running   0          2m
postgres-deployment-4e5d7f8b2-vwx56    1/1     Running   0          2m
redis-deployment-3d4c6e7a1-yza78       1/1     Running   0          2m
```

### Check Services

```bash
kubectl get services
```

All ClusterIP services should be listed. Example:

```
NAME                          TYPE        CLUSTER-IP       PORT(S)    AGE
client-cluster-ip-service     ClusterIP   10.100.10.10     3000/TCP   2m
server-cluster-ip-service     ClusterIP   10.100.20.20     5000/TCP   2m
postgres-cluster-ip-service   ClusterIP   10.100.30.30     5432/TCP   2m
redis-cluster-ip-service      ClusterIP   10.100.40.40     6379/TCP   2m
```

### Check Ingress

```bash
kubectl get ingress
```

The `ADDRESS` column should show your load balancer hostname once it is provisioned (may take a few minutes):

```
NAME              CLASS   HOSTS                          ADDRESS                         PORTS     AGE
ingress-service   nginx   thelawyer.world,...            <hash>.elb.amazonaws.com        80, 443   3m
```

### View Pod Logs

First, find the pod name:

```bash
kubectl get pods -l component=server
```

Then stream its logs:

```bash
kubectl logs <SERVER_POD_NAME>
kubectl logs -f <SERVER_POD_NAME>   # follow/tail mode
```

### Inspect Pod Events

Use `describe` to see events (helpful for diagnosing startup issues):

```bash
kubectl describe pod <POD_NAME>
```

### Get the External URL

```bash
kubectl get ingress ingress-service -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'
```

Or for a LoadBalancer service directly:

```bash
kubectl get svc ingress-nginx-controller -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'
```

---

## 12. Troubleshooting

### CrashLoopBackOff

**Symptom:** Pod repeatedly crashes and restarts; `kubectl get pods` shows `CrashLoopBackOff`.

**Diagnosis:**
```bash
kubectl logs <POD_NAME>
kubectl logs <POD_NAME> --previous   # logs from the previous (crashed) container
```

**Common causes:**
- Missing environment variables (especially `PGPASSWORD` secret not created before deploying)
- Database connection failure on startup — confirm `pgpassword` secret exists and Postgres pod is running
- Application bug — check logs for stack traces

---

### ImagePullBackOff

**Symptom:** Pod stays in `ImagePullBackOff` or `ErrImagePull` state.

**Diagnosis:**
```bash
kubectl describe pod <POD_NAME>
# Look for "Failed to pull image" in Events section
```

**Common causes:**
- ECR authentication token expired — re-run the Docker login command from [Section 3](#3-ecr-repository-setup)
- Wrong image URI in the deployment manifest — verify with `grep "image:" k8s/*-deployment.yaml`
- ECR repository does not exist — check with `aws ecr describe-repositories --region $AWS_REGION`
- Image was never pushed — confirm push succeeded with `aws ecr list-images --repository-name docker-k8s-client --region $AWS_REGION`

---

### PVC Pending

**Symptom:** `database-persistent-volume-claim` is stuck in `Pending` state; Postgres pod cannot start.

**Diagnosis:**
```bash
kubectl get pvc
kubectl describe pvc database-persistent-volume-claim
```

**Common causes:**
- EBS CSI driver not installed — required on EKS for dynamic EBS volume provisioning:
  ```bash
  eksctl create addon --name aws-ebs-csi-driver --cluster docker-k8s-cluster --region $AWS_REGION
  ```
- Wrong or missing StorageClass — the PVC uses the default StorageClass. Verify one exists:
  ```bash
  kubectl get storageclass
  ```
  If none is marked `(default)`, set one:
  ```bash
  kubectl patch storageclass gp2 -p '{"metadata": {"annotations":{"storageclass.kubernetes.io/is-default-class":"true"}}}'
  ```
- Insufficient IAM permissions for EBS volume creation — ensure the node IAM role has `AmazonEBSCSIDriverPolicy`

---

### Database Connection Errors

**Symptom:** Server pod crashes or returns 500 errors related to database connectivity.

**Diagnosis:**
```bash
kubectl logs <SERVER_POD_NAME>
# Look for: ECONNREFUSED, password authentication failed, role "postgres" does not exist
```

**Common causes:**
- `pgpassword` secret not created before deploying — create it then restart the deployment:
  ```bash
  kubectl create secret generic pgpassword --from-literal=PGPASSWORD=<YOUR_STRONG_PASSWORD>
  kubectl rollout restart deployment server-deployment
  kubectl rollout restart deployment postgres-deployment
  ```
- Service name mismatch — the server uses `postgres-cluster-ip-service` as the host. Verify:
  ```bash
  kubectl get svc postgres-cluster-ip-service
  ```
- Postgres pod not yet running — wait for it to be `Ready` before the server connects

---

### Ingress Not Getting an Address

**Symptom:** `kubectl get ingress` shows no `ADDRESS` after several minutes.

**Diagnosis:**
```bash
kubectl describe ingress ingress-service
kubectl get pods -n default | grep ingress-nginx
```

**Common causes:**
- nginx ingress controller not installed — follow [Section 8](#8-install-nginx-ingress-controller)
- Wrong `ingressClassName` — `k8s/ingress-service.yaml` uses the annotation `kubernetes.io/ingress.class: nginx`. If using newer Kubernetes (v1.22+) you may also need:
  ```yaml
  spec:
    ingressClassName: nginx
  ```
- Ingress controller pod in error state — check its logs:
  ```bash
  kubectl logs -n default -l app.kubernetes.io/name=ingress-nginx
  ```

---

## 13. Cleanup

Run these commands to delete all AWS resources and avoid ongoing charges.

### Delete the EKS Cluster

This removes all nodes, node groups, and associated EC2 resources:

```bash
eksctl delete cluster --name docker-k8s-cluster --region $AWS_REGION
```

> This operation takes 10–15 minutes to complete.

### Delete ECR Repositories

```bash
aws ecr delete-repository \
  --repository-name docker-k8s-client \
  --force \
  --region $AWS_REGION

aws ecr delete-repository \
  --repository-name docker-k8s-server \
  --force \
  --region $AWS_REGION

aws ecr delete-repository \
  --repository-name docker-k8s-worker \
  --force \
  --region $AWS_REGION

aws ecr delete-repository \
  --repository-name docker-k8s-nginx \
  --force \
  --region $AWS_REGION
```

### Verify Deletion

```bash
# Confirm no EKS clusters remain
aws eks list-clusters --region $AWS_REGION

# Confirm no ECR repos remain
aws ecr describe-repositories --region $AWS_REGION
```

> **Note:** Also check the [AWS Console](https://console.aws.amazon.com) for any remaining Load Balancers, EBS volumes, or Elastic IPs that may have been created by the ingress controller or PVC, and delete them manually if needed.
