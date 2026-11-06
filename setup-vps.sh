#!/usr/bin/env bash
# ==============================================================
# AgentOS Backend - Fresh VPS Initial Server Setup Script
# Tested on: Ubuntu 22.04 / 24.04 LTS, Debian 12
# Run as root or with sudo
# ==============================================================
set -e

echo "=========================================================="
echo "🚀 Initializing AgentOS VPS Server Environment (No Docker)"
echo "=========================================================="

# 1. Update OS packages
echo "📦 Updating system packages..."
sudo apt-get update && sudo apt-get upgrade -y
sudo apt-get install -y curl wget git build-essential ufw software-properties-common

# 2. Install Node.js 22 LTS
echo "📦 Installing Node.js 22 LTS..."
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

# 3. Install pnpm & PM2 globally
echo "📦 Installing pnpm and PM2 globally..."
sudo npm install -g pnpm pm2
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 50M
pm2 set pm2-logrotate:retain 7

# 4. Install PostgreSQL & Redis
echo "📦 Installing PostgreSQL and Redis..."
sudo apt-get install -y postgresql postgresql-contrib redis-server

# Enable and start Redis
sudo systemctl enable redis-server
sudo systemctl start redis-server

# Enable and start PostgreSQL
sudo systemctl enable postgresql
sudo systemctl start postgresql

# 5. Setup PostgreSQL Database & User
DB_NAME="agentos"
DB_USER="agentos_user"
DB_PASS="agentos_secure_password_replace_me"

echo "🔐 Configuring PostgreSQL user and database (${DB_NAME})..."
sudo -u postgres psql -c "CREATE USER ${DB_USER} WITH PASSWORD '${DB_PASS}';" || true
sudo -u postgres psql -c "CREATE DATABASE ${DB_NAME} OWNER ${DB_USER};" || true
sudo -u postgres psql -c "GRANT ALL PRIVILEGES ON DATABASE ${DB_NAME} TO ${DB_USER};" || true

# 6. Install Nginx
echo "📦 Installing Nginx..."
sudo apt-get install -y nginx
sudo systemctl enable nginx
sudo systemctl start nginx

# 7. Configure Firewall
echo "🛡️ Configuring UFW firewall..."
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
# Do NOT expose port 5432 or 6379 to the public internet for security
sudo ufw --force enable

# 8. PM2 startup script on system reboot
echo "🔄 Configuring PM2 to auto-start on server boot..."
sudo env PATH=$PATH:/usr/bin /usr/lib/node_modules/pm2/bin/pm2 startup systemd -u $USER --hp $HOME || true

echo ""
echo "=========================================================="
echo "✅ Server Environment Ready!"
echo "   Node: $(node -v)"
echo "   pnpm: $(pnpm -v)"
echo "   PM2:  $(pm2 -v)"
echo "   PostgreSQL & Redis: Active & Running"
echo ""
echo "Database Connection String:"
echo "DATABASE_URL=\"postgresql://${DB_USER}:${DB_PASS}@localhost:5432/${DB_NAME}?schema=public\""
echo "=========================================================="

