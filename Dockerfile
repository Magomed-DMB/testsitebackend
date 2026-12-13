FROM node:18-alpine

WORKDIR /app

# Установить curl для healthcheck
RUN apk add --no-cache curl

COPY package*.json ./
RUN npm ci --only=production

COPY . .

# Создать папку uploads
RUN mkdir -p uploads

EXPOSE 8080

CMD ["node", "server.js"]