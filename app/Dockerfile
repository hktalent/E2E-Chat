# E2E-Chat 运行镜像：node:20-alpine + ffmpeg（视频链路需要 ffmpeg/ffprobe）
FROM node:20-alpine

RUN apk add --no-cache ffmpeg ca-certificates tzdata \
 && ffmpeg -version | head -1

WORKDIR /app
CMD ["/app/run.sh"]
