#!/bin/bash

# Kill any existing server on port 3000
lsof -ti:3000 | xargs kill 2>/dev/null

# Start the server in background
node /Users/dogmatixs/Desktop/Projects/nasGPT/server.js &
SERVER_PID=$!

# Wait for server to be ready
sleep 2

# Expose via Tailscale Funnel (public URL)
tailscale funnel --bg 3000

echo ""
echo "nasGPT is running (PID: $SERVER_PID)"
echo "Press Ctrl+C to stop"

# On Ctrl+C, clean up
trap "kill $SERVER_PID 2>/dev/null; tailscale funnel --https=443 off; echo 'Stopped.'; exit" INT

# Keep script alive
wait $SERVER_PID
