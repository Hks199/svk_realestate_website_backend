#!/usr/bin/env bash
# One-time setup for a fresh Ubuntu EC2 instance. Safe to run again.
#   bash ec2-setup.sh
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/sunvika-realestate-backend}"

if ! docker compose version >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
  sudo sh /tmp/get-docker.sh
fi
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"

# The image is built on this machine; small instances run out of memory without swap.
mem_mb=$(awk '/MemTotal/ {print int($2 / 1024)}' /proc/meminfo)
if [ "$mem_mb" -lt 3500 ] && [ ! -e /swapfile ] && [ -z "$(swapon --show --noheadings)" ]; then
  sudo fallocate -l 2G /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

sudo mkdir -p "$APP_DIR"
sudo chown "$USER":"$(id -gn)" "$APP_DIR"

echo
echo "Done. Log out and back in so 'docker' works without sudo, then create $APP_DIR/.env"
