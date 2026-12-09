FROM nginx:alpine

RUN apk update && apk add bash

COPY nginx.conf /etc/nginx/nginx.conf
COPY app-proxy.conf /etc/nginx/app-proxy.conf