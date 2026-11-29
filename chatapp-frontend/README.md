# Relay Chat frontend

The React client shows live messages, online users, typing status, and saved history. From the repository root, run the [local demo](../README.md#run-locally) to start both Go services and serve the production build.

For frontend development, keep the backends running on ports 8080 and 8081, then run `npm ci` and `npm run dev` in this directory. Use a separate terminal for the frontend when starting the backends with Docker Compose. See [the deployment configuration](../docs/deployment.md) for the two build-time endpoint variables.

Run `npx playwright install chromium` once and then `npm run test:e2e` to start the production build and both Go services with temporary history. The test needs ports 5173, 8080, and 8081 available.
