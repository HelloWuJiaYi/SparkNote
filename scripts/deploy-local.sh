#!/usr/bin/env bash
set -e

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

mkdir -p data/backups uploads/images logs

echo "Installing backend dependencies..."
npm ci --prefix backend

echo "Installing frontend dependencies..."
npm ci --prefix frontend --include=optional

echo "Building frontend..."
npm run build --prefix frontend

echo "Starting SparkNote..."
node backend/src/server.js
