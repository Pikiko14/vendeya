# MinIO para Railway (alternativa a Cloudflare R2 / S3). Montar un volumen en /data.
# Imagen comunitaria fijada por digest (la imagen oficial ya no se publica).
FROM pgsty/minio@sha256:b6bfe7239bfc83fb90d31612d9704d86039dd714f7904b3f1ad68f211e602372
CMD ["server", "/data", "--address", ":9000", "--console-address", ":9001"]
