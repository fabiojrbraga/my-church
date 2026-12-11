#!/bin/sh
set -e

echo "Syncing database schema..."
./node_modules/.bin/prisma db push --schema=./prisma/schema.prisma

echo "Starting API..."
exec node dist/server.js
