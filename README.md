# AgentOS Backend (`agentos-be`)

Production-ready, enterprise-grade conversational AI operating system and multi-agent execution engine built with **NestJS**, **Prisma**, **PostgreSQL**, **Redis**, and **Vercel AI SDK**.

> **Deployment Mode**: Pure Bare VPS (Zero Docker). Managed via **PM2**, reverse-proxied via **Nginx**, running on **Node.js 22 LTS**.

---

## 🛠️ Stack Architecture

* **Framework**: NestJS 11 (TypeScript, Modular Architecture, Dependency Injection)
* **ORM & Database**: Prisma 6 + PostgreSQL (Native VPS Service)
* **Cache & Queues**: Redis (Native VPS Service) + BullMQ
* **Process Manager**: PM2 Cluster Mode (zero-downtime reloads, auto-restart on boot)
* **Reverse Proxy**: Nginx (WebSocket upgrade headers, SSL termination)
* **AI Provider Engine**: Unified Multi-Model Orchestration via Vercel AI SDK (`ai`, OpenAI, Anthropic, Gemini, Groq, Ollama)
* **Real-time Gateway**: Socket.io for live emulator communication & canvas node tracking
* **BYOK Security**: AES-256-GCM encryption for user API keys at rest

---

## 📁 Project Structure

```
agentos-be/
├── setup-vps.sh                # Initial 1-click VPS environment setup (Node, Postgres, Redis, PM2, Nginx)
├── deploy.sh                   # Fast zero-downtime deployment script (install, migrate, build, pm2 reload)
├── ecosystem.config.cjs        # PM2 cluster configuration for CPU core scaling & log rotation
├── nginx.conf                  # Production Nginx reverse-proxy configuration with WebSockets
├── .env.example / .env         # Environment configuration
├── prisma/
│   └── schema.prisma           # Full data model (Workspaces, Flows, Sessions, Logs, BYOK)
└── src/
    ├── common/crypto/          # AES-256-GCM encryption service
    ├── prisma/                 # Prisma DB connection lifecycle
    ├── modules/
    │   ├── health/             # VPS uptime & container health probe (/api/v1/health)
    │   ├── ai/                 # Multi-LLM provider engine (stream & text generation)
    │   ├── engine/             # Graph card interpreter (condition, input, branch, AI)
    │   ├── emulator/           # WebSocket gateway (/emulator) for live test playground
    │   └── flows/              # Flow persistence, canvas updates, and snapshot publishing
    ├── app.module.ts           # Root module
    └── main.ts                 # Bootstrap with Swagger UI, CORS, global validation pipes
```

---

## 🖥️ First-Time VPS Setup (Ubuntu / Debian)

### 1. Run the VPS Environment Setup Script
SSH into your VPS and run:
```bash
chmod +x setup-vps.sh
./setup-vps.sh
```
This automatically installs:
* Node.js 22 LTS & pnpm
* PM2 with auto-restart on server reboot
* PostgreSQL (creates the `agentos` database and user)
* Redis Server (enabled as a system service)
* Nginx and UFW firewall rules

### 2. Configure Environment Variables
Copy and edit your secrets:
```bash
cp .env.example .env
nano .env
```
Ensure your `DATABASE_URL` matches the PostgreSQL user credentials printed at the end of `setup-vps.sh`.

### 3. Deploy & Start with PM2
```bash
chmod +x deploy.sh
./deploy.sh
```

---

## 🔄 Daily Deployments & Updates

Whenever you pull new changes on the VPS, simply run:
```bash
./deploy.sh
```
This automatically runs `pnpm install`, applies Prisma migrations, compiles the code, and triggers a **zero-downtime cluster reload** via PM2.

---

## 🛠️ Useful VPS Commands

* **Check process status**: `pm2 status`
* **Stream live logs**: `pm2 logs agentos-be`
* **Restart service**: `pm2 restart agentos-be`
* **Inspect PostgreSQL**: `sudo -u postgres psql -d agentos`
* **Check Redis**: `redis-cli ping`
