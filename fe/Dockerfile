

FROM node:24-alpine AS dependencies

WORKDIR /app

COPY package.json package-lock.json ./

RUN npm ci --no-audit --no-fund

# Development environment
FROM dependencies AS development

EXPOSE 5173

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]


# Production build (requires frontend source)
FROM dependencies AS builder

ARG VITE_DATA_MODE=api
ARG VITE_API_BASE_URL=/api/v1
ARG VITE_MAPBOX_ACCESS_TOKEN=
ARG VITE_MAPBOX_ENABLED=true
ENV VITE_DATA_MODE=$VITE_DATA_MODE
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_MAPBOX_ACCESS_TOKEN=$VITE_MAPBOX_ACCESS_TOKEN
ENV VITE_MAPBOX_ENABLED=$VITE_MAPBOX_ENABLED

COPY . .

RUN npm run build && node scripts/precompress-dist.mjs


# Production runtime (Alpine nginx + Brotli filter/static modules)
FROM alpine:3.21 AS production

RUN apk add --no-cache nginx nginx-mod-http-brotli \
    && ln -sf /dev/stdout /var/log/nginx/access.log \
    && ln -sf /dev/stderr /var/log/nginx/error.log

COPY nginx.conf /etc/nginx/http.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
