# Base Wallet API — one-command deploy
#
# Build:
#   docker build -t base-wallet-api .
# Run (needs a Base RPC; BaseScan key optional but recommended):
#   docker run -d --name base-wallet-api \
#     -p 8080:8080 \
#     -e BASE_RPC_URL=https://mainnet.base.org \
#     -e BASESCAN_API_KEY=your_key \
#     -e PORT=8080 \
#     base-wallet-api
#
# Then front it with TLS on your compute and point RapidAPI at the https URL.

FROM node:20-slim

WORKDIR /app

# Install deps first for a better layer cache
COPY package.json ./
RUN npm install --omit=dev

COPY server.js ./

# Default port; overridable via -e PORT=
ENV PORT=8080
EXPOSE 8080

# Liveness
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>{if(r.ok)process.exit(0);else process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
