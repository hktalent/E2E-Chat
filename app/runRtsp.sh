#!/bin/sh
# 兼容脚本（已不再被主程序调用）
# 视频链路已改为内置 Stream Hub：app/video/hub.js（同一源多观众共用一个 ffmpeg、H.264 零转码直通、按需启动+空闲回收）。
# 本脚本仅为外部旧调用保留：./runRtsp.sh <rtsp-url> <key>
# 注意：不再包含任何硬编码的摄像头地址或账号密码，凭据请由调用方通过参数/环境变量传入。
set -e
URL="$1"
KEY="$2"
[ -n "$URL" ] && [ -n "$KEY" ] || { echo "用法: $0 <rtsp-url> <key>" >&2; exit 1; }

DIR="static/vt/$KEY"
rm -rf "$DIR"
mkdir -p "$DIR"
FFMPEG_BIN="${FFMPEG_BIN:-ffmpeg}"
cd "$DIR"
exec "$FFMPEG_BIN" \
  -rtsp_transport tcp -timeout 8000000 \
  -i "$URL" \
  -c:v libx264 -vf "scale=-2:480" -crf 30 -preset ultrafast -tune zerolatency -g 30 -keyint_min 30 -sc_threshold 0 \
  -f hls -hls_time 1 -hls_list_size 6 -hls_flags delete_segments+independent_segments+omit_endlist \
  -hls_segment_filename "seg_%06d.ts" "$KEY.m3u8"
