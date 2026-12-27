FROM node:22-alpine AS docs
WORKDIR /site
COPY docs/site/public.mjs docs/site/
COPY docs/index.html docs/banner.png docs/
RUN node docs/site/public.mjs

FROM caddy:2.11.9-alpine
COPY docs/Caddyfile /etc/caddy/Caddyfile
COPY --from=docs /site/build/public/ /srv/
USER 1000:1000
EXPOSE 8080
