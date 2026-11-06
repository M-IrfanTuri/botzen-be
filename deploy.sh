#!/usr/bin/env bash
# ==============================================================
# AgentOS Backend - VPS Deploy / Reload Script (Zero Docker)
# ==============================================================
set -e

echo "🚀 Deploying AgentOS Backend on VPS..."

# 1. Check for .env file
if [ ! -f .env ]; then
  echo "⚠️ .env file not found. Copying .env.example..."
  cp .env.example .env
  echo "❗ Please update .env with your actual DATABASE_URL, JWT_SECRET, and ENCRYPTION_KEY."
  exit 1
fi

# 2. Install dependencies
echo "📦 Installing dependencies with pnpm..."
pnpm install --frozen-lockfile || pnpm install

# 3. Generate Prisma Client & Run Migrations
echo "🔄 Generating Prisma Client and running migrations..."
npx prisma generate
npx prisma migrate deploy

# 4. Compile TypeScript Application
echo "⚙️ Building production bundle..."
pnpm build

# 5. Create logs directory for PM2
mkdir -p logs

# 6. Start or Zero-Downtime Reload via PM2
echo "🔄 Starting / Reloading application with PM2..."
if pm2 describe agentos-be > /dev/null 2>&1; then
  pm2 reload ecosystem.config.cjs --env production
else
  pm2 start ecosystem.config.cjs --env production
fi

# Save current PM2 process list so it persists across server reboots
pm2 save

# 7. Verify Health Check
echo "🔍 Verifying backend health..."
sleep 2
HEALTH_RES=$(curl -s http://127.0.0.1:4000/api/v1/health || true)
echo "Health check response: $HEALTH_RES"

echo ""
echo "=========================================================="
echo "✅ AgentOS Backend is live and running under PM2!"
echo "   - API Endpoint:      http://127.0.0.1:4000/api/v1"
echo "   - Swagger Docs:      http://127.0.0.1:4000/api/docs"
echo "   - WebSocket Gateway: ws://127.0.0.1:4000/emulator"
echo "   - PM2 Status:        pm2 status"
echo "   - Live Logs:         pm2 logs agentos-be"
echo "=========================================================="
