# Gotenberg (PDF de pedidos) para Railway. Opcional: sin él, el API genera un PDF nativo de respaldo.
FROM gotenberg/gotenberg:8
CMD ["gotenberg", "--chromium-disable-javascript=true", "--chromium-allow-list=file:///tmp/.*", "--api-timeout=20s", "--api-port=3000"]
