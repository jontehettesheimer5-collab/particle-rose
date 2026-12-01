FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ripgrep python3 curl ca-certificates make g++ && rm -rf /var/lib/apt/lists/* && groupadd -g 1001 agent && useradd -u 1001 -g agent -m agent
WORKDIR /app
RUN npm install @opencode/cli@2.4.3 && node node_modules/@opencode/cli/postinstall.mjs
COPY worker/*.mjs /app/worker/
RUN chmod -R go-w /app && mkdir -p /workspace /agent-state && chown agent:agent /workspace /agent-state
ENV NODE_ENV=production PORT=4097
EXPOSE 4097
CMD ["node","worker/server.mjs"]
