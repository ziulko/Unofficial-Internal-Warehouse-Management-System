FROM node:26-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:stable-alpine
ARG APP_REVISION=unknown
ARG APP_SOURCE_DIRTY=unknown
LABEL org.opencontainers.image.version="0.1.0" org.opencontainers.image.revision=$APP_REVISION pl.uiwms.source-dirty=$APP_SOURCE_DIRTY
COPY --from=build /app/dist /usr/share/nginx/html
COPY infra/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
